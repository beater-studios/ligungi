// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAILY_PUZZLE_WEEK, dailyStreak, dailyWeek, type DailyPuzzleDays, type PuzzleView } from '@ligungi/protocol';
import { api } from '../core/api.ts';
import { serverNow } from '../core/serverClock.ts';
import { localJson } from '../syncedProgress.ts';

const store = localJson('ligungi.dailyPuzzleDays');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today, in UTC, as the puzzle of the day counts days. */
export const utcToday = (): string => new Date(serverNow()).toISOString().slice(0, 10);

/** The waits before each try at asking the server which day a puzzle is of. */
const ASK_AFTER_MS = [0, 5_000, 30_000];

/** Today when the puzzle is the puzzle of the day; `null` when it is not, or when the server cannot be reached. */
export const dailyDayOf = async (puzzle: string): Promise<string | null> => {
  for (const wait of ASK_AFTER_MS) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return (await api.get<PuzzleView>(`/api/puzzles/${puzzle}`)).daily;
    } catch {
      // Asked again below.
    }
  }
  return null;
};

const read = (): string[] => {
  const value = store.read();
  return Array.isArray(value) ? value.filter((day): day is string => typeof day === 'string' && DAY.test(day)) : [];
};

/**
 * Without an account, the browser keeps the days its player solved the puzzle of the day: all of them, about 5 KB a
 * year, since the current and the longest streaks are counted from them.
 */
export const addLocalDailyDay = (day: string): void => store.write([...new Set([...read(), day])].sort());

/** The days kept in this browser, shaped as the server gives an account's. */
export const localDailyDays = (today: string): DailyPuzzleDays => {
  const days = read();
  const week = new Set(dailyWeek(today));
  return { recent: days.filter((day) => week.has(day)).slice(-DAILY_PUZZLE_WEEK), ...dailyStreak(days, today), attempt: null };
};
