// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Komugi's review of a whole game: what it thinks of every position, and the moves of the play phase that cost the
// player who made them a clear part of their expected score. Pure: the search is done elsewhere.
//
// Every position gets one search of the same size, and its value is that of the move Komugi chooses there (not the
// mean over every move the search tried, which the moves it rejects drag down). These values draw the chart, and find
// the moves that look costly: the value of the position before the move minus that of the one after it, both from the
// mover's side.
//
// That difference flatters nobody evenly: each search picks the move that looks best to it, so it is a little too
// hopeful for its own side to move, and before minus after adds both hopes up. A move that looks costly is therefore
// judged again, by two positions of the same kind: the one after Komugi's move and the one after the move played, each
// with a search of its own. A move Komugi would have played costs nothing.
//
// Komugi plays at once, without searching, when it has a single move or a mate it can see. Its value there is only its
// network's first guess, so the review settles such a position itself: a forced move is worth the position after it,
// and a mate the site proves is won for the side to move. A guess that could not be settled marks nothing.

import { Game, moveToString, type Color, type Move, type Outcome, type Position } from '@ligungi/engine';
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

/**
 * A position Komugi did not search, settled by the review: a single legal move, a mate for the side to move, or, after
 * a move of Komugi's, a game that is over.
 */
export type Settled = 'forced' | 'mate' | 'over';

/** What Komugi thinks of one position: White's chances (the value of the move it chooses) and how many simulations say so. */
export interface Judged {
  readonly chances: Chances;
  readonly playouts: number;
  /** Set when the review settled the position instead (see the top of this file); a forced one's chances are not used. */
  readonly settled?: Settled;
}

/** A position of the game, judged. */
export interface ReviewPoint extends Judged {
  /** The move Komugi chooses there, in machine notation. */
  readonly best?: string;
  /** The position that move leads to, judged only when the move played instead looked costly. */
  readonly alternative?: Judged;
}

/** How many simulations the review gives a position. */
export const reviewPlayouts = (position: Position): number => (position.phase === 'play' ? REVIEW_PLAYOUTS : DRAFT_PLAYOUTS);

/** Whether a position got a search of `playouts`, or needs none: the engine stops a simulation or so short of its ceiling. */
export const searched = (point: Judged | null | undefined, playouts: number): boolean =>
  point?.settled !== undefined || (point?.playouts ?? 0) >= playouts * 0.95;

/** Whether Komugi answered without searching, which leaves the position for the review to settle. */
export const endedEarly = (point: Judged, playouts: number): boolean => point.playouts < playouts / 2;

/** The chances of a position won for `side`. */
export const wonFor = (side: Color): Chances => (side === 'white' ? { white: 1, draw: 0, black: 0 } : { white: 0, draw: 0, black: 1 });

/** The chances of a game that is over. */
export const resultOf = ({ winner }: Outcome): Chances => (winner === null ? { white: 0, draw: 1, black: 0 } : wonFor(winner));

/** One point per position, from the start to the end of the game; `null` where Komugi was not asked. */
export type ReviewPoints = readonly (ReviewPoint | null)[];

/** White's expected score as the review counts it: Komugi's, softened by `TEMPERATURE`. A sure result stays sure. */
export const calibratedScore = (score: number, temperature = TEMPERATURE): number => {
  if (temperature === 1 || score <= 0 || score >= 1) return score;
  return 1 / (1 + ((1 - score) / score) ** (1 / temperature));
};

/** White's expected score in each position, as Komugi says it: the result in the last one when the game is over. */
const komugiScores = (points: ReviewPoints, outcome: Outcome | null): readonly (number | null)[] => {
  const scores = points.map((point, index) => {
    if (outcome && index === points.length - 1) return whiteScore(resultOf(outcome));
    return point ? whiteScore(point.chances) : null;
  });
  // A forced move changes nothing: the position is worth the one after it.
  for (let index = points.length - 2; index >= 0; index--) if (points[index]?.settled === 'forced') scores[index] = scores[index + 1] ?? null;
  return scores;
};

/** White's expected score in each position, as the review counts it. */
export const reviewScores = (points: ReviewPoints, outcome: Outcome | null): readonly (number | null)[] =>
  komugiScores(points, outcome).map((score) => (score === null ? null : calibratedScore(score)));

/** The positions Komugi judges: those it can play from, except the last one of a game that is over. */
export const reviewable = (positions: readonly Position[], over: boolean): readonly boolean[] =>
  positions.map((position, index) => !(over && index === positions.length - 1) && komugiCanStart(position));

/** Whether a loss reaches a mark, a loss of exactly that much included: 0.95 - 0.9 comes out a little under 0.05. */
const reaches = (loss: number, mark: Mark): boolean => loss >= MARK_FROM[mark] - 1e-9;

export const markOf = (loss: number): Mark | null =>
  reaches(loss, 'blunder') ? 'blunder' : reaches(loss, 'mistake') ? 'mistake' : reaches(loss, 'inaccuracy') ? 'inaccuracy' : null;

