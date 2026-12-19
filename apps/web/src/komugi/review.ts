// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Komugi's review of a whole game: what it thinks of every position, and the moves of the play phase that cost the
// player who made them a clear part of their expected score. Pure: the search is done elsewhere.
//
// A move is judged inside one search, the one of the position it was played from: the value of that position against
// the value the search gave the move played. Two searches of the positions before and after it disagree too often in
// exchanges: right after a capture, before the recapture, the position looks won for the side that captured.

import type { Color, Outcome, Position } from '@ligungi/engine';
import { whiteScore, type Chances } from './analyst.ts';
import { komugiCanStart } from './bridge.ts';

/** The first pass: enough for the chart, not to blame a move on its own. */
export const QUICK_PLAYOUTS = 100;
/** The second pass, around the moves the first one finds suspect. */
export const CLOSE_PLAYOUTS = 800;
/** A drop this large after the first pass sends the move to the second. */
export const SUSPECT = 0.04;
/** The search must have looked at the move played this many times for its value to stand; else the position after it is searched. */
export const MIN_VISITS = 10;
/** How many times the second pass goes over the moves that became suspect on the way, at most. */
const CLOSE_ROUNDS = 3;

export const MARKS = ['inaccuracy', 'mistake', 'blunder'] as const;
export type Mark = (typeof MARKS)[number];

/** The smallest drop in expected score of each mark, from 0 to 1. To be calibrated with strong players. */
export const MARK_FROM: Readonly<Record<Mark, number>> = { inaccuracy: 0.05, mistake: 0.1, blunder: 0.15 };

/** How a mark is written after the move, as in chess. */
export const MARK_SYMBOL: Readonly<Record<Mark, string>> = { inaccuracy: '?!', mistake: '?', blunder: '??' };

/** What Komugi thinks of one position: White's chances, how many simulations say so, and the move played from it. */
export interface ReviewPoint {
  readonly chances: Chances;
  readonly playouts: number;
  /** The move played from here, as the same search saw it; `null` when it did not look at it (or there is none). */
  readonly played?: { readonly chances: Chances; readonly visits: number } | null;
}

/** Whether a position got a search of `playouts`: the engine stops a simulation or so short of its ceiling. */
export const searched = (point: ReviewPoint | null | undefined, playouts: number): boolean => (point?.playouts ?? 0) >= playouts * 0.95;

/** One point per position, from the start to the end of the game; `null` where Komugi was not asked. */
export type ReviewPoints = readonly (ReviewPoint | null)[];

/** White's expected score in each position: the result in the last one when the game is over. */
export const reviewScores = (points: ReviewPoints, outcome: Outcome | null): readonly (number | null)[] =>
  points.map((point, index) => {
    if (outcome && index === points.length - 1) return outcome.winner === null ? 0.5 : outcome.winner === 'white' ? 1 : 0;
    return point ? whiteScore(point.chances) : null;
  });

/** The positions Komugi judges: those it can play from, except the last one of a game that is over. */
export const reviewable = (positions: readonly Position[], over: boolean): readonly boolean[] =>
  positions.map((position, index) => !(over && index === positions.length - 1) && komugiCanStart(position));

interface Loss {
  readonly loss: number;
  /** The positions whose searches the loss rests on. */
  readonly uses: readonly number[];
}

/** How much the move from position `index` cost the player who made it, from 0 to 1; `null` when it is not judged. */
const lossAt = (positions: readonly Position[], points: ReviewPoints, scores: readonly (number | null)[], index: number): Loss | null => {
  const position = positions[index]!;
  const point = points[index];
  // The draft is not judged: Komugi's opinion of it is too unsure there.
  if (position.phase !== 'play' || !point) return null;
  const own = (score: number) => (position.turn === 'white' ? score : 1 - score);
  const before = whiteScore(point.chances);
  if (point.played && point.played.visits >= MIN_VISITS) return { loss: own(before) - own(whiteScore(point.played.chances)), uses: [index] };
  // A move the search barely looked at: what the search of the position after it says.
  const after = scores[index + 1];
  if (after === null || after === undefined) return null;
  return { loss: own(before) - own(after), uses: points[index + 1] ? [index, index + 1] : [index] };
};

/** The positions the second pass looks at again, those of every move whose drop looks large enough to matter. */
export const suspects = (positions: readonly Position[], points: ReviewPoints, outcome: Outcome | null): readonly number[] => {
  const scores = reviewScores(points, outcome);
  const wanted = new Set<number>();
  for (let index = 0; index < positions.length - 1; index++) {
    const found = lossAt(positions, points, scores, index);
    if (found && found.loss >= SUSPECT) for (const at of found.uses) wanted.add(at);
  }
  return [...wanted].sort((a, b) => a - b);
};

/**
 * The second pass, until no suspect move rests on a position it has not searched closely: a closer look can make another
 * move suspect. `search` says whether the position got its closer look (a forced move, say, ends its search at once).
 */
export const closeRounds = async (
  positions: readonly Position[],
  points: ReviewPoints,
  outcome: Outcome | null,
  search: (indices: readonly number[]) => Promise<boolean>,
): Promise<boolean> => {
  const tried = new Set<number>();
  for (let round = 0; round < CLOSE_ROUNDS; round++) {
    const todo = suspects(positions, points, outcome).filter((index) => !tried.has(index) && !searched(points[index], CLOSE_PLAYOUTS));
    if (todo.length === 0) return true;
    for (const index of todo) tried.add(index);
    if (!(await search(todo))) return false;
  }
  return true;
};

export const markOf = (loss: number): Mark | null =>
  loss >= MARK_FROM.blunder ? 'blunder' : loss >= MARK_FROM.mistake ? 'mistake' : loss >= MARK_FROM.inaccuracy ? 'inaccuracy' : null;

/** The mark of each move (by its index in the game), once the second pass is over. */
export const reviewMarks = (positions: readonly Position[], points: ReviewPoints, outcome: Outcome | null): ReadonlyMap<number, Mark> => {
  const scores = reviewScores(points, outcome);
  const marks = new Map<number, Mark>();
  for (let index = 0; index < positions.length - 1; index++) {
    const found = lossAt(positions, points, scores, index);
    // Only on what the second pass looked at closely: a search of 100 simulations blames too easily.
    if (!found || found.uses.some((at) => !searched(points[at], CLOSE_PLAYOUTS))) continue;
    const mark = markOf(found.loss);
    if (mark) marks.set(index, mark);
  }
  return marks;
};

export type MarkCounts = Readonly<Record<Mark, number>>;

/** How many moves of each mark each side made. */
export const markCounts = (positions: readonly Position[], marks: ReadonlyMap<number, Mark>): Readonly<Record<Color, MarkCounts>> => {
  const counts = { white: { inaccuracy: 0, mistake: 0, blunder: 0 }, black: { inaccuracy: 0, mistake: 0, blunder: 0 } };
  for (const [index, mark] of marks) counts[positions[index]!.turn][mark]++;
  return counts;
};

/** The next move after `from` with this mark by this side, back to the first when there is none after it. */
export const nextMarked = (positions: readonly Position[], marks: ReadonlyMap<number, Mark>, side: Color, mark: Mark, from: number): number | null => {
  const found = [...marks].filter(([index, kind]) => kind === mark && positions[index]!.turn === side).map(([index]) => index);
  return found.find((index) => index > from) ?? found[0] ?? null;
};
