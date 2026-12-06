// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOARD_SIZE, isMarshalAttacked, opposite, relativeRank, type Color, type Position, type Role } from '@ligungi/engine';

/**
 * The numbers of the hand-made evaluation, so that `scripts/tune.ts` can fit them to self-play games. Every term is
 * from one side's point of view, the opponent's counting against it.
 */
export interface EvalWeights {
  /** Piece values in centipawn-like units; the Marshal stays at 0, since losing it ends the game. */
  readonly value: Readonly<Record<Role, number>>;
  /** Share of its value a top piece gains per level below it (more reach, harder to capture). */
  readonly height: number;
  /** Per rank a top piece (not the Marshal) has advanced. */
  readonly advance: number;
  /** Share of its value a piece in hand keeps. */
  readonly hand: number;
  /** Per rank of the drop frontier (`dropFrontier`): how far forward pieces can be dropped. */
  readonly frontier: number;
  /** Per own tower standing right in front of a taller own tower (defense by tier). */
  readonly stepping: number;
}

/** Piece values set by hand, used by the move ordering, levels 2 and 3 and the puzzle generator. */
export const VALUE: Readonly<Record<Role, number>> = {
  marshal: 0,
  general: 900,
  lieutenant: 600,
  major: 400,
  samurai: 280,
  lancer: 250,
  rider: 230,
  spy: 220,
  fortress: 210,
  soldier: 120,
  cannon: 300,
  archer: 270,
  musketeer: 260,
  tactician: 350,
};

/** The hand-made weights: levels 2 and 3 and the puzzle generator keep them, so tuning does not shift them untested. */
export const BASE_WEIGHTS: EvalWeights = { value: VALUE, height: 0.15, advance: 4, hand: 0.9, frontier: 0, stepping: 0 };

/**
 * The search's weights (levels 4 and 5), fitted by `scripts/tune.ts` on 2026-11-27 to 40,658 positions of 1,000
 * self-play games; they scored 67.9% against `BASE_WEIGHTS` in 400 games at 8,000 nodes a move (about +130 Elo).
 */
export const DEFAULT_WEIGHTS: EvalWeights = {
  value: {
    marshal: 0,
    general: 1253,
    lieutenant: 672,
    major: 270,
    samurai: 292,
    lancer: 152,
    rider: 156,
    spy: 280,
    fortress: 130,
    soldier: 73,
    cannon: 169,
    archer: 186,
    musketeer: 144,
    tactician: 183,
  },
  height: 0.176,
  advance: 4,
  hand: 1.203,
  frontier: -5,
  stepping: 5,
};

/** The square right in front of `square` for `color`, or -1 past the last rank. */
const ahead = (square: number, color: Color): number => {
  const next = square + (color === 'white' ? BOARD_SIZE : -BOARD_SIZE);
  return next >= 0 && next < BOARD_SIZE * BOARD_SIZE ? next : -1;
};

/** Material and placement from `color`'s point of view: pieces on the board (the top one stronger with height and advance) and in hand. */
export const material = (position: Position, color: Color, weights: EvalWeights): number => {
  const { value: values, height, advance, hand: handShare, frontier, stepping } = weights;
  let score = 0;
  let ownFrontier = -1;
  let enemyFrontier = -1;
  for (let square = 0; square < position.board.length; square++) {
    const tower = position.board[square]!;
    for (let level = 0; level < tower.length; level++) {
      const piece = tower[level]!;
      const sign = piece.color === color ? 1 : -1;
      let value = values[piece.role];
      if (level === tower.length - 1) {
        // Only the top piece acts; height makes it stronger (more reach, harder to capture).
        value += value * height * level;
        const rank = relativeRank(square, piece.color);
        if (piece.role !== 'marshal') value += rank * advance;
        if (piece.color === color) ownFrontier = Math.max(ownFrontier, rank);
        else enemyFrontier = Math.max(enemyFrontier, rank);
        if (stepping !== 0) {
          const front = ahead(square, piece.color);
          const guard = front < 0 ? undefined : position.board[front]!;
          if (guard && guard.length > 0 && guard.length < tower.length && guard[guard.length - 1]!.color === piece.color) {
            value += stepping;
          }
        }
      }
      score += sign * value;
    }
  }
  if (frontier !== 0) score += frontier * (ownFrontier - enemyFrontier);
  for (const side of ['white', 'black'] as const) {
    const sign = side === color ? 1 : -1;
    const hand = position.hands[side];
    for (const role of Object.keys(hand) as Role[]) score += sign * hand[role] * values[role] * handShare;
  }
  return score;
};

/** The search's evaluation: material from the side to move's point of view. */
export const evaluateForSideToMove = (position: Position, weights: EvalWeights = DEFAULT_WEIGHTS): number =>
  material(position, position.turn, weights);

/** The shallow levels' evaluation: material from `color`'s point of view, plus a bonus for attacking the enemy Marshal. */
export const evaluate = (position: Position, color: Color): number =>
  material(position, color, BASE_WEIGHTS) + (position.phase === 'play' && isMarshalAttacked(position, opposite(color)) ? 40 : 0);
