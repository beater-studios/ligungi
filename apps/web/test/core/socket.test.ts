// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWebSocket } from '../support/server.ts';

vi.useFakeTimers();
Object.assign(globalThis, { WebSocket: FakeWebSocket });
const { socket } = await import('../../src/core/socket.ts');

const opened = () => FakeWebSocket.opened.length;
const latest = () => FakeWebSocket.opened.at(-1)!;
const pings = () => latest().sent.filter((message) => message.t === 'ping').length;

beforeEach(async () => {
  socket.reconnect();
  await vi.advanceTimersByTimeAsync(0);
});
afterEach(() => vi.clearAllTimers());

describe('the WebSocket of the site', () => {
  it('keeps a connection that answers its pings', async () => {
    const before = opened();
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(25_000);
      latest().receive({ t: 'pong', server: 1, now: Date.now() });
    }
    expect([opened(), pings()]).toEqual([before, 4]);
    expect(socket.status.get()).toBe('open');
  });

  it('gives each message to every part of the page, even when one of them fails on it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const heard = vi.fn();
    const off = [
      socket.on(() => {
        throw new Error('broken');
      }),
      socket.on(heard),
    ];
    latest().receive({ t: 'engineRest', rest: null });
    latest().onmessage?.({ data: 'not JSON' });
    expect(heard).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledTimes(2);
    for (const stop of off) stop();
    error.mockRestore();
  });

  it('opens another connection, with the same topics, when one goes silent without closing', async () => {
    const leave = socket.subscribe('lobby');
    const dead = latest();
    const before = [opened(), socket.connection] as const;
    await vi.advanceTimersByTimeAsync(25_000 + 9_999);
    expect(opened()).toBe(before[0]);
    await vi.advanceTimersByTimeAsync(1);
    expect(opened()).toBe(before[0] + 1);
    expect(dead.readyState).toBe(FakeWebSocket.CLOSED);
    await vi.advanceTimersByTimeAsync(1);
    expect(latest().sent).toContainEqual({ t: 'sub', topic: 'lobby' });
    expect(socket.connection).toBe(before[1] + 1);
    // Nothing the dead one still delivers reaches the page.
    const heard = vi.fn();
    const off = socket.on(heard);
    dead.receive({ t: 'pong', server: 1, now: Date.now() });
    expect(heard).not.toHaveBeenCalled();
    off();
    leave();
  });

  it('checks the connection sooner when the player comes back, and connects at once when there is none', async () => {
    const before = opened();
    socket.probe();
    expect(pings()).toBe(1);
    latest().receive({ t: 'pong', server: 1, now: Date.now() });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(opened()).toBe(before);

    socket.probe();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(opened()).toBe(before + 1);

    latest().close();
    expect(socket.status.get()).toBe('closed');
    socket.probe();
    await vi.advanceTimersByTimeAsync(0);
    expect([opened(), socket.status.get()]).toEqual([before + 2, 'open']);
    // The retry the close had scheduled finds the connection made.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(opened()).toBe(before + 2);
  });

  it('measures the round trip of its pings: the median of the last ones, one at a time, and nothing once it drops', async () => {
    expect(socket.lag.get()).toBeNull();
    const trip = async (ms: number, server = 1) => {
      socket.measure();
      await vi.advanceTimersByTimeAsync(ms);
      latest().receive({ t: 'pong', server, now: Date.now() });
    };
    await trip(40);
    expect(socket.lag.get()).toEqual({ ping: 40, server: 1 });
    await trip(900);
    await trip(50, 7);
    expect(socket.lag.get()).toEqual({ ping: 50, server: 7 });

    const before = pings();
    socket.measure();
    socket.measure();
    expect(pings()).toBe(before + 1);
    // Left unanswered, measuring on does not keep the silent connection alive.
    const connections = opened();
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(2_000);
      socket.measure();
    }
    expect(opened()).toBe(connections + 1);
    expect(socket.lag.get()).toBeNull();
  });
});
