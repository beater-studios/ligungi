// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PushInfo, UserRef } from '@ligungi/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer, FakeWebSocket, failure } from './support/server.ts';
import { ALICE, BOB } from './support/fixtures.ts';

const server = new FakeServer();
globalThis.fetch = server.fetch;
Object.assign(globalThis, { WebSocket: FakeWebSocket });

/** The server's public key, as the push service gets it, and the same key as bytes. */
const KEY = 'AQIDBA';
const KEY_BYTES = [1, 2, 3, 4];

interface FakeSubscription {
  readonly endpoint: string;
  readonly options: { readonly applicationServerKey: ArrayBuffer | null };
  toJSON(): { endpoint: string; keys: { p256dh: string; auth: string } };
  unsubscribe(): Promise<boolean>;
}

/**
 * A browser with a service worker and a push service: `permission` is what the player answers when asked, and
 * `refuse` makes the push service turn the subscription down.
 */
const browser = ({ permission = 'default' as NotificationPermission, answer = 'granted' as NotificationPermission, refuse = false } = {}) => {
  const state = { current: null as FakeSubscription | null, dropped: [] as string[], permission };
  const subscribe = (key: ArrayBuffer | null, endpoint = 'https://push.example/one'): FakeSubscription => {
    const subscription: FakeSubscription = {
      endpoint,
      options: { applicationServerKey: key },
      toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh', auth: 'auth' } }),
      unsubscribe: async () => {
        state.dropped.push(endpoint);
        state.current = null;
        return true;
      },
    };
    state.current = subscription;
    return subscription;
  };
  const pushManager = {
    getSubscription: async () => state.current,
    subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
      if (refuse) throw new Error('no push service');
      return subscribe(applicationServerKey.buffer as ArrayBuffer);
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ pushManager }) }, configurable: true });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    get permission() {
      return state.permission;
    },
    requestPermission: async () => (state.permission = answer),
  });
  return { state, subscribe };
};

/** The push module and the session, fresh for each test: the module remembers the server's key and whose device it is. */
const load = async (account: UserRef | null) => {
  vi.resetModules();
  const { session } = await import('../src/core/session.ts');
  const push = await import('../src/push.ts');
  session.set({ loaded: true, user: account, moderator: false });
  return { ...push, session };
};

