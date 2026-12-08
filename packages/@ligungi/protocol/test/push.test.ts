// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isPushEndpoint, parsePushSubscription } from '../src/index.ts';

const KEY = 'B'.repeat(87);
const AUTH = 'a'.repeat(22);
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';

describe('push subscriptions', () => {
  it('reads the keys with or without their base64 padding', () => {
    expect(parsePushSubscription({ endpoint: ENDPOINT, keys: { p256dh: KEY, auth: AUTH } })).toEqual({ endpoint: ENDPOINT, p256dh: KEY, auth: AUTH });
    expect(parsePushSubscription({ endpoint: ENDPOINT, keys: { p256dh: `${KEY}=`, auth: `${AUTH}==` } })).toEqual({
      endpoint: ENDPOINT,
      p256dh: KEY,
      auth: AUTH,
    });
  });

  it('refuses keys of the wrong size, and a long run of padding at once', () => {
    expect(parsePushSubscription({ endpoint: ENDPOINT, keys: { p256dh: KEY.slice(1), auth: AUTH } })).toBe('invalidPushSubscription');
    expect(parsePushSubscription({ endpoint: ENDPOINT, keys: { p256dh: `${KEY}===`, auth: AUTH } })).toBe('invalidPushSubscription');
    // A value an attacker picks: many `=` that do not end the string. Refused by its length, without scanning it.
    const started = performance.now();
    expect(parsePushSubscription({ endpoint: ENDPOINT, keys: { p256dh: `${'='.repeat(200_000)}x`, auth: `${'='.repeat(200_000)}x` } })).toBe(
      'invalidPushSubscription',
    );
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("sends only to the browsers' push services, over HTTPS", () => {
    expect(isPushEndpoint(ENDPOINT)).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
  });
});
