// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';

/**
 * Seconds. A Fischer clock adds `increment` after every move. A byo-yomi clock has no increment: once the main time
 * (`initial`, which may be 0) runs out, every move must be made within `byoyomi` seconds, and each period overrun uses
 * up one of the `periods`; the flag falls when none is left.
 */
export interface TimeControl {
  readonly initial: number;
  readonly increment: number;
  readonly byoyomi?: number;
  readonly periods?: number;
}

/** Seconds per move offered for byo-yomi, and how many periods a player may have. */
export const BYOYOMI_SECONDS: readonly number[] = [10, 20, 30, 60];
export const BYOYOMI_PERIODS_MAX = 3;

export const isByoyomi = (tc: TimeControl | null): tc is TimeControl & { readonly byoyomi: number; readonly periods: number } =>
  tc !== null && (tc.byoyomi ?? 0) > 0 && (tc.periods ?? 0) > 0;

/** A byo-yomi clock read from the time left until the flag falls: the main time, then the current period and how many are left. */
export interface ByoyomiState {
  readonly main: number;
  readonly period: number;
  readonly periods: number;
}

/**
 * Splits a byo-yomi clock's time until the flag falls (`ms`, as `ClockView` sends it) into what a clock shows. The
 * server keeps that single number: the main time plus every period left, with the current period reset after each move.
 */
export const byoyomiState = (ms: number, tc: TimeControl & { readonly byoyomi: number; readonly periods: number }): ByoyomiState => {
  const period = tc.byoyomi * 1000;
  const all = period * tc.periods;
  if (ms > all) return { main: ms - all, period, periods: tc.periods };
  const periods = Math.max(0, Math.ceil(ms / period));
  return { main: 0, period: Math.max(0, ms - Math.max(0, periods - 1) * period), periods };
};

export const TIME_PRESETS: readonly TimeControl[] = [
  { initial: 300, increment: 3 },
  { initial: 600, increment: 5 },
  { initial: 900, increment: 10 },
  { initial: 1800, increment: 0 },
  { initial: 1800, increment: 20 },
  { initial: 3600, increment: 30 },
];

/**
 * The preset suggested for each mode, highlighted in quick pairing and set when creating a game, so the few players
 * looking for a game of a mode end up on the same seeks. 10+5 for every mode: the clock most games on the site were
 * played with, in every mode, and one of the two the weekend tournaments take in turn; 5 minutes runs out in the modes
 * with a draft.
 */
export const SUGGESTED_TIME: Readonly<Record<Mode, TimeControl>> = {
  intro: { initial: 600, increment: 5 },
  beginner: { initial: 600, increment: 5 },
  intermediate: { initial: 600, increment: 5 },
  advanced: { initial: 600, increment: 5 },
};

/** The speed categories of a game, as on lichess: from the clock's estimated length, or correspondence. */
export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export type Speed = (typeof SPEEDS)[number];

/**
 * A game's speed, `null` for a game with no clock. lichess estimates a game at 40 moves: the initial time plus 40
 * increments, under 3 minutes bullet, under 8 blitz, under 25 rapid. A byo-yomi period counts like an increment.
 */
export const speedOf = (tc: TimeControl | null, daysPerMove: number | null = null): Speed | null => {
  if (daysPerMove) return 'correspondence';
  if (!tc) return null;
  const seconds = tc.initial + 40 * (tc.increment + (isByoyomi(tc) ? tc.byoyomi : 0));
  if (seconds < 180) return 'bullet';
  if (seconds < 480) return 'blitz';
  if (seconds < 1500) return 'rapid';
  return 'classical';
};

/** Days per move offered for correspondence games. */
export const CORRESPONDENCE_DAYS: readonly number[] = [1, 3, 7, 14];

/** Longest draft queue a player may set: every piece of the hand plus the done declaration. */
export const DRAFT_QUEUE_MAX = 26;

/** Most premoves a player may line up after the draft; a correspondence game takes one. */
export const PREMOVES_MAX = 10;

/** How long a correspondence challenge or seek waits for an answer, against two hours for other challenges. */
export const CORRESPONDENCE_WAIT_DAYS = 7;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** `10+5` for a Fischer clock; `10|30s`, or `10|3×30s` with several periods, for byo-yomi (lishogi's notation). */
export const formatTimeControl = (tc: TimeControl | null): string => {
  if (!tc) return '∞';
  const minutes = tc.initial % 60 === 0 ? String(tc.initial / 60) : (tc.initial / 60).toFixed(1);
  if (isByoyomi(tc)) return `${minutes}|${tc.periods > 1 ? `${tc.periods}×` : ''}${tc.byoyomi}s`;
  return `${minutes}+${tc.increment}`;
};

export const sameTimeControl = (a: TimeControl | null, b: TimeControl | null): boolean =>
  a === b ||
  (!!a && !!b && a.initial === b.initial && a.increment === b.increment && (a.byoyomi ?? 0) === (b.byoyomi ?? 0) && (a.periods ?? 0) === (b.periods ?? 0));

/** Seconds a player gives the opponent with the "extra time" button, as on lichess. */
export const EXTRA_TIME_SECONDS = 15;
