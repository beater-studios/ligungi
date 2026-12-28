// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, type TimeControl } from './time.ts';

const WEEK_MS = 7 * DAY_MS;

/** The weekend tournaments: the weekly Arena on Saturday and the Swiss on Sunday. */
export type TournamentKind = 'arena' | 'swiss';

/**
 * The two clocks the weekend tournaments take in turn: players asked both for a faster one and for one with time to
 * think. Every tournament counts the same, whatever its clock.
 */
export const TOURNAMENT_CLOCKS: { readonly fast: TimeControl; readonly slow: TimeControl } = {
  fast: { initial: 600, increment: 5 },
  slow: { initial: 900, increment: 10 },
};

/**
 * Saturday 9 January 2027 at 00:00 UTC, the first weekend the clocks take turns: that weekend the Arena plays the fast
 * clock and the Swiss the slow one, the next weekend the other way round, and so on. Every Arena before it plays the fast
 * clock.
 */
export const CLOCK_ROTATION_START = Date.UTC(2027, 0, 9);

/** The clock of the Arena or the Swiss that starts at `startsAt` (epoch ms): never the same as the other one's that weekend. */
export const tournamentClock = (kind: TournamentKind, startsAt: number): TimeControl => {
  const weekend = Math.max(0, Math.floor((startsAt - CLOCK_ROTATION_START) / WEEK_MS));
  const arenaFast = weekend % 2 === 0;
  return (kind === 'arena') === arenaFast ? TOURNAMENT_CLOCKS.fast : TOURNAMENT_CLOCKS.slow;
};

/** A weekly start: the day of the week (0 = Sunday, UTC), the time (UTC) and the first one, before which there is none. */
export interface WeeklySchedule {
  readonly weekday: number;
  readonly hour: number;
  readonly minute: number;
  readonly firstStart: number;
}

/** The first start of `schedule` strictly after `after` (epoch ms), never before its first one. */
export const nextWeeklyStart = (schedule: WeeklySchedule, after: number): number => {
  if (after < schedule.firstStart) return schedule.firstStart;
  const date = new Date(after);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), schedule.hour, schedule.minute);
  let at = start + ((schedule.weekday - date.getUTCDay() + 7) % 7) * DAY_MS;
  if (at <= after) at += WEEK_MS;
  return at;
};
