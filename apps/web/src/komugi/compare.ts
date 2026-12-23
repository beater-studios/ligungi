// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// The moderators' comparison of a player's moves with Komugi's choices (fair play signals). Pure: the searches are done
// elsewhere, in the moderator's browser.
//
// Each move of the play phase is judged inside one search of the position it was played from: whether it is the move
// Komugi would play there, whether it is among its three best, and how much expected score it gives up against that
// move, from the mover's side.
//
// Komugi's choice is the root move the engine ranks first (`rankRootMoves` in @komugi-ai/engine, the order of the
// search's root moves): by the lower confidence bound of its value among the moves searched enough, else by visits,
// which is how it picks the move it plays. The review on the `feat/review-estimator` branch values a position by the
// same move (`value` in its `analyst.ts`, the first of `topMoves`), so the two can share `komugiChoice` once it is
// merged; that branch drops the analyst's `roots`, which this report needs to find the move played.

import { legalMoves, type Color, type Move, type Position } from '@ligungi/engine';
import { whiteScore, type Chances, type RootValue } from './analyst.ts';
import { komugiActionOf, komugiCanStart } from './bridge.ts';

/** The search of each position: the review's measurements put it near 5 seconds on a laptop, within a point of a search six times longer. */
export const COMPARE_PLAYOUTS = 400;
/** The move played needs this many visits for its value to count; with fewer its loss is unknown, never zero. */
export const COMPARE_MIN_VISITS = 10;
/** How many of Komugi's best moves count as its top. */
export const TOP_MOVES = 3;
/** A move that gives up less than this (2 points of expected score) is close to Komugi's choice. */
export const CLOSE_LOSS = 0.02;

/**
 * When the player's numbers are said to be unusual, compared with the opponents in the same games. Conservative on
 * purpose, to be calibrated with real cases: each side needs `minMoves` measured moves, then the player's first-choice
 * rate must be `firstAbove` above the opponents'. The average loss is left out: it only counts the moves Komugi looked
 * at enough to value, about half of them at this budget, and those lean to the moves it liked, so it reads lower than
 * it is.
 */
export const UNUSUAL = { minMoves: 60, firstAbove: 0.2 } as const;

/**
 * Why a move of the play phase is not measured: a single legal move, played in time trouble (as the server timed it),
 * a position Komugi answered without a search (a mate it sees), or one it cannot judge.
 */
export type Skip = 'forced' | 'trouble' | 'quick' | 'unsupported';

/** A move to compare: its index in the game (the position it was played from), who made it, and why it is skipped. */
export interface PlannedMove {
  readonly ply: number;
  readonly side: Color;
  readonly skip: Skip | null;
  /** Komugi's action for the move, to find it among the search's root moves; `null` when skipped. */
  readonly action: number | null;
}

export interface Measured {
  readonly first: boolean;
  readonly top: boolean;
  /** From 0 to 1; `null` when the search did not look at the move played enough to value it. */
  readonly loss: number | null;
}

export type MoveCheck = { readonly ply: number; readonly side: Color } & ({ readonly skip: Skip } | Measured);

/** What a search said of the position a move was played from. */
export interface CompareSearch {
  readonly playouts: number;
  /** The root moves, in the engine's own ranking. */
  readonly roots: readonly RootValue[];
}

/** The moves of the play phase to compare, the draft left out; `trouble` holds the moves the server timed in time trouble. */
export const comparePlan = (positions: readonly Position[], moves: readonly Move[], trouble: ReadonlySet<number>): readonly PlannedMove[] =>
  moves.flatMap((move, ply): PlannedMove[] => {
    const position = positions[ply];
    if (!position || position.phase !== 'play') return [];
    const side = position.turn;
    const skipped = (skip: Skip): PlannedMove[] => [{ ply, side, skip, action: null }];
    if (legalMoves(position).length === 1) return skipped('forced');
    if (trouble.has(ply)) return skipped('trouble');
    const action = komugiCanStart(position) ? komugiActionOf(position, move) : null;
    return action === null ? skipped('unsupported') : [{ ply, side, skip: null, action }];
  });

/** The move Komugi would play: the first root move, with its value; `null` when the search valued none. */
export const komugiChoice = (roots: readonly RootValue[]): RootValue | null => {
  const chosen = roots[0];
  return chosen && chosen.visits > 0 ? chosen : null;
};

const own = (chances: Chances, side: Color): number => (side === 'white' ? whiteScore(chances) : 1 - whiteScore(chances));

