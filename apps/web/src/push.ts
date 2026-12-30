// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PushInfo } from '@ligungi/protocol';
import { api } from './core/api.ts';
import { session } from './core/session.ts';
import { createStore } from './core/store.ts';

/**
 * Notifications with the site closed (Web Push), turned on per device. The browser keeps the subscription, the server
 * keeps it for the session that turned it on, and this page remembers whose it is, so another account signing in on
 * the same browser never gets the first one's notifications.
 * - `unsupported`: the browser has no push (on iPhone and iPad, only an app added to the Home Screen has it),
 * - `unavailable`: the server runs without push, so the setting is not shown,
 * - `denied`: the browser blocks notifications from the site.
 */
export type PushState = 'loading' | 'unsupported' | 'unavailable' | 'denied' | 'off' | 'on';

export const pushState = createStore<PushState>('loading');

const OWNER_KEY = 'ligungi.push.owner';

const supported = (): boolean =>
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof window !== 'undefined' &&
  'PushManager' in window &&
  typeof Notification !== 'undefined';

let publicKey: Promise<string | null> | null = null;
const serverKey = (): Promise<string | null> =>
  (publicKey ??= api.get<PushInfo>('/api/push').then(
    (info) => info.publicKey,
    () => {
      publicKey = null;
      return null;
    },
  ));

const owner = (): string | null => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};

const setOwner = (userId: string | null): void => {
  try {
    if (userId) localStorage.setItem(OWNER_KEY, userId);
    else localStorage.removeItem(OWNER_KEY);
  } catch {}
};

const keyBytes = (key: string): Uint8Array<ArrayBuffer> => {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

const sameKey = (subscription: PushSubscription, key: string): boolean => {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = keyBytes(key);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
};

const subscription = async (): Promise<PushSubscription | null> => (await navigator.serviceWorker.ready).pushManager.getSubscription();

/** Drops the browser's subscription, which ended on the server already or belongs to someone else. */
const forget = async (current: PushSubscription): Promise<void> => {
  setOwner(null);
  await current.unsubscribe().catch(() => false);
};

let checking: Promise<void> = Promise.resolve();

/**
 * Brings the device in line with the signed-in player: keeps the subscription of the player who turned it on (saving
 * it again, in case the server forgot it when a session ended), and drops it after signing out or for another account.
 */
const check = async (): Promise<void> => {
  if (!supported()) return pushState.set('unsupported');
  // Not known yet is not signed out: the subscription stays until the server says who is signed in.
  if (!session.get().loaded || session.get().unknown) return;
  const key = await serverKey();
  if (key === null) return pushState.set('unavailable');
  const current = await subscription().catch(() => null);
  const userId = session.get().user?.id ?? null;
  if (current && (!userId || owner() !== userId || !sameKey(current, key))) await forget(current);
  else if (current && userId) await api.post('/api/push/subscribe', current.toJSON()).catch(() => undefined);
  const on = Boolean(current) && owner() === userId && userId !== null;
  pushState.set(Notification.permission === 'denied' ? 'denied' : on ? 'on' : 'off');
};

export const syncPush = (): Promise<void> => (checking = checking.then(check, check));

/**
 * How turning them on ended: `on`; `denied`, the browser blocks notifications from the site; `noService`, notifications
 * are allowed but the browser has no push service (Brave keeps Google's off until the player turns it on); `failed`,
 * anything else (the connection, the server).
 */
export type PushResult = 'on' | 'denied' | 'noService' | 'failed';

const SUBSCRIBE_TIMEOUT_MS = 20_000;

/** Turns them on for this device; it must come from a click, as the browser may ask for permission. */
export const enablePush = async (): Promise<PushResult> => {
  const userId = session.get().user?.id;
  const key = await serverKey();
  if (!userId || !key || !supported()) return 'failed';
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') {
    await syncPush();
    return Notification.permission === 'denied' ? 'denied' : 'failed';
  }
  const registration = await navigator.serviceWorker.ready;
  let current: PushSubscription;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A browser whose push service is not ready may never answer (Brave before a restart), which would leave the setting stuck.
    const stalled = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('push subscription timed out')), SUBSCRIBE_TIMEOUT_MS)));
    current = await Promise.race([
      registration.pushManager
        .getSubscription()
        .then((existing) => existing ?? registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })),
      stalled,
    ]);
  } catch {
    // Notifications are allowed, so a subscription refused or never answered means the browser has no push service to give.
    await syncPush();
    return 'noService';
  } finally {
    clearTimeout(timer);
  }
  try {
    await api.post('/api/push/subscribe', current.toJSON());
  } catch {
    await syncPush();
    return 'failed';
  }
  setOwner(userId);
  pushState.set('on');
  return 'on';
};

/** Turns them off for this device, on the server and in the browser. */
export const disablePush = async (): Promise<void> => {
  const current = await subscription().catch(() => null);
  if (current) {
    await api.post('/api/push/unsubscribe', { endpoint: current.endpoint }).catch(() => undefined);
    await forget(current);
  }
  pushState.set(supported() && Notification.permission === 'denied' ? 'denied' : 'off');
};

let watching = false;

/** Checks the device when the app starts and whenever another player signs in or out; only where the service worker runs. */
export const watchPush = (): void => {
  if (watching) return;
  watching = true;
  const signedIn = () => (session.get().unknown ? undefined : (session.get().user?.id ?? null));
  let userId = signedIn();
  void syncPush();
  session.subscribe(() => {
    const next = signedIn();
    if (next === userId) return;
    userId = next;
    void syncPush();
  });
};
