// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOARD_SIZE, Game, ROLES, isMarshalAttacked, relativeRank, repetitionKey, type Color, type Position, type Role } from '@ligungi/engine';
import { DEFAULT_WEIGHTS, evaluateForSideToMove, type EvalWeights } from './eval.ts';
import { chooseMove, type DraftStyle } from './levels.ts';
import { Searcher, type Random, type SearchLimits } from './search.ts';

/**
 * Texel tuning of the evaluation (`scripts/tune.ts`). The evaluation is rewritten here as a sum over features of a
 * position, so the loss of a set of weights over many positions takes a few multiplications per position instead of a
 * walk over the board, and its gradient comes out exactly.
 */

/** The Marshal keeps its value of 0: losing it ends the game, so it has no material value to fit. */
export const TUNED_ROLES: readonly Role[] = ROLES.filter((role) => role !== 'marshal');
const ROLE_COUNT = TUNED_ROLES.length;
const ROLE_INDEX = new Map(TUNED_ROLES.map((role, index) => [role, index]));
/** Per role: pieces on the board, levels under the role's top pieces, pieces in hand. Then advance, frontier, stepping. */
const ON_BOARD = 0;
const LEVELS = ROLE_COUNT;
const IN_HAND = 2 * ROLE_COUNT;
const ADVANCE = 3 * ROLE_COUNT;
const FRONTIER = ADVANCE + 1;
const STEPPING = ADVANCE + 2;
export const FEATURE_COUNT = ADVANCE + 3;
/** Parameters: the role values, then height, hand, advance, frontier and stepping. */
export const PARAMETER_COUNT = ROLE_COUNT + 5;

/** The features of a position from the side to move's point of view, each one the side's count minus the opponent's. */
export const features = (position: Position): Float64Array => {
  const color = position.turn;
  const result = new Float64Array(FEATURE_COUNT);
  const frontier: Record<Color, number> = { white: -1, black: -1 };
  for (let square = 0; square < position.board.length; square++) {
    const tower = position.board[square]!;
    for (let level = 0; level < tower.length; level++) {
      const piece = tower[level]!;
      const sign = piece.color === color ? 1 : -1;
      const index = ROLE_INDEX.get(piece.role);
      if (index !== undefined) result[ON_BOARD + index]! += sign;
      if (level !== tower.length - 1) continue;
      if (index !== undefined) result[LEVELS + index]! += sign * level;
      const rank = relativeRank(square, piece.color);
      if (piece.role !== 'marshal') result[ADVANCE]! += sign * rank;
      frontier[piece.color] = Math.max(frontier[piece.color], rank);
      const front = square + (piece.color === 'white' ? BOARD_SIZE : -BOARD_SIZE);
      const guard = front >= 0 && front < position.board.length ? position.board[front]! : undefined;
      if (guard && guard.length > 0 && guard.length < tower.length && guard[guard.length - 1]!.color === piece.color) {
        result[STEPPING]! += sign;
      }
    }
  }
  result[FRONTIER] = frontier[color] - frontier[color === 'white' ? 'black' : 'white'];
  for (const side of ['white', 'black'] as const) {
    const sign = side === color ? 1 : -1;
    for (const role of TUNED_ROLES) result[IN_HAND + ROLE_INDEX.get(role)!]! += sign * position.hands[side][role];
  }
  return result;
};

export const toVector = (weights: EvalWeights): Float64Array =>
  Float64Array.from([...TUNED_ROLES.map((role) => weights.value[role]), weights.height, weights.hand, weights.advance, weights.frontier, weights.stepping]);

export const fromVector = (vector: ArrayLike<number>): EvalWeights => {
  const value = { ...DEFAULT_WEIGHTS.value };
  TUNED_ROLES.forEach((role, index) => (value[role] = vector[index]!));
  return {
    value,
    height: vector[ROLE_COUNT]!,
    hand: vector[ROLE_COUNT + 1]!,
    advance: vector[ROLE_COUNT + 2]!,
    frontier: vector[ROLE_COUNT + 3]!,
    stepping: vector[ROLE_COUNT + 4]!,
  };
};

/** The evaluation from features, equal to `evaluateForSideToMove` with the same weights. */
export const linearEval = (f: ArrayLike<number>, w: ArrayLike<number>): number => {
  const height = w[ROLE_COUNT]!;
  const hand = w[ROLE_COUNT + 1]!;
  let score = 0;
  for (let role = 0; role < ROLE_COUNT; role++) {
    score += w[role]! * (f[ON_BOARD + role]! + height * f[LEVELS + role]! + hand * f[IN_HAND + role]!);
  }
  return score + w[ROLE_COUNT + 2]! * f[ADVANCE]! + w[ROLE_COUNT + 3]! * f[FRONTIER]! + w[ROLE_COUNT + 4]! * f[STEPPING]!;
};

