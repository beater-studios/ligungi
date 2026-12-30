// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, HOLIDAYS } from '@ligungi/protocol';
import { serverNow } from '../core/serverClock.ts';
import { socket } from '../core/socket.ts';
import { createStore } from '../core/store.ts';

/**
 * The site dresses up between two days of UTC, the server's calendar, both included, and goes back by itself: every player
 * sees it at the same moment, whatever their time zone.
 */
export type Holiday = 'christmas' | 'newYear';
/** Christmas goes until the day of its Arena. The dates are the protocol's, by which the server gives the gifts too. */
const NEW_YEAR_FROM = HOLIDAYS.christmasArena + DAY_MS;

/** The last day of the holidays under way, shown to the player (a day of UTC, `timeZone: 'UTC'`). */
export const HOLIDAYS_END = new Date(HOLIDAYS.to - DAY_MS);

const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
/** The first and the last day of all of them, as one event. */
export const HOLIDAY_DATES = { from: dayOf(new Date(HOLIDAYS.from)), to: dayOf(HOLIDAYS_END) } as const;

/** Boards and piece colors offered only meanwhile, as `gg-theme-<name>` and `gg-pieces-<name>` of `holiday.scss`. */
export const HOLIDAY_BOARDS = ['snow', 'fir', 'starry', 'dawn'] as const;
export type HolidayBoard = (typeof HOLIDAY_BOARDS)[number];
export const HOLIDAY_PIECES = ['frost', 'festive', 'gingerbread', 'gilded'] as const;
export type HolidayPieces = (typeof HOLIDAY_PIECES)[number];

/** What each holiday offers; the New Year keeps what came before it. */
export const offeredBoards = (holiday: Holiday): readonly HolidayBoard[] => (holiday === 'newYear' ? HOLIDAY_BOARDS : HOLIDAY_BOARDS.slice(0, 3));
export const offeredPieces = (holiday: Holiday): readonly HolidayPieces[] => (holiday === 'newYear' ? HOLIDAY_PIECES : HOLIDAY_PIECES.slice(0, 3));

export const holidayOn = (date: Date): Holiday | null => {
  const now = date.getTime();
  return now < HOLIDAYS.from || now >= HOLIDAYS.to ? null : now < NEW_YEAR_FROM ? 'christmas' : 'newYear';
};

/** The holiday the site is dressed for. None until `startHolidays`, so the prerendered pages never carry one. */
export const holiday = createStore<Holiday | null>(null);

/** Whether the moderators turned the holidays off; undefined until the site knows, and has dressed up if it could. */
export const holidaysOff = createStore<boolean | undefined>(undefined);

const PREVIEW_KEY = 'ligungi.holiday';

/** `?holiday=christmas` (or `newYear`, or `off`) shows the site as on another date, for this tab, to check it beforehand. */
const preview = (): Holiday | 'off' | null => {
  const known = (value: string | null): Holiday | 'off' | null => (value === 'christmas' || value === 'newYear' || value === 'off' ? value : null);
  const asked = known(new URLSearchParams(window.location.search).get('holiday'));
  try {
    if (asked) sessionStorage.setItem(PREVIEW_KEY, asked);
    return asked ?? known(sessionStorage.getItem(PREVIEW_KEY));
  } catch {
    return asked;
  }
};

/**
 * Follows the calendar from now on. The styles and drawings load only when there is a holiday, and the site changes once
 * they are in; without them (no connection) it stays as it is. `allowed`: the moderators' switch, which can also change
 * while the page is open. A preview ignores it, to check a holiday that is off.
 */
export const startHolidays = (allowed: boolean, styles: () => Promise<unknown> = () => import('./holiday.scss')): Promise<void> => {
  const shown = preview();
  let on = allowed;
  const current = () => (shown === 'off' ? null : (shown ?? (on ? holidayOn(new Date(serverNow())) : null)));
  const update = async (): Promise<void> => {
    if (current() !== holiday.get()) {
      try {
        if (current()) await styles();
        // Asked again: it may have been turned off while the styles loaded.
        holiday.set(current());
      } catch {}
    }
    const off = shown === 'off' || (shown === null && !on);
    if (off !== holidaysOff.get()) holidaysOff.set(off);
  };
  socket.on((message) => {
    if (message.t !== 'holidays') return;
    on = message.on;
    void update();
  });
  // A page left open changes with the day too.
  setInterval(() => void update(), 60_000);
  return update();
};
