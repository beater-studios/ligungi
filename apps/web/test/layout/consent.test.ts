// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const beacon = () => document.head.querySelector<HTMLScriptElement>('script[src*="cloudflareinsights"]');

/** The consent module as the site loads it, fresh, with or without an analytics token in the build. */
const load = async (token: string | undefined) => {
  vi.resetModules();
  vi.stubEnv('VITE_CF_ANALYTICS_TOKEN', token ?? '');
  return import('../../src/layout/consent.ts');
};

beforeEach(() => {
  localStorage.clear();
  beacon()?.remove();
});
afterEach(() => vi.unstubAllEnvs());

describe('consent to the analytics', () => {
  it('is not asked when the site runs without analytics, and loads nothing', async () => {
    const { ANALYTICS_AVAILABLE, setConsent } = await load(undefined);
    expect(ANALYTICS_AVAILABLE).toBe(false);
    setConsent('accepted');
    expect(beacon()).toBeNull();
  });

  it('loads the beacon only once accepted, with the token, and remembers the answer', async () => {
    const { ANALYTICS_AVAILABLE, consent, setConsent } = await load('token-1');
    expect(ANALYTICS_AVAILABLE).toBe(true);
    expect(consent.get()).toBeNull();
    expect(beacon()).toBeNull();

    setConsent('accepted');
    expect(consent.get()).toBe('accepted');
    expect(localStorage.getItem('ligungi.consent')).toBe('accepted');
    expect(JSON.parse(beacon()!.dataset.cfBeacon!)).toEqual({ token: 'token-1', spa: true });
    setConsent('accepted');
    expect(document.head.querySelectorAll('script[src*="cloudflareinsights"]')).toHaveLength(1);
  });

  it('loads the beacon at once for a visitor who accepted before', async () => {
    localStorage.setItem('ligungi.consent', 'accepted');
    await load('token-1');
    expect(beacon()).not.toBeNull();
  });

  it('keeps a refusal, and ignores an unknown stored answer', async () => {
    localStorage.setItem('ligungi.consent', 'maybe');
    const { consent, setConsent } = await load('token-1');
    expect(consent.get()).toBeNull();
    setConsent('rejected');
    expect(consent.get()).toBe('rejected');
    expect(localStorage.getItem('ligungi.consent')).toBe('rejected');
    expect(beacon()).toBeNull();
  });

  it('follows the answer given in another tab', async () => {
    const { consent } = await load('token-1');
    localStorage.setItem('ligungi.consent', 'accepted');
    window.dispatchEvent(new StorageEvent('storage', { key: 'ligungi.consent', newValue: 'accepted' }));
    expect(consent.get()).toBe('accepted');
    expect(beacon()).not.toBeNull();
  });
});
