// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';
import type { ErrorCode } from './errors.ts';

/**
 * Notifications with the site closed (Web Push). The server encrypts a payload for each device the player turned them
 * on for and sends it through the browser's push service; the site's service worker turns it into a notification in
 * the site's language.
 */

/** What the service worker shows: whose turn it is in which game, or who sent a challenge. `name` is null for a player without an account. */
export type PushPayload =
  | { readonly kind: 'turn'; readonly path: string; readonly name: string | null; readonly mode: Mode }
  | { readonly kind: 'challenge'; readonly path: string; readonly name: string | null; readonly mode: Mode }
  /** A scheduled game starts soon: within the hour, or "I'm here" just opened. */
  | { readonly kind: 'scheduled'; readonly path: string; readonly name: string | null; readonly mode: Mode; readonly when: 'hour' | 'soon' }
  /** The weekly Arena started, for a player who joined it and does not have its page open. */
  | { readonly kind: 'arena'; readonly path: string; readonly name: null; readonly mode: Mode }
  /** A Swiss round paired the player: `path` is the game, `name` the opponent. */
  | { readonly kind: 'swiss'; readonly path: string; readonly name: string | null; readonly mode: Mode };

/** `publicKey` is the server's VAPID key (base64url), null when the server runs without push. */
export interface PushInfo {
  readonly publicKey: string | null;
}

/** A device's subscription, as `PushSubscription.toJSON()` gives it. */
export interface PushSubscriptionInput {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** Each player keeps at most this many devices; turning it on for one more forgets the oldest. */
export const PUSH_DEVICES_MAX = 10;

const ENDPOINT_MAX = 2048;

/**
 * The browsers' push services. The server only ever sends to these hosts, so a subscription cannot make it reach
 * anything else: Chrome and the other Chromium browsers (FCM), Firefox, Edge on Windows (WNS) and Safari.
 */
export const PUSH_HOSTS: readonly string[] = ['fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];

/** Whether a push endpoint is an HTTPS address on one of the push services, with nothing that could redirect it. */
export const isPushEndpoint = (endpoint: string): boolean => {
  if (endpoint.length > ENDPOINT_MAX) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
};

const P256DH = /^[A-Za-z0-9_-]{87}$/;
const AUTH = /^[A-Za-z0-9_-]{22}$/;

/**
 * A base64url value without its padding. Anything longer than a padded value of `length` characters is refused first,
 * and the padding is dropped with a loop: a regular expression for it backtracks on a long run of `=` (polynomial time
 * on a value an attacker chooses).
 */
const unpadded = (value: string, length: number): string | null => {
  if (value.length > length + 2) return null;
  let end = value.length;
  while (end > 0 && value[end - 1] === '=') end--;
  return value.slice(0, end);
};

/** Reads a subscription from a request body; the keys are base64url, padded or not. */
export const parsePushSubscription = (body: unknown): PushSubscriptionInput | ErrorCode => {
  const { endpoint, keys } = (body ?? {}) as { endpoint?: unknown; keys?: unknown };
  const { p256dh, auth } = (keys ?? {}) as { p256dh?: unknown; auth?: unknown };
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return 'invalidPushSubscription';
  const key = unpadded(p256dh, 87);
  const secret = unpadded(auth, 22);
  if (key === null || secret === null) return 'invalidPushSubscription';
  if (!isPushEndpoint(endpoint) || !P256DH.test(key) || !AUTH.test(secret)) return 'invalidPushSubscription';
  return { endpoint, p256dh: key, auth: secret };
};