/** The move `played` (Komugi's action) against the search of its position. */
export const judgeMove = (search: CompareSearch, played: number, side: Color): Measured | 'quick' => {
  const chosen = komugiChoice(search.roots);
  // Komugi answers at once, without a search, when it sees a mate: its root moves then say nothing.
  if (search.playouts < COMPARE_PLAYOUTS / 2 || !chosen) return 'quick';
  const first = chosen.action === played;
  const top = search.roots.slice(0, TOP_MOVES).some((root) => root.action === played);
  const mine = search.roots.find((root) => root.action === played);
  // Komugi's choice is the safest value, not always the highest mean: a move it searched less can score above it.
  const loss = first ? 0 : mine && mine.visits >= COMPARE_MIN_VISITS ? Math.max(0, own(chosen.chances, side) - own(mine.chances, side)) : null;
  return { first, top, loss };
};

/** Counts that add up from one game to the next. */
export interface CompareSummary {
  readonly measured: number;
  readonly skipped: number;
  readonly first: number;
  readonly top: number;
  /** Measured moves whose loss is known, the sum of their losses, and how many of them lost under `CLOSE_LOSS`. */
  readonly valued: number;
  readonly lossSum: number;
  readonly close: number;
}

export const EMPTY_SUMMARY: CompareSummary = { measured: 0, skipped: 0, first: 0, top: 0, valued: 0, lossSum: 0, close: 0 };

export const addSummaries = (a: CompareSummary, b: CompareSummary): CompareSummary => ({
  measured: a.measured + b.measured,
  skipped: a.skipped + b.skipped,
  first: a.first + b.first,
  top: a.top + b.top,
  valued: a.valued + b.valued,
  lossSum: a.lossSum + b.lossSum,
  close: a.close + b.close,
});

/** One side's moves of a game. */
export const summarize = (checks: readonly MoveCheck[], side: Color): CompareSummary =>
  checks
    .filter((check) => check.side === side)
    .reduce<CompareSummary>((sum, check) => {
      if ('skip' in check) return { ...sum, skipped: sum.skipped + 1 };
      const valued = check.loss !== null;
      return {
        ...sum,
        measured: sum.measured + 1,
        first: sum.first + Number(check.first),
        top: sum.top + Number(check.top),
        valued: sum.valued + Number(valued),
        lossSum: sum.lossSum + (check.loss ?? 0),
        close: sum.close + Number(valued && check.loss! < CLOSE_LOSS),
      };
    }, EMPTY_SUMMARY);

export interface CompareRates {
  readonly first: number | null;
  readonly top: number | null;
  /** The average loss, from 0 to 1. */
  readonly loss: number | null;
  readonly close: number | null;
}

export const compareRates = (summary: CompareSummary): CompareRates => {
  const { measured, valued } = summary;
  return {
    first: measured ? summary.first / measured : null,
    top: measured ? summary.top / measured : null,
    loss: valued ? summary.lossSum / valued : null,
    close: valued ? summary.close / valued : null,
  };
};

export type Unusual = 'first';

/** What stands out in the player's numbers next to their opponents' in the same games (see `UNUSUAL`). */
export const unusualOf = (player: CompareSummary, opponent: CompareSummary): readonly Unusual[] => {
  const mine = compareRates(player);
  const theirs = compareRates(opponent);
  const found: Unusual[] = [];
  const enough = (count: (summary: CompareSummary) => number) => count(player) >= UNUSUAL.minMoves && count(opponent) >= UNUSUAL.minMoves;
  if (enough((s) => s.measured) && mine.first !== null && theirs.first !== null && mine.first - theirs.first >= UNUSUAL.firstAbove) found.push('first');
  return found;
};

/** How a check is kept: `[ply, side, skip]` or `[ply, side, first, top, loss]`, side 0 for White, loss -1 when unknown. */
export type PackedCheck = readonly number[];
const SKIPS: readonly Skip[] = ['forced', 'trouble', 'quick', 'unsupported'];

export const packCheck = (check: MoveCheck): PackedCheck => {
  const head = [check.ply, check.side === 'white' ? 0 : 1];
  if ('skip' in check) return [...head, SKIPS.indexOf(check.skip)];
  return [...head, Number(check.first), Number(check.top), check.loss === null ? -1 : Math.round(check.loss * 10_000) / 10_000];
};

/** `null` for anything that is not a kept check, so a damaged store only loses that game. */
export const unpackCheck = (packed: unknown): MoveCheck | null => {
  if (!Array.isArray(packed) || !packed.every((n) => typeof n === 'number')) return null;
  const [ply, side, a, b, loss] = packed as number[];
  if (ply === undefined || (side !== 0 && side !== 1)) return null;
  const head = { ply, side: side === 0 ? ('white' as const) : ('black' as const) };
  if (packed.length === 3) {
    const skip = SKIPS[a!];
    return skip ? { ...head, skip } : null;
  }
  if (packed.length !== 5) return null;
  return { ...head, first: a === 1, top: b === 1, loss: loss! < 0 ? null : loss! };
};
