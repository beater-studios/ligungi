// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RhythmView } from '@ligungi/protocol';

/**
 * The thresholds of the rhythm measure. A person thinks longer where the position offers more, and their think times
 * spread widely (a coefficient of variation near 1 is common); someone copying another program's moves tends to answer
 * after about the same delay whatever the position. Signals for the moderators only, never a sanction.
 */
export const RHYTHM = {
  /** Below this many measured moves the measure says nothing. */
  minMoves: 15,
  /** Moves answered faster than this are premoves or forced replies: left out. */
  instantMs: 500,
  /** Moves played with less than this on the clock are time trouble, where everyone plays fast and even: left out. */
  timeTroubleMs: 30_000,
  /** The band around the median, as a share of it, that `band` counts moves within. */
  band: 0.2,
  /** A coefficient of variation at or below this is a low variation. */
  maxVariation: 0.35,
  /** A rank correlation with the position's moves below this means the think time barely follows it. */
  maxCorrelation: 0.2,
} as const;

/** One of the player's moves in the play phase: its think time, how many moves the position offered, and time trouble. */
export interface TimedMove {
  readonly thinkMs: number;
  readonly complexity: number;
  readonly timeTrouble: boolean;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** The ranks of `values`, ties sharing the average of their ranks. */
const ranks = (values: readonly number[]): number[] => {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const result = new Array<number>(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.value === order[i]!.value) j++;
    for (let k = i; k <= j; k++) result[order[k]!.index] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return result;
};

const pearson = (xs: readonly number[], ys: readonly number[]): number | null => {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy);
};

/** Spearman's rank correlation; `null` when either series never changes. */
export const rankCorrelation = (xs: readonly number[], ys: readonly number[]): number | null => (xs.length < 2 ? null : pearson(ranks(xs), ranks(ys)));

const round = (value: number, digits: number): number => Number(value.toFixed(digits));

/**
 * The rhythm of one player's moves in one game. Time trouble and instant moves are left out; over the rest: the median
 * think time, the coefficient of variation (standard deviation over mean), the share within `RHYTHM.band` of the median
 * and Spearman's rank correlation between think time and the position's legal moves. A regular rhythm needs at least
 * `RHYTHM.minMoves` measured moves, a variation at or below `RHYTHM.maxVariation` and a correlation below
 * `RHYTHM.maxCorrelation` (or none, when the positions never differed).
 */
export const rhythmOf = (moves: readonly TimedMove[]): RhythmView => {
  const measured = moves.filter((move) => !move.timeTrouble && move.thinkMs >= RHYTHM.instantMs);
  if (measured.length === 0) return { moves: moves.length, measured: 0, medianMs: 0, variation: 0, band: 0, correlation: null, regular: null };
  const times = measured.map((move) => move.thinkMs);
  const mid = median(times);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const deviation = Math.sqrt(times.reduce((sum, time) => sum + (time - mean) ** 2, 0) / times.length);
  const variation = deviation / mean;
  const band = times.filter((time) => Math.abs(time - mid) <= RHYTHM.band * mid).length / times.length;
  const correlation = rankCorrelation(
    times,
    measured.map((move) => move.complexity),
  );
  const regular = measured.length < RHYTHM.minMoves ? null : variation <= RHYTHM.maxVariation && (correlation === null || correlation < RHYTHM.maxCorrelation);
  return {
    moves: moves.length,
    measured: measured.length,
    medianMs: Math.round(mid),
    variation: round(variation, 3),
    band: round(band, 3),
    correlation: correlation === null ? null : round(correlation, 3),
    regular,
  };
};
