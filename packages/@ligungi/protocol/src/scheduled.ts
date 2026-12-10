// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ErrorCode } from './errors.ts';
import { parseSettings, type GameSettings } from './lobby.ts';
import { DAY_MS } from './time.ts';
import type { Opponent } from './users.ts';

const MINUTE = 60_000;

/**
 * Scheduled games: a player proposes a live game for a set time, the first one to sign up takes it, both confirm they
 * are there in the last minutes, and the server starts it at that time. A no-show is never paid in rating: it blocks
 * scheduled games for a while, and rated ones count twice and block every rated game.
 */
export const SCHEDULE = {
  /** How far ahead a game may be proposed. */
  minAheadMs: 15 * MINUTE,
  maxAheadMs: 7 * DAY_MS,
  /** Scheduled games a player may have open (proposed and not started) at once. */
  maxOpen: 3,
  /** Leaving later than this before the time counts as a no-show. */
  freeCancelMs: 30 * MINUTE,
  /** The reminders before the time, and when "I'm here" opens. */
  reminderMs: 60 * MINUTE,
  checkInMs: 10 * MINUTE,
  /** How long after the time a player may still confirm before the game is called off as a no-show. */
  graceMs: 5 * MINUTE,
  /** No-shows count for this long. */
  noShowDays: 30,
  /** The attendance shows beside a player once they have this many scheduled games. */
  attendanceShownFrom: 5,
  /** Who may play a rated scheduled game. */
  rated: { minAccountDays: 7, minGames: 3, minAttendance: 0.8 },
} as const;

/** How long a player is kept out after their no-shows of the last `SCHEDULE.noShowDays` (rated ones count twice). */
export const scheduleBlockMs = (strikes: number): number => (strikes >= 3 ? 7 * DAY_MS : strikes >= 2 ? DAY_MS : 0);

/**
 * `open`: waiting for an opponent; `full`: both signed up, waiting for the time; `started`: the game was created
 * (`gameId`); `canceled`: withdrawn, or the time came with nobody signed up; `missed`: someone did not show up.
 */
export const SCHEDULED_STATUSES = ['open', 'full', 'started', 'canceled', 'missed'] as const;
export type ScheduledStatus = (typeof SCHEDULED_STATUSES)[number];

/** Scheduled games a player showed up for, of those they were signed up for until the time. */
export interface Attendance {
  readonly attended: number;
  readonly total: number;
}

export interface ScheduledPlayer extends Opponent {
  /** `null` until they have `SCHEDULE.attendanceShownFrom` scheduled games. */
  readonly attendance: Attendance | null;
  /** Confirmed they are there for the game. */
  readonly here: boolean;
}

export interface ScheduledGameView {
  readonly id: string;
  /** Always a live game: a clock, no days per move. */
  readonly settings: GameSettings;
  readonly startsAt: number;
  readonly creator: ScheduledPlayer;
  readonly opponent: ScheduledPlayer | null;
  readonly status: ScheduledStatus;
  readonly gameId: string | null;
  /** The viewer's part in it. */
  readonly role: 'creator' | 'opponent' | null;
}

/** Where a player stands with scheduled games: the blocks their no-shows brought and whether they may play rated ones. */
export interface ScheduleStanding {
  readonly noShows: number;
  readonly blockedUntil: number | null;
  /** Every rated game, after a no-show in a rated scheduled game. */
  readonly ratedBlockedUntil: number | null;
  readonly canScheduleRated: boolean;
}

export interface ScheduledList {
  /** Open games anyone may join, then the viewer's own, by time. */
  readonly games: readonly ScheduledGameView[];
  /** `null` when signed out. */
  readonly standing: ScheduleStanding | null;
}

/** A new scheduled game: the settings of a live game and its time, `now` being the server's clock. */
export const parseSchedule = (input: unknown, now: number): { settings: GameSettings; startsAt: number } | ErrorCode => {
  const settings = parseSettings(input);
  if (typeof settings === 'string') return settings;
  if (settings.timeControl === null || settings.daysPerMove !== null) return 'scheduleNeedsClock';
  const startsAt = (input as { startsAt?: unknown }).startsAt;
  if (typeof startsAt !== 'number' || !Number.isInteger(startsAt)) return 'invalidScheduleTime';
  if (startsAt < now + SCHEDULE.minAheadMs || startsAt > now + SCHEDULE.maxAheadMs) return 'invalidScheduleTime';
  return { settings, startsAt };
};
