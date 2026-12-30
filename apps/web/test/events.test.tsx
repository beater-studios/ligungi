// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { find, findAll, openSite, pageText, resetSite, settle } from './support/site.tsx';
import { eventsAt } from '../src/events/events.ts';
import { holiday, holidaysOff } from '../src/holiday/holiday.ts';

beforeEach(async () => {
  holiday.set(null);
  holidaysOff.set(undefined);
  await resetSite();
});
/** The events are set in days of UTC, the same moment for every player. */
const utc = (...parts: [number, number, number?, number?, number?, number?]): Date =>
  new Date(Date.UTC(parts[0], parts[1], parts[2] ?? 1, parts[3] ?? 0, parts[4] ?? 0, parts[5] ?? 0));

afterEach(() => {
  vi.useRealTimers();
  holiday.set(null);
  holidaysOff.set(undefined);
});

describe('the list of events', () => {
  const at = (year: number, month: number, day: number, hour = 0) => eventsAt(utc(year, month - 1, day, hour))[0]!;

  it('goes from the next dates to the event going on, and then to the same day of the year after', () => {
    expect(at(2026, 12, 19, 23)).toMatchObject({ running: false, from: utc(2026, 11, 20), to: utc(2027, 0, 7) });
    expect(at(2026, 12, 20)).toMatchObject({ running: true });
    expect(at(2027, 1, 7, 23)).toMatchObject({ running: true });
    expect(at(2027, 1, 8)).toEqual({ id: 'holidays', href: '/holidays', running: false, from: utc(2027, 11, 20), to: null });
    // Nobody set the dates of that year: it never says it is on.
    expect(at(2027, 12, 20)).toMatchObject({ running: false, from: utc(2028, 11, 20) });
  });

  it('puts the ones going on first, then the soonest, as soon as one is added', () => {
    const holidays = { id: 'holidays', href: '/holidays' } as const;
    const list = [
      { ...holidays, editions: [{ from: '2026-12-20', to: '2027-01-07' }] },
      { ...holidays, href: '/spring', editions: [{ from: '2027-04-01', to: '2027-04-10' }] },
    ];
    const order = (date: Date) => eventsAt(date, list).map(({ href }) => href);
    expect(order(utc(2026, 11, 1))).toEqual(['/holidays', '/spring']);
    expect(order(utc(2027, 0, 8))).toEqual(['/spring', '/holidays']);
    expect(order(utc(2027, 3, 11))).toEqual(['/holidays', '/spring']);
  });
});

describe('the page of events', () => {
  const open = async (now: Date, path = '/events') => {
    vi.useFakeTimers({ now, toFake: ['Date', 'setInterval', 'clearInterval'] });
    await openSite(path);
  };
  const count = () => findAll('.ligungi-countdown span').map((part) => part.textContent);

  it('counts down to the next event, here and on the page of the event', async () => {
    for (const path of ['/events', '/holidays']) {
      await open(utc(2026, 11, 17, 21, 59, 58), path);
      expect(find('.ligungi-event__state').textContent).toBe('Next event');
      expect(find('.ligungi-event__dates').textContent).toBe('December 20, 2026 to January 7, 2027');
      expect(count()).toEqual(['2 days', '2 hours', '0 minutes', '2 seconds']);
      await act(() => void vi.advanceTimersByTime(1000));
      expect(count()[3]).toBe('1 second');
      await resetSite();
    }
  });

  it('says it is on, with a link to it, and that it is paused when a moderator turned it off', async () => {
    await act(() => holiday.set('christmas'));
    await open(utc(2026, 11, 25));
    expect(find('.ligungi-event__state').textContent).toBe('Happening now');
    expect(find('.ligungi-event a').getAttribute('href')).toBe('/holidays');
    expect(document.querySelector('.ligungi-countdown')).toBeNull();
    // Neither on nor off is known yet, or the decorations could not be downloaded: that is no break.
    await act(() => holiday.set(null));
    await settle();
    expect(pageText()).not.toContain('Taking a short break.');
    await act(() => holidaysOff.set(true));
    await settle();
    expect(pageText()).toContain('Taking a short break.');
    expect(document.querySelector('.ligungi-event a, .ligungi-countdown')).toBeNull();
  });

  it('announces it again for the next year once it is over', async () => {
    await open(utc(2027, 0, 9));
    expect(find('.ligungi-event__dates').textContent).toBe('December 20, 2027');
    expect(count()[0]).toBe('345 days');
  });
});

describe('the next event on the home page', () => {
  const card = () => document.querySelector('.ligungi-home__event');
  const open = async (now: Date) => {
    vi.useFakeTimers({ now, toFake: ['Date', 'setInterval', 'clearInterval'] });
    await openSite('/');
  };

  it('counts down from a week before it starts, and goes once it does', async () => {
    await open(utc(2026, 11, 12, 23, 59));
    expect(card()).toBeNull();
    await resetSite();
    await open(utc(2026, 11, 13));
    expect(card()!.textContent).toContain('Holidays on ligungi');
    expect(findAll('.ligungi-home__event .ligungi-countdown span').map((part) => part.textContent)).toEqual(['7 days', '0 hours', '0 minutes', '0 seconds']);
    expect(card()!.querySelector('a')!.getAttribute('href')).toBe('/holidays');
    await act(() => holiday.set('christmas'));
    expect(card()).toBeNull();
  });
});