export interface Sample {
  readonly features: Float64Array;
  /** The game's result for the side to move: 1 won, 0.5 drawn, 0 lost. */
  readonly result: number;
}

/** Expected score of the side to move for an evaluation, with `k` scaling evaluation units to odds. */
const expected = (score: number, k: number): number => 1 / (1 + 10 ** ((-k * score) / 400));

/** Mean squared error between the results and the expected scores. */
export const loss = (samples: readonly Sample[], w: ArrayLike<number>, k: number): number => {
  let total = 0;
  for (const sample of samples) total += (sample.result - expected(linearEval(sample.features, w), k)) ** 2;
  return total / Math.max(1, samples.length);
};

/** The `k` that fits the results best with the given weights, by golden-section search. */
export const fitScale = (samples: readonly Sample[], w: ArrayLike<number>, low = 0.01, high = 10): number => {
  const ratio = (Math.sqrt(5) - 1) / 2;
  let a = low;
  let b = high;
  for (let step = 0; step < 60; step++) {
    const c = b - ratio * (b - a);
    const d = a + ratio * (b - a);
    if (loss(samples, w, c) < loss(samples, w, d)) b = d;
    else a = c;
  }
  return (a + b) / 2;
};

const gradient = (samples: readonly Sample[], w: Float64Array, k: number): Float64Array => {
  const grad = new Float64Array(PARAMETER_COUNT);
  const slope = (Math.LN10 * k) / 400;
  const height = w[ROLE_COUNT]!;
  const hand = w[ROLE_COUNT + 1]!;
  for (const { features: f, result } of samples) {
    const p = expected(linearEval(f, w), k);
    const d = (-2 * (result - p) * p * (1 - p) * slope) / samples.length;
    for (let role = 0; role < ROLE_COUNT; role++) {
      const value = w[role]!;
      grad[role]! += d * (f[ON_BOARD + role]! + height * f[LEVELS + role]! + hand * f[IN_HAND + role]!);
      grad[ROLE_COUNT]! += d * value * f[LEVELS + role]!;
      grad[ROLE_COUNT + 1]! += d * value * f[IN_HAND + role]!;
    }
    grad[ROLE_COUNT + 2]! += d * f[ADVANCE]!;
    grad[ROLE_COUNT + 3]! += d * f[FRONTIER]!;
    grad[ROLE_COUNT + 4]! += d * f[STEPPING]!;
  }
  return grad;
};

/** The size of a step for each parameter, so a learning rate means the same share of a value for all of them. */
const SCALE = Float64Array.from([...TUNED_ROLES.map((role) => DEFAULT_WEIGHTS.value[role]), 0.15, 0.9, 4, 10, 10]);

export interface TuneOptions {
  readonly epochs: number;
  readonly rate: number;
  /** Epochs without a better validation loss before stopping. */
  readonly patience: number;
  readonly onEpoch?: (epoch: number, train: number, valid: number) => void;
}

export interface TuneResult {
  readonly weights: EvalWeights;
  readonly k: number;
  readonly epochs: number;
  readonly start: { readonly train: number; readonly valid: number };
  readonly end: { readonly train: number; readonly valid: number };
}

/**
 * Fits the weights to the training samples by gradient descent (Adam), with `k` fitted once to the starting weights
 * and then held, and keeps the weights with the lowest loss on the validation samples, stopping when it stops falling.
 */
export const tune = (train: readonly Sample[], valid: readonly Sample[], start: EvalWeights, options: TuneOptions): TuneResult => {
  const w = toVector(start);
  const k = fitScale(train, w);
  const first = { train: loss(train, w, k), valid: loss(valid, w, k) };
  let best = { w: Float64Array.from(w), valid: first.valid, epoch: 0 };
  const m = new Float64Array(PARAMETER_COUNT);
  const v = new Float64Array(PARAMETER_COUNT);
  const [beta1, beta2] = [0.9, 0.999];
  for (let epoch = 1; epoch <= options.epochs; epoch++) {
    const grad = gradient(train, w, k);
    for (let i = 0; i < PARAMETER_COUNT; i++) {
      // Adam on the parameter divided by its scale, so the rate is relative to each value.
      const g = grad[i]! * SCALE[i]!;
      m[i] = beta1 * m[i]! + (1 - beta1) * g;
      v[i] = beta2 * v[i]! + (1 - beta2) * g * g;
      const step = (options.rate * (m[i]! / (1 - beta1 ** epoch))) / (Math.sqrt(v[i]! / (1 - beta2 ** epoch)) + 1e-12);
      w[i] = w[i]! - step * SCALE[i]!;
      // Values and shares stay positive; frontier and stepping may come out either way.
      if (i < ROLE_COUNT + 2) w[i] = Math.max(0, w[i]!);
    }
    const validLoss = loss(valid, w, k);
    options.onEpoch?.(epoch, loss(train, w, k), validLoss);
    if (validLoss < best.valid) best = { w: Float64Array.from(w), valid: validLoss, epoch };
    else if (epoch - best.epoch >= options.patience) break;
  }
  return {
    weights: fromVector(best.w),
    k,
    epochs: best.epoch,
    start: first,
    end: { train: loss(train, best.w, k), valid: best.valid },
  };
};

