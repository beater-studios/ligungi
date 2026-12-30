// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWebSocket } from '../support/server.ts';

Object.assign(globalThis, { WebSocket: FakeWebSocket });
const { useLoad } = await import('../../src/core/load.ts');
const { ApiError } = await import('../../src/core/api.ts');
const { socket } = await import('../../src/core/socket.ts');

interface Asked {
  readonly key: string;
  readonly answer: (data: string) => Promise<void>;
  readonly fail: (error: Error) => Promise<void>;
}
let asked: Asked[] = [];
let load: ReturnType<typeof useLoad<string>>;
const root = document.createElement('div');

const Page = ({ of }: { of: string | null }) => {
  load = useLoad(
    of,
    () =>
      new Promise<string>((resolve, reject) => {
        asked.push({
          key: of!,
          answer: (data) => act(async () => resolve(data)),
          fail: (error) => act(async () => reject(error)),
        });
      }),
  );
  return <p>{load.error ? `failed: ${load.error.message}` : (load.data ?? 'loading')}</p>;
};
const show = (of: string | null) => act(() => render(<Page of={of} />, root));
const text = () => root.textContent;

beforeEach(() => {
  asked = [];
});
afterEach(() => act(() => render(null, root)));

describe('loading from the server', () => {
  it('never shows an answer that comes after the page went on to something else', async () => {
    show('alice');
    show('bob');
    await asked[1]!.answer('Bob');
    await asked[0]!.answer('Alice');
    expect(text()).toBe('Bob');

    show('carol');
    expect(text()).toBe('loading');
    await asked[2]!.fail(new Error('no'));
    expect(text()).toBe('failed: no');
    show(null);
    expect([text(), asked.length]).toEqual(['loading', 3]);
  });

  it('puts what came by the socket over a request still on its way, and nothing over another page', async () => {
    show('alice');
    act(() => load.set(() => 'Alice, newer'));
    await asked[0]!.answer('Alice');
    expect(text()).toBe('Alice, newer');

    const { set } = load;
    show('bob');
    act(() => set(() => 'Alice again'));
    await asked[1]!.answer('Bob');
    expect(text()).toBe('Bob');
    act(() => load.set((current) => `${current}!`));
    expect(text()).toBe('Bob!');
  });

  it('keeps what is on the screen while asking again', async () => {
    show('alice');
    await asked[0]!.answer('Alice');
    act(() => load.reload());
    expect(text()).toBe('Alice');
    await asked[1]!.answer('Alice, later');
    expect(text()).toBe('Alice, later');
  });

  it('asks again when the connection returns, unless the server refused for good', async () => {
    const reconnect = async () => {
      await act(async () => {
        socket.reconnect();
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
    };
    show('alice');
    await asked[0]!.fail(new ApiError(0, null, 'offline'));
    await reconnect();
    expect(asked).toHaveLength(2);
    await asked[1]!.answer('Alice');
    expect(text()).toBe('Alice');
    await reconnect();
    expect(asked).toHaveLength(2);

    show('nobody');
    await asked[2]!.fail(new ApiError(404, 'userNotFound', 'gone'));
    await reconnect();
    expect(asked).toHaveLength(3);
    expect(text()).toBe('failed: gone');
  });
});

describe('the time of the server', () => {
  it('replaces the one of a device whose clock is wrong, and leaves a small difference alone', async () => {
    const { noteServerTime, serverNow } = await import('../../src/core/serverClock.ts');
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 12), toFake: ['Date'] });
    try {
      noteServerTime(Date.now() + 3 * 3_600_000, 200);
      expect(serverNow() - Date.now()).toBe(3 * 3_600_000 + 100);
      noteServerTime(Date.now() + 300, 200);
      expect(serverNow()).toBe(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });
});
