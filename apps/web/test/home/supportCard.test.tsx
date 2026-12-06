// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LINKS } from '../../src/i18n/content/shared.tsx';
import { SUPPORT_AFTER_DAYS, SUPPORT_CARD_KEY, SupportCard, recordVisit } from '../../src/pages/home/SupportCard.tsx';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 1, 12);

const mount = () => {
  const root = document.createElement('div');
  act(() => render(h(SupportCard, null), root));
  return root;
};

const visitOn = (days: number) => {
  for (let day = 0; day < days; day++) recordVisit(START + day * DAY);
};

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('support card on the home page', () => {
  it('waits for a browser that came back on several days', () => {
    expect(mount().querySelector('.ligungi-home__support')).toBeNull();
    // Many visits on the same day count as one.
    for (let i = 0; i < 10; i++) recordVisit(START + i * 60_000);
    visitOn(SUPPORT_AFTER_DAYS - 1);
    expect(mount().querySelector('.ligungi-home__support')).toBeNull();
    recordVisit(START + SUPPORT_AFTER_DAYS * DAY);
    expect(mount().querySelector('.ligungi-home__support')).not.toBeNull();
  });

  it('keeps only how many days, up to the ones it needs, and the last one', () => {
    visitOn(SUPPORT_AFTER_DAYS + 10);
    expect(JSON.parse(localStorage.getItem('ligungi.visits')!)).toEqual({ days: SUPPORT_AFTER_DAYS, last: '2026-12-05' });
  });

  it('links to Ko-fi, and once closed stays closed until the next Arena season', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 20));
    visitOn(SUPPORT_AFTER_DAYS);
    const root = mount();
    const go = root.querySelector<HTMLAnchorElement>('.ligungi-home__support-go');
    expect(go?.href).toBe(LINKS.support);
    expect(go?.target).toBe('_blank');
    act(() => root.querySelector<HTMLButtonElement>('.ligungi-home__support-close')!.click());
    expect(root.querySelector('.ligungi-home__support')).toBeNull();
    expect(localStorage.getItem(SUPPORT_CARD_KEY)).toBe('S0');
    expect(mount().querySelector('.ligungi-home__support')).toBeNull();
    // Season 0 ends with 2026; the first quarter of 2027 is a new season.
    vi.setSystemTime(Date.UTC(2027, 0, 2));
    expect(mount().querySelector('.ligungi-home__support')).not.toBeNull();
  });
});