/**
 * The mark of a move that left `after` instead of `before`, both White's expected score as Komugi says it. Near a
 * decided game the temperature makes a small drop look larger, so the drop must also reach the smallest mark without it.
 */
const markFor = (side: Color, before: number, after: number): Mark | null => {
  const sign = side === 'white' ? 1 : -1;
  if (!reaches(sign * (before - after), 'inaccuracy')) return null;
  return markOf(sign * (calibratedScore(before) - calibratedScore(after)));
};

/** The game a review is of. `points` has one point per position. */
export interface ReviewedGame {
  readonly positions: readonly Position[];
  readonly moves: readonly Move[];
  readonly points: ReviewPoints;
  readonly outcome: Outcome | null;
}

/** Whether a position's score rests on a search or on something sure, and not on a first guess. */
const sure = ({ positions, points, outcome }: ReviewedGame, index: number): boolean => {
  let at = index;
  while (points[at]?.settled === 'forced' && at < points.length - 1) at++;
  if (outcome && at === points.length - 1) return true;
  return points[at]?.settled !== 'forced' && searched(points[at], reviewPlayouts(positions[at]!));
};

/** The moves that look costly from the positions before and after them, by index, with the mark they would get. */
const costly = (game: ReviewedGame, scores: readonly (number | null)[]): readonly (readonly [number, Mark])[] =>
  game.positions.slice(0, -1).flatMap((position, index) => {
    // The draft is not judged: Komugi's opinion of it is too unsure there. A forced move costs nothing.
    if (position.phase !== 'play' || game.points[index]?.settled === 'forced') return [];
    const before = scores[index];
    const after = scores[index + 1];
    if (before === null || before === undefined || after === null || after === undefined) return [];
    if (!sure(game, index) || !sure(game, index + 1)) return [];
    const mark = markFor(position.turn, before, after);
    return mark ? [[index, mark] as const] : [];
  });

/** Whether the move played from position `index` is the one Komugi chooses there. */
const playedBest = ({ points, moves }: ReviewedGame, index: number): boolean => points[index]?.best === moveToString(moves[index]!);

/** The positions whose move looks costly and is still to be compared with Komugi's, by index. */
export const toCompare = (game: ReviewedGame): readonly number[] =>
  costly(game, komugiScores(game.points, game.outcome)).flatMap(([index]) => {
    const point = game.points[index]!;
    return point.settled || point.best === undefined || playedBest(game, index) || searched(point.alternative, REVIEW_PLAYOUTS) ? [] : [index];
  });

/**
 * The part of the moves expected to look costly before the game itself says: in people's games, about 40 of 100 ended up
 * marked (measured in December 2026), and a few more look costly at first.
 */
const COSTLY_SHARE = 0.5;
/** How many moves of the game itself weigh as much as that expectation. */
const SHARE_WEIGHT = 4;

/**
 * How many simulations a review still needs: the positions left to look at (`left`), the moves waiting to be compared
 * (`waiting`), and the comparisons to expect among the moves not known yet, at the pace the game has had them so far.
 */
export const playoutsLeft = ({ positions, points }: ReviewedGame, left: readonly number[], waiting: readonly number[]): number => {
  const unseen = new Set(left);
  const compared = new Set(waiting);
  let known = 0;
  let costlyKnown = 0;
  let unknown = 0;
  for (const [index, position] of positions.slice(0, -1).entries()) {
    if (position.phase !== 'play') continue;
    if (unseen.has(index) || unseen.has(index + 1)) unknown++;
    else {
      known++;
      if (points[index]?.alternative || compared.has(index)) costlyKnown++;
    }
  }
  const share = (costlyKnown + COSTLY_SHARE * SHARE_WEIGHT) / (known + SHARE_WEIGHT);
  const looks = left.reduce((sum, index) => sum + reviewPlayouts(positions[index]!), 0);
  return looks + (waiting.length + unknown * share) * REVIEW_PLAYOUTS;
};

/** The game after Komugi's move from position `index`, and after the replies that leave no choice: the position to judge. */
export const afterBest = (start: Position, moves: readonly Move[], index: number, best: string): Game => {
  const game = new Game(start);
  for (const move of moves.slice(0, index)) game.play(move);
  game.play(best);
  for (let legal = game.legalMoves(); legal.length === 1; legal = game.legalMoves()) game.play(legal[0]!);
  return game;
};

/** The mark of each move (by its index in the game). A costly move not compared with Komugi's yet has none. */
export const reviewMarks = (game: ReviewedGame): ReadonlyMap<number, Mark> => {
  const scores = komugiScores(game.points, game.outcome);
  return new Map(
    costly(game, scores).flatMap(([index, mark]) => {
      const { settled, alternative } = game.points[index]!;
      // A mate let go: the position before the move is won, not judged by a search.
      if (settled) return [[index, mark] as const];
      if (playedBest(game, index) || !alternative || !searched(alternative, REVIEW_PLAYOUTS)) return [];
      const compared = markFor(game.positions[index]!.turn, whiteScore(alternative.chances), scores[index + 1]!);
      return compared ? [[index, compared] as const] : [];
    }),
  );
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
