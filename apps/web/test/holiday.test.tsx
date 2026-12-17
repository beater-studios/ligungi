// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, settle } from './support/site.tsx';
import { holiday, holidayOn, offeredBoards, startHolidays, type Holiday } from '../src/holiday/holiday.ts';
import { HOLIDAY_CARD_KEY } from '../src/holiday/HolidayCard.tsx';
import { prefs, updatePrefs } from '../src/prefs/prefs.ts';
import { playSound } from '../src/sound.ts';

const bell = vi.hoisted(() => ({ rung: 0 }));
vi.mock('../src/holiday/bell.ts', () => ({ ringBell: () => void bell.rung++ }));

beforeEach(async () => {
  bell.rung = 0;
  holiday.set(null);
  sessionStorage.clear();
  await resetSite();
});
afterEach(() => {
  vi.useRealTimers();
  holiday.set(null);
});

const celebrate = async (now: Holiday | null) => {
  await act(() => holiday.set(now));
  await settle();
};
const root = document.documentElement.classList;
const choose = (group: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${group}"]`).find((radio) => radio.closest('label')?.textContent?.trim() === label));

describe('the holiday calendar', () => {
  it('follows the dates of the player, both ends included', () => {
    const on = (month: number, day: number, hour: number, year = 2026) => holidayOn(new Date(year, month - 1, day, hour));
    expect(on(12, 19, 23)).toBeNull();
    expect(on(12, 20, 0)).toBe('christmas');
    expect(on(12, 26, 23)).toBe('christmas');
    expect(on(12, 27, 0)).toBe('newYear');
    expect(on(1, 7, 23, 2027)).toBe('newYear');
    expect(on(1, 8, 0, 2027)).toBeNull();
    expect(on(12, 25, 12, 2027)).toBeNull();
  });

  it('loads the styles only for a holiday, and stays as it is when they cannot load', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 19, 23, 59, 30) });
    const styles = vi.fn(() => Promise.resolve());
    await startHolidays(styles);
    expect(styles).not.toHaveBeenCalled();
    expect(holiday.get()).toBeNull();
    // A page left open over midnight.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(styles).toHaveBeenCalledTimes(1);
    expect(holiday.get()).toBe('christmas');

    holiday.set(null);
    vi.clearAllTimers();
    await startHolidays(() => Promise.reject(new Error('offline')));
    expect(holiday.get()).toBeNull();
    vi.clearAllTimers();
  });

  it('can be seen on another date from the address, for the tab', async () => {
    vi.useFakeTimers({ now: new Date(2026, 5, 1) });
    window.history.replaceState(null, '', '/?holiday=newYear');
    await startHolidays(async () => undefined);
    expect(holiday.get()).toBe('newYear');
    window.history.replaceState(null, '', '/?holiday=off');
    vi.setSystemTime(new Date(2026, 11, 25));
    await startHolidays(async () => undefined);
    expect(holiday.get()).toBeNull();
    vi.clearAllTimers();
    window.history.replaceState(null, '', '/');
  });
});

describe('the holiday screen', () => {
  it('mixes any board with any pieces, over the ones the player has, and gives those back', async () => {
    await celebrate('christmas');
    await openSite('/holidays');
    const { boardTheme, discPalette } = prefs.get();
    await choose('holiday-board', 'Snow');
    await choose('holiday-pieces', 'Gingerbread');
    expect(prefs.get()).toMatchObject({ holidayBoard: 'snow', holidayPieces: 'gingerbread', boardTheme, discPalette });
    expect([root.contains('gg-theme-snow'), root.contains(`gg-theme-${boardTheme}`)]).toEqual([true, false]);
    expect([root.contains('gg-pieces-gingerbread'), root.contains(`gg-pieces-${discPalette}`)]).toEqual([true, false]);

    // The holiday ends: nothing to put back.
    await celebrate(null);
    expect([root.contains('gg-theme-snow'), root.contains(`gg-theme-${boardTheme}`)]).toEqual([false, true]);
    expect(pageText()).toContain('No holidays right now');

    await celebrate('christmas');
    await click(findAll('button').find((button) => button.textContent === 'Back to mine'));
    expect(prefs.get()).toMatchObject({ holidayBoard: null, holidayPieces: null });
  });

  it('brings the sunrise board with the New Year', async () => {
    expect(offeredBoards('christmas')).not.toContain('dawn');
    await celebrate('newYear');
    await openSite('/holidays');
    expect(findAll('input[name="holiday-board"]')).toHaveLength(5);
  });

  it('rings the bell to hear it, and with the moves only once turned on', async () => {
    await celebrate('christmas');
    await openSite('/holidays');
    await click(findAll('.ligungi-holiday button').find((button) => button.textContent === 'Test'));
    expect(bell.rung).toBe(1);
    playSound('move');
    expect(bell.rung).toBe(1);
    await click(find('#holiday-bell'));
    playSound('move');
    playSound('victory');
    expect(bell.rung).toBe(2);
    updatePrefs({ sound: false });
    playSound('capture');
    updatePrefs({ sound: true });
    holiday.set(null);
    playSound('capture');
    expect(bell.rung).toBe(2);
  });

  it('turns the decorations off', async () => {
    await celebrate('christmas');
    await openSite('/holidays');
    expect(root.contains('ligungi-decor--christmas')).toBe(true);
    expect(document.querySelector('.ligungi-sky')).not.toBeNull();
    await click(find('#holiday-decor'));
    expect(root.contains('ligungi-decor')).toBe(false);
    expect(document.querySelector('.ligungi-sky')).toBeNull();
  });
});

describe('the holidays on the rest of the site', () => {
  it('invites on the home page once per holiday, until closed', async () => {
    await openSite('/');
    expect(document.querySelector('.ligungi-home__holiday')).toBeNull();
    await celebrate('christmas');
    expect(find('.ligungi-home__holiday a').getAttribute('href')).toBe('/holidays');
    await click(find('.ligungi-home__holiday-close'));
    expect(document.querySelector('.ligungi-home__holiday')).toBeNull();
    expect(localStorage.getItem(HOLIDAY_CARD_KEY)).toBe('christmas');
    await celebrate('newYear');
    expect(find('.ligungi-home__holiday').textContent).toContain('Dress ligungi for the New Year');
  });

  it('has its entry in the menu, which names the board in use', async () => {
    await celebrate('christmas');
    updatePrefs({ holidayBoard: 'fir' });
    await openSite('/');
    await click(find('.dasher .toggle'));
    expect(find('#dasher_app a[href="/holidays"]').textContent).toBe('Christmas on ligungi');
    expect(find('#dasher_app .subs').textContent).toContain('Fir tree');
  });

  it('lets the settings take a holiday board off by picking any of the usual ones', async () => {
    await celebrate('christmas');
    updatePrefs({ holidayBoard: 'fir', holidayPieces: 'frost' });
    await openSite('/settings');
    const usual = findAll<HTMLInputElement>('input[name="pref-boardTheme"]');
    expect(usual.some((radio) => radio.checked)).toBe(false);
    expect(pageText()).toContain('You are using a holiday board or pieces.');
    await click(usual.find((radio) => radio.value === 'on' && radio.id === `pref-boardTheme-${prefs.get().boardTheme}`));
    expect(prefs.get()).toMatchObject({ holidayBoard: null, holidayPieces: 'frost' });
  });
});
