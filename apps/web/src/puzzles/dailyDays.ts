// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAILY_PUZZLE_WEEK, dailyStreak, dailyWeek, type DailyPuzzleDays } from '@ligungi/protocol';
import { localJson } from '../syncedProgress.ts';

const store = localJson('ligungi.dailyPuzzleDays');
/** Enough for the longest streak anyone keeps in a browser, without growing for ever. */
const KEPT = 400;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today, in UTC, as the puzzle of the day counts days. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

const read = (): string[] => {
  const value = store.read();
  return Array.isArray(value) ? value.filter((day): day is string => typeof day === 'string' && DAY.test(day)) : [];
};

/** Without an account, the browser keeps the days its player solved the puzzle of the day. */
export const addLocalDailyDay = (day: string): void => store.write([...new Set([...read(), day])].sort().slice(-KEPT));

/** The days kept in this browser, shaped as the server gives an account's. */
export const localDailyDays = (today: string): DailyPuzzleDays => {
  const days = read();
  const week = new Set(dailyWeek(today));
  return { recent: days.filter((day) => week.has(day)).slice(-DAILY_PUZZLE_WEEK), ...dailyStreak(days, today), attempt: null };
};