/** Rounds the weights the way they are written in `eval.ts`: whole values and advance, shares to three decimals. */
export const roundWeights = (weights: EvalWeights): EvalWeights => {
  const value = { ...weights.value };
  for (const role of TUNED_ROLES) value[role] = Math.round(value[role]);
  const share = (x: number) => Math.round(x * 1000) / 1000;
  return {
    value,
    height: share(weights.height),
    hand: share(weights.hand),
    advance: Math.round(weights.advance),
    frontier: Math.round(weights.frontier),
    stepping: Math.round(weights.stepping),
  };
};

export interface Player {
  readonly weights: EvalWeights;
  readonly limits: SearchLimits;
  /** How the player drafts, when the game starts in the draft. */
  readonly draft?: DraftStyle;
}

export interface PlayedGame {
  readonly winner: Color | null;
  /** The positions of the play phase, in order, with whose turn it was. */
  readonly positions: readonly Position[];
  /** True when the game reached the ply limit and was scored as a draw. */
  readonly capped: boolean;
}

/** Plays the draft with the computer's draft moves, which do not depend on the weights, and returns the first play position. */
export const playDraft = (start: Position, random: Random): Position => {
  const game = new Game(start);
  while (game.position.phase === 'draft' && !game.outcome) game.play(chooseMove(game.position, 4, { random }));
  return game.position;
};

/**
 * One game between two players, with repetition and the ply limit as draws. A start in the draft is drafted by each
 * player's style; the ply limit counts only the play.
 */
export const playGame = (start: Position, players: Readonly<Record<Color, Player>>, random: Random, maxPlies: number): PlayedGame => {
  const game = new Game(start);
  while (game.position.phase === 'draft' && !game.outcome) {
    const player = players[game.position.turn];
    game.play(chooseMove(game.position, 4, player.draft ? { random, draft: player.draft } : { random }));
  }
  const positions: Position[] = [];
  const history: string[] = [];
  for (let ply = 0; ply < maxPlies && !game.outcome; ply++) {
    const position = game.position;
    positions.push(position);
    const player = players[position.turn];
    const move = new Searcher(player.limits, random, player.weights).choose(position, history).move;
    history.push(repetitionKey(position));
    game.play(move);
  }
  return { winner: game.outcome?.winner ?? null, positions, capped: !game.outcome };
};

/** Whether a position is quiet enough for its static evaluation to stand for it: no threat to either Marshal and no tactic pending. */
export const isQuiet = (position: Position, searcher: Searcher, weights: EvalWeights, margin: number): boolean =>
  !isMarshalAttacked(position, 'white') &&
  !isMarshalAttacked(position, 'black') &&
  Math.abs(searcher.quiescence(position) - evaluateForSideToMove(position, weights)) <= margin;

export interface MatchStats {
  readonly pairs: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  /** The candidate's share of the points, with its 95% confidence interval. */
  readonly score: number;
  readonly low: number;
  readonly high: number;
  readonly elo: number;
  readonly eloLow: number;
  readonly eloHigh: number;
}

const toElo = (score: number): number => {
  const clamped = Math.min(0.999, Math.max(0.001, score));
  return -400 * Math.log10(1 / clamped - 1);
};

/**
 * The statistics of a match played in pairs (both colors from the same start), from the candidate's points in each pair
 * (0 to 2). The interval comes from the spread of the pair scores, which accounts for a start favoring one color.
 */
export const matchStats = (results: ReadonlyArray<{ readonly first: number; readonly second: number }>): MatchStats => {
  const games = results.flatMap((pair) => [pair.first, pair.second]);
  const pairs = results.map((pair) => (pair.first + pair.second) / 2);
  const n = pairs.length;
  const score = n ? pairs.reduce((sum, x) => sum + x, 0) / n : 0.5;
  const variance = n > 1 ? pairs.reduce((sum, x) => sum + (x - score) ** 2, 0) / (n - 1) : 0.25;
  const margin = 1.96 * Math.sqrt(variance / Math.max(1, n));
  return {
    pairs: n,
    wins: games.filter((x) => x === 1).length,
    draws: games.filter((x) => x === 0.5).length,
    losses: games.filter((x) => x === 0).length,
    score,
    low: score - margin,
    high: score + margin,
    elo: toElo(score),
    eloLow: toElo(score - margin),
    eloHigh: toElo(score + margin),
  };
};
