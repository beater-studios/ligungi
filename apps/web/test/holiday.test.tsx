// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PUZZLES } from '@ligungi/content/puzzles';
import { GIFT_GOALS, HOLIDAY_GIFTS, puzzleOpensAt, type HolidayGift, type HolidaysView, type ServerMessage } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALICE } from './support/fixtures.ts';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from './support/site.tsx';
import { socket } from '../src/core/socket.ts';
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
    await startHolidays(true, styles);
    expect(styles).not.toHaveBeenCalled();
    expect(holiday.get()).toBeNull();
    // A page left open over midnight.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(styles).toHaveBeenCalledTimes(1);
    expect(holiday.get()).toBe('christmas');

    holiday.set(null);
    vi.clearAllTimers();
    await startHolidays(true, () => Promise.reject(new Error('offline')));
    expect(holiday.get()).toBeNull();
    vi.clearAllTimers();
  });

  it('can be seen on another date from the address, for the tab', async () => {
    vi.useFakeTimers({ now: new Date(2026, 5, 1) });
    window.history.replaceState(null, '', '/?holiday=newYear');
    await startHolidays(true, async () => undefined);
    expect(holiday.get()).toBe('newYear');
    window.history.replaceState(null, '', '/?holiday=off');
    vi.setSystemTime(new Date(2026, 11, 25));
    await startHolidays(true, async () => undefined);
    expect(holiday.get()).toBeNull();
    vi.clearAllTimers();
    window.history.replaceState(null, '', '/');
  });

  it('stays off when the moderators turned it off, follows the switch, and can still be previewed', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 25) });
    const listeners: ((message: ServerMessage) => void)[] = [];
    const on = vi.spyOn(socket, 'on').mockImplementation((listener) => (listeners.push(listener), () => undefined));
    const turn = (value: boolean) => listeners.at(-1)!({ t: 'holidays', on: value });
    let loaded = () => {};
    const styles = vi.fn(() => new Promise<void>((resolve) => (loaded = resolve)));
    await startHolidays(false, styles);
    expect(holiday.get()).toBeNull();
    expect(styles).not.toHaveBeenCalled();
    turn(true);
    loaded();
    await vi.advanceTimersByTimeAsync(0);
    expect(holiday.get()).toBe('christmas');
    turn(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(holiday.get()).toBeNull();
    // Turned off while the styles were on their way.
    turn(true);
    turn(false);
    loaded();
    await vi.advanceTimersByTimeAsync(0);
    expect(holiday.get()).toBeNull();
    vi.clearAllTimers();

    window.history.replaceState(null, '', '/?holiday=christmas');
    await startHolidays(false, async () => undefined);
    expect(holiday.get()).toBe('christmas');
    vi.clearAllTimers();
    on.mockRestore();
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

const gifts = (done: Partial<Record<HolidayGift, number>> = {}): HolidaysView['gifts'] =>
  HOLIDAY_GIFTS.map((id) => ({ id, done: done[id] ?? 0, goal: GIFT_GOALS[id] }));
const VIEW: HolidaysView = {
  open: true,
  gifts: gifts({ openedGift: 3, festiveSpirit: 2 }),
  puzzles: Array.from({ length: 12 }, (_, day) => ({ opensAt: puzzleOpensAt(day), id: day < 3 ? `0000000${day}` : null, solved: day === 0 })),
  firstMate: { player: null, pending: false },
  earned: ['openedGift'],
};

describe('what there is to earn in the holidays', () => {
  it('shows each gift with what it gives and how far the player is', async () => {
    server.get('/api/holidays', VIEW);
    await celebrate('christmas');
    await openSite('/holidays', { account: ALICE });
    const items = findAll('.ligungi-gifts li');
    expect(items).toHaveLength(8);
    expect(find('#holiday-gifts').textContent).toContain('1 of 8 open');
    expect([items[0]!.classList.contains('is-open'), items[0]!.textContent]).toEqual([true, expect.stringContaining('Gives the Gift symbol')]);
    expect(items[1]!.textContent).toContain('2 of 3');
    expect(find('#holiday-gifts').textContent).toContain('at least 20 moves on the board');
  });

  it('shows a visitor the gifts without their progress, and how to get an account', async () => {
    server.get('/api/holidays', { ...VIEW, earned: [], gifts: gifts() });
    await celebrate('christmas');
    await openSite('/holidays');
    expect(find('#holiday-gifts a').getAttribute('href')).toBe('/login');
    expect(document.querySelector('.ligungi-gifts__progress')).toBeNull();
  });

  it('opens a door of the calendar each day, and leads from the puzzle back to it', async () => {
    server.get('/api/holidays', VIEW);
    await celebrate('christmas');
    await openSite('/holidays', { account: ALICE });
    const doors = findAll('.ligungi-doors li');
    expect(doors.map((door) => door.querySelector('a')?.getAttribute('href') ?? null).filter(Boolean)).toEqual([
      '/puzzles/00000000',
      '/puzzles/00000001',
      '/puzzles/00000002',
    ]);
    expect(doors[0]!.querySelector('a')!.getAttribute('aria-label')).toBe('Puzzle 1, solved');
    expect(doors[3]!.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Puzzle 4, opens on Dec 28');

    const { id } = PUZZLES[0]!;
    server.get('/api/holidays', { ...VIEW, puzzles: [{ opensAt: 0, id, solved: false }] });
    await openSite(`/puzzles/${id}`, { account: ALICE });
    await vi.waitFor(async () => {
      await settle();
      expect(find('.ligungi-side__links a[href="/holidays"]').textContent).toBe('The 12 Christmas puzzles');
    });
  });

  it('says who gave the first mate of the year, or that one is being reviewed', async () => {
    server.get('/api/holidays', { ...VIEW, firstMate: { player: null, pending: true } });
    await celebrate('newYear');
    await openSite('/holidays');
    expect(find('#holiday-first-mate').textContent).toContain('is being reviewed');
    await resetSite();
    server.get('/api/holidays', { ...VIEW, firstMate: { player: ALICE, pending: false } });
    await celebrate('newYear');
    await openSite('/holidays');
    expect(find('#holiday-first-mate a').textContent).toBe('It went to alice.');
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
