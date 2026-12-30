// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AchievementId } from './looks.ts';
import type { UserRef } from './users.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The holidays of 2026 on the server's clock, days of UTC, as the decorations follow them too: every player sees and earns
 * them at the same moment.
 */
export const HOLIDAYS = {
  from: Date.UTC(2026, 11, 20),
  newYear: Date.UTC(2027, 0, 1),
  to: Date.UTC(2027, 0, 8),
  /** The Arenas of the holidays, by the day they start. */
  christmasArena: Date.UTC(2026, 11, 26),
  newYearArena: Date.UTC(2027, 0, 2),
  /** The twelve days of Christmas: a puzzle opens each day and stays until the end. */
  puzzlesFrom: Date.UTC(2026, 11, 25),
  puzzles: 12,
} as const;

export const holidaysOpen = (now: number): boolean => now >= HOLIDAYS.from && now < HOLIDAYS.to;

/**
 * On the page's root element, the room for the holidays' garland under the header. The server puts it in the pages it
 * sends, so that nothing moves when the site dresses up.
 */
export const HOLIDAY_ROOM_CLASS = 'ligungi-holiday-room';

export type HolidayArena = 'christmas' | 'newYear';

/** The holiday Arena that starts at `startsAt`, if any: the weekly Arena of that day, with its own name and rewards. */
export const holidayArena = (startsAt: number): HolidayArena | null => {
  const on = (day: number) => startsAt >= day && startsAt < day + DAY_MS;
  return on(HOLIDAYS.christmasArena) ? 'christmas' : on(HOLIDAYS.newYearArena) ? 'newYear' : null;
};

/**
 * Players needed to start a holiday Arena: fewer than a weekly one, so that its gift (3 games in it) stays within reach
 * in a quiet week. Its trophies still follow `arenaPrizes`, so a champion still needs `ARENA.minPlayers`.
 */
export const HOLIDAY_ARENA_MIN_PLAYERS = 2;

/** The players needed to start an Arena that starts at `startsAt`, given the number stored with it. */
export const arenaMinPlayers = (startsAt: number, stored: number): number => (holidayArena(startsAt) ? Math.min(stored, HOLIDAY_ARENA_MIN_PLAYERS) : stored);

/** The gifts, in the order shown. Each is an achievement, with its title and a part for the emblem. */
export const HOLIDAY_GIFTS = ['openedGift', 'festiveSpirit', 'snowman', 'christmasArena', 'firstSun', 'fireworks', 'yearOfTheSheep', 'allGifts'] as const;
export type HolidayGift = (typeof HOLIDAY_GIFTS)[number];

/** How many times the task of each gift has to be done. */
export const GIFT_GOALS: Readonly<Record<HolidayGift, number>> = {
  openedGift: 3,
  festiveSpirit: 3,
  snowman: 1,
  christmasArena: 3,
  firstSun: 1,
  fireworks: 3,
  yearOfTheSheep: 1,
  allGifts: HOLIDAY_GIFTS.length - 1,
};

/** Apart from the gifts: the twelve puzzles, the first mate of the year and the champions of both Arenas. */
export const HOLIDAY_HONORS = ['twelvePuzzles', 'firstMate', 'christmasChampion', 'newYearChampion'] as const;

/**
 * A game counts for the gifts between two accounts, rated or casual, with at least this many moves on the board (both
 * sides, the draft left out) and only so many times a day against the same player.
 */
export const HOLIDAY_GAME_MOVES = 20;
export const HOLIDAY_GAMES_A_DAY = 2;

/** The first mate of 2027: its moves on the board, and the rated games each player must have finished before the year. */
export const FIRST_MATE_MOVES = 30;
export const FIRST_MATE_GAMES = 5;

/** When the puzzle of each day opens, counted from 0. */
export const puzzleOpensAt = (day: number): number => HOLIDAYS.puzzlesFrom + day * DAY_MS;

export interface GiftView {
  readonly id: HolidayGift;
  readonly done: number;
  readonly goal: number;
}

export interface CalendarPuzzle {
  readonly opensAt: number;
  /** Null until it opens. */
  readonly id: string | null;
  readonly solved: boolean;
}

/** `GET /api/holidays`: what the player has done of it (nothing without an account). */
export interface HolidaysView {
  readonly open: boolean;
  readonly gifts: readonly GiftView[];
  readonly puzzles: readonly CalendarPuzzle[];
  /** The first mate of 2027: whose it is, or that one is being looked at by the moderators. */
  readonly firstMate: { readonly player: UserRef | null; readonly pending: boolean };
  /** The viewer's achievements of the holidays. */
  readonly earned: readonly AchievementId[];
}

/** `GET /api/mod/holidays`: the switch of the holidays and the first mate of 2027. */
export interface ModHolidays {
  readonly on: boolean;
  readonly firstMate: FirstMateReview | null;
}

/** The earliest mate that qualifies as the first of 2027, for a moderator to look at and confirm. */
export interface FirstMateReview {
  readonly game: string;
  readonly winner: UserRef;
  readonly loser: UserRef;
  readonly at: number;
  readonly moves: number;
  readonly confirmed: boolean;
}