beforeEach(() => {
  server.clear();
  server
    .get('/api/push', { publicKey: KEY } satisfies PushInfo)
    .post('/api/push/subscribe', { ok: true })
    .post('/api/push/unsubscribe', { ok: true });
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('notifications with the site closed', () => {
  it('are unsupported in a browser without a service worker or push', async () => {
    const { syncPush, pushState } = await load(ALICE);
    await syncPush();
    expect(pushState.get()).toBe('unsupported');
  });

  it('are unavailable when the server runs without them', async () => {
    browser();
    server.get('/api/push', { publicKey: null } satisfies PushInfo);
    const { syncPush, pushState } = await load(ALICE);
    await syncPush();
    expect(pushState.get()).toBe('unavailable');
  });

  it('ask the server for its key again after a failed request', async () => {
    browser();
    server.get('/api/push', failure(500, 'internal'));
    const { syncPush, pushState } = await load(ALICE);
    await syncPush();
    expect(pushState.get()).toBe('unavailable');
    server.get('/api/push', { publicKey: KEY } satisfies PushInfo);
    await syncPush();
    expect(pushState.get()).toBe('off');
    // Once known, the key is not asked again.
    await syncPush();
    expect(server.callsTo('/api/push')).toHaveLength(2);
  });

  it('turn on after the player allows them, saving the subscription for the account on the server', async () => {
    const { state } = browser();
    const { enablePush, syncPush, pushState } = await load(ALICE);
    await syncPush();
    expect(pushState.get()).toBe('off');

    expect(await enablePush()).toBe('on');
    expect(pushState.get()).toBe('on');
    expect(new Uint8Array(state.current!.options.applicationServerKey!)).toEqual(new Uint8Array(KEY_BYTES));
    expect(server.callsTo('/api/push/subscribe', 'POST')[0]?.body).toEqual({ endpoint: 'https://push.example/one', keys: { p256dh: 'p256dh', auth: 'auth' } });
    expect(localStorage.getItem('ligungi.push.owner')).toBe(ALICE.id);

    // On the next start the device is still the player's: the subscription is saved again, in case the server forgot it.
    await syncPush();
    expect(pushState.get()).toBe('on');
    expect(server.callsTo('/api/push/subscribe', 'POST')).toHaveLength(2);
  });

  it("drop the device's subscription when another account signs in, or after signing out", async () => {
    const { state } = browser({ permission: 'granted' });
    const { enablePush, watchPush, pushState, session } = await load(ALICE);
    watchPush();
    await enablePush();

    session.set({ loaded: true, user: BOB, moderator: false });
    await vi.waitFor(() => expect(state.dropped).toEqual(['https://push.example/one']));
    await vi.waitFor(() => expect(pushState.get()).toBe('off'));
    expect(localStorage.getItem('ligungi.push.owner')).toBeNull();

    await enablePush();
    session.set({ loaded: true, user: null, moderator: false });
    await vi.waitFor(() => expect(state.dropped).toHaveLength(2));
  });

  it('stay on while the server has not said who is signed in, and are checked once it does', async () => {
    const { state } = browser({ permission: 'granted' });
    const { enablePush, watchPush, syncPush, pushState, session } = await load(ALICE);
    await enablePush();
    session.set({ loaded: true, user: null, moderator: false, unknown: true });
    watchPush();
    await syncPush();
    expect(state.dropped).toEqual([]);
    expect(localStorage.getItem('ligungi.push.owner')).toBe(ALICE.id);

    session.set({ loaded: true, user: ALICE, moderator: false });
    await syncPush();
    expect(state.dropped).toEqual([]);
    expect(pushState.get()).toBe('on');

    // Signed out after all.
    session.set({ loaded: true, user: null, moderator: false, unknown: true });
    session.set({ loaded: true, user: null, moderator: false });
    await vi.waitFor(() => expect(state.dropped).toEqual(['https://push.example/one']));
  });

  it('drop a subscription made with an older key of the server', async () => {
    const { state, subscribe } = browser({ permission: 'granted' });
    subscribe(new Uint8Array([9, 9]).buffer);
    localStorage.setItem('ligungi.push.owner', ALICE.id);
    const { syncPush, pushState } = await load(ALICE);
    await syncPush();
    expect(state.dropped).toEqual(['https://push.example/one']);
    expect(pushState.get()).toBe('off');
  });

  it('say so when the browser blocks them', async () => {
    browser({ answer: 'denied' });
    const { enablePush, pushState } = await load(ALICE);
    expect(await enablePush()).toBe('denied');
    expect(pushState.get()).toBe('denied');
  });

  it('tell a browser without a push service apart from a failure of the server', async () => {
    browser({ permission: 'granted', refuse: true });
    const first = await load(ALICE);
    expect(await first.enablePush()).toBe('noService');

    browser({ permission: 'granted' });
    server.post('/api/push/subscribe', failure(500, 'internal'));
    const second = await load(ALICE);
    expect(await second.enablePush()).toBe('failed');
    expect(localStorage.getItem('ligungi.push.owner')).toBeNull();
  });

  it('need an account', async () => {
    browser({ permission: 'granted' });
    const { enablePush } = await load(null);
    expect(await enablePush()).toBe('failed');
  });

  it('turn off on the server and in the browser', async () => {
    const { state } = browser({ permission: 'granted' });
    const { enablePush, disablePush, pushState } = await load(ALICE);
    await enablePush();
    await disablePush();
    expect(server.callsTo('/api/push/unsubscribe', 'POST')[0]?.body).toEqual({ endpoint: 'https://push.example/one' });
    expect(state.current).toBeNull();
    expect(pushState.get()).toBe('off');
    expect(localStorage.getItem('ligungi.push.owner')).toBeNull();
  });
});
