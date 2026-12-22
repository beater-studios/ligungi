// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Komugi's review of a whole game: what it thinks of every position, and the moves of the play phase that cost the
// player who made them a clear part of their expected score. Pure: the search is done elsewhere.
//
// Every position gets one search of the same size, and its value is that of the move Komugi chooses there (not the
// mean over every move the search tried, which the moves it rejects drag down). A move costs its player the value of
// the position before it minus the value of the position after it, both from the mover's side: neighbouring moves
// rest on the same searches, so they always agree.
//
// Komugi plays at once, without searching, when it has a single move or a mate it can see. Its value there is only its
// network's first guess, so the review settles such a position itself: a forced move is worth the position after it,
// and a mate the site proves is won for the side to move.

import type { Color, Outcome, Position } from '@ligungi/engine';
import { whiteScore, type Chances } from './analyst.ts';
import { komugiCanStart } from './bridge.ts';

/** The search of each position of the play phase, where moves are judged. */
export const REVIEW_PLAYOUTS = 400;
/** The draft is never judged: its searches only draw the chart. */
export const DRAFT_PLAYOUTS = 100;

/**
 * Komugi's network learned from its own games, whose results follow its values more closely than people's do: its
 * expected score is softened by this temperature (a logistic of the score's logit divided by it). Fitted in December
 * 2026 on 490 positions of 103 rated games of the site against their results: 2.2, or 1.7 without the games lost on
 * time; 1 would leave the score as it is.
 */
export const TEMPERATURE = 2;

export const MARKS = ['inaccuracy', 'mistake', 'blunder'] as const;
export type Mark = (typeof MARKS)[number];

/** The smallest drop in expected score of each mark, from 0 to 1. To be calibrated with strong players. */
export const MARK_FROM: Readonly<Record<Mark, number>> = { inaccuracy: 0.05, mistake: 0.1, blunder: 0.15 };

/** How a mark is written after the move, as in chess. */
export const MARK_SYMBOL: Readonly<Record<Mark, string>> = { inaccuracy: '?!', mistake: '?', blunder: '??' };

/** A position Komugi did not search, settled by the review: a single legal move, or a mate for the side to move. */
export type Settled = 'forced' | 'mate';

/** What Komugi thinks of one position: White's chances (the value of the move it chooses) and how many simulations say so. */
export interface ReviewPoint {
  readonly chances: Chances;
  readonly playouts: number;
  /** Set when the review settled the position instead (see the top of this file); a forced one's chances are not used. */
  readonly settled?: Settled;
}

/** How many simulations the review gives a position. */
export const reviewPlayouts = (position: Position): number => (position.phase === 'play' ? REVIEW_PLAYOUTS : DRAFT_PLAYOUTS);

/** Whether a position got a search of `playouts`, or needs none: the engine stops a simulation or so short of its ceiling. */
export const searched = (point: ReviewPoint | null | undefined, playouts: number): boolean =>
  point?.settled !== undefined || (point?.playouts ?? 0) >= playouts * 0.95;

/** Whether Komugi answered without searching, which leaves the position for the review to settle. */
export const endedEarly = (point: ReviewPoint, playouts: number): boolean => point.playouts < playouts / 2;

/** The chances of a position won for `side`. */
export const wonFor = (side: Color): Chances => (side === 'white' ? { white: 1, draw: 0, black: 0 } : { white: 0, draw: 0, black: 1 });

/** One point per position, from the start to the end of the game; `null` where Komugi was not asked. */
export type ReviewPoints = readonly (ReviewPoint | null)[];

/** White's expected score as the review counts it: Komugi's, softened by `TEMPERATURE`. A sure result stays sure. */
export const calibratedScore = (score: number, temperature = TEMPERATURE): number => {
  if (temperature === 1 || score <= 0 || score >= 1) return score;
  return 1 / (1 + ((1 - score) / score) ** (1 / temperature));
};

/** White's expected score in each position: the result in the last one when the game is over. */
export const reviewScores = (points: ReviewPoints, outcome: Outcome | null): readonly (number | null)[] => {
  const scores = points.map((point, index) => {
    if (outcome && index === points.length - 1) return outcome.winner === null ? 0.5 : outcome.winner === 'white' ? 1 : 0;
    return point ? calibratedScore(whiteScore(point.chances)) : null;
  });
  // A forced move changes nothing: the position is worth the one after it.
  for (let index = points.length - 2; index >= 0; index--) if (points[index]?.settled === 'forced') scores[index] = scores[index + 1] ?? null;
  return scores;
};

/** The positions Komugi judges: those it can play from, except the last one of a game that is over. */
export const reviewable = (positions: readonly Position[], over: boolean): readonly boolean[] =>
  positions.map((position, index) => !(over && index === positions.length - 1) && komugiCanStart(position));

/** How much the move from position `index` cost the player who made it, from 0 to 1; `null` when it is not judged. */
const moveLoss = (positions: readonly Position[], points: ReviewPoints, scores: readonly (number | null)[], index: number): number | null => {
  const position = positions[index]!;
  // The draft is not judged: Komugi's opinion of it is too unsure there. A forced move costs nothing.
  if (position.phase !== 'play' || !points[index] || points[index].settled === 'forced') return null;
  const before = scores[index];
  const after = scores[index + 1];
  if (before === null || before === undefined || after === null || after === undefined) return null;
  return position.turn === 'white' ? before - after : after - before;
};

export const markOf = (loss: number): Mark | null =>
  loss >= MARK_FROM.blunder ? 'blunder' : loss >= MARK_FROM.mistake ? 'mistake' : loss >= MARK_FROM.inaccuracy ? 'inaccuracy' : null;

/** The mark of each move (by its index in the game). */
export const reviewMarks = (positions: readonly Position[], points: ReviewPoints, outcome: Outcome | null): ReadonlyMap<number, Mark> => {
  const scores = reviewScores(points, outcome);
  const marks = new Map<number, Mark>();
  for (let index = 0; index < positions.length - 1; index++) {
    const loss = moveLoss(positions, points, scores, index);
    const mark = loss === null ? null : markOf(loss);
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
