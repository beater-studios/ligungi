// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BOARD_SIZE,
  ROLES,
  fileOf,
  isMarshalAttacked,
  opposite,
  rankOf,
  reachableSquares,
  relativeRank,
  type Color,
  type Position,
  type Role,
} from '@ligungi/engine';

/**
 * The numbers of the hand-made evaluation, so that `scripts/tune.ts` can fit them to self-play games or to Komugi's view
 * of positions (`scripts/komugi-label.ts`). Every term is
 * from one side's point of view, the opponent's counting against it.
 */
export interface EvalWeights {
  /** Piece values in centipawn-like units; the Marshal stays at 0, since losing it ends the game. */
  readonly value: Readonly<Record<Role, number>>;
  /** Share of its value a top piece gains per level below it (more reach, harder to capture). */
  readonly height: number;
  /** Per rank a top piece (not the Marshal) has advanced. */
  readonly advance: number;
  /** What a piece in hand is worth, per role: a General kept for a drop is not worth what one on the board is. */
  readonly hand: Readonly<Record<Role, number>>;
  /** Per rank of the drop frontier (`dropFrontier`): how far forward pieces can be dropped. */
  readonly frontier: number;
  /** Per own tower standing right in front of a taller own tower (defense by tier). */
  readonly stepping: number;
  /** Per square the Marshal can step to that no enemy piece reaches (`safety`). */
  readonly escapes: number;
  /** Per enemy reach into the Marshal's square and the eight around it (`safety`). */
  readonly zone: number;
  /** Per square the top pieces reach (`safety`). */
  readonly mobility: number;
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

const share = (values: Readonly<Record<Role, number>>, part: number): Record<Role, number> => {
  const result = { ...values };
  for (const role of ROLES) result[role] = values[role] * part;
  return result;
};

/** The hand-made weights: levels 2 and 3 and the puzzle generator keep them, so tuning does not shift them untested. */
export const BASE_WEIGHTS: EvalWeights = {
  value: VALUE,
  height: 0.15,
  advance: 4,
  hand: share(VALUE, 0.9),
  frontier: 0,
  stepping: 0,
  escapes: 0,
  zone: 0,
  mobility: 0,
};

/**
 * The search's weights (levels 4 and 5), fitted by `scripts/tune.ts` on 2026-12-13 to Komugi's view of 27,699 Advanced
 * positions (`scripts/komugi-label.ts`), from self-play and from games on ligungi. They scored 62.3% against the earlier
 * weights, fitted to self-play results, in 300 games of every mode (+88 Elo, +55 to +122), with 6,600 nodes a move
 * against 8,000, since the Marshal's safety slows the evaluation by about a sixth.
 */
export const DEFAULT_WEIGHTS: EvalWeights = {
  value: {
    marshal: 0,
    general: 576,
    lieutenant: 477,
    major: 310,
    samurai: 229,
    lancer: 186,
    rider: 218,
    spy: 232,
    fortress: 257,
    soldier: 107,
    cannon: 210,
    archer: 194,
    musketeer: 143,
    tactician: 207,
  },
  height: 0.337,
  advance: -1,
  hand: {
    marshal: 0,
    general: 1147,
    lieutenant: 531,
    major: 616,
    samurai: 361,
    lancer: 291,
    rider: 247,
    spy: 460,
    fortress: 379,
    soldier: 163,
    cannon: 400,
    archer: 595,
    musketeer: 361,
    tactician: 72,
  },
  frontier: -31,
  stepping: -14,
  escapes: 39,
  zone: -32,
  mobility: 17,
};

/** The square right in front of `square` for `color`, or -1 past the last rank. */
const ahead = (square: number, color: Color): number => {
  const next = square + (color === 'white' ? BOARD_SIZE : -BOARD_SIZE);
  return next >= 0 && next < BOARD_SIZE * BOARD_SIZE ? next : -1;
};

export interface Safety {
  /** Squares the Marshal can step to that no enemy piece reaches. */
  readonly escapes: number;
  /** Enemy reaches into the Marshal's square and the eight around it, one per piece and square. */
  readonly zone: number;
  /** Squares the side's top pieces reach, one per piece and square. */
  readonly mobility: number;
}

/**
 * How safe each side's Marshal is, and how much its pieces reach, from the squares every top piece reaches
 * (`reachableSquares`, whatever stands there): the evaluation's view of the Marshal, which is worth nothing as material.
 */
export const safety = (position: Position): Readonly<Record<Color, Safety>> => {
  const reach: Array<{ readonly color: Color; readonly squares: readonly number[] }> = [];
  const marshal: Partial<Record<Color, { readonly square: number; readonly squares: readonly number[] }>> = {};
  // One array per side, picked by comparing the color: indexing an object by a piece's color would let a crafted color
  // such as "__proto__" write outside it.
  const reachedWhite = new Uint8Array(position.board.length);
  const reachedBlack = new Uint8Array(position.board.length);
  const mobility: Record<Color, number> = { white: 0, black: 0 };
  position.board.forEach((tower, square) => {
    const top = tower[tower.length - 1];
    if (!top) return;
    const squares = reachableSquares(position, square);
    reach.push({ color: top.color, squares });
    mobility[top.color] += squares.length;
    const marks = top.color === 'white' ? reachedWhite : reachedBlack;
    for (const to of squares) marks[to] = 1;
    if (top.role === 'marshal') marshal[top.color] = { square, squares };
  });
  const of = (color: Color): Safety => {
    const own = marshal[color];
    if (own === undefined) return { escapes: 0, zone: 0, mobility: mobility[color] };
    const enemy = opposite(color);
    const enemyReached = enemy === 'white' ? reachedWhite : reachedBlack;
    const near = (square: number) => Math.abs(fileOf(square) - fileOf(own.square)) <= 1 && Math.abs(rankOf(square) - rankOf(own.square)) <= 1;
    let zone = 0;
    for (const entry of reach) if (entry.color === enemy) for (const to of entry.squares) if (near(to)) zone++;
    let escapes = 0;
    for (const to of own.squares) {
      const top = position.board[to]![position.board[to]!.length - 1];
      if (!enemyReached[to] && (!top || top.color === color)) escapes++;
    }
    return { escapes, zone, mobility: mobility[color] };
  };
  return { white: of('white'), black: of('black') };
};

/** Material and placement from `color`'s point of view: pieces on the board (the top one stronger with height and advance) and in hand. */
export const material = (position: Position, color: Color, weights: EvalWeights): number => {
  const { value: values, height, advance, hand: handValues, frontier, stepping } = weights;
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
    for (const role of Object.keys(hand) as Role[]) score += sign * hand[role] * handValues[role];
  }
  if (weights.escapes !== 0 || weights.zone !== 0 || weights.mobility !== 0) {
    const sides = safety(position);
    const own = sides[color];
    const enemy = sides[opposite(color)];
    score += weights.escapes * (own.escapes - enemy.escapes) + weights.zone * (own.zone - enemy.zone) + weights.mobility * (own.mobility - enemy.mobility);
  }
  return score;
};

/** The search's evaluation: material from the side to move's point of view. */
export const evaluateForSideToMove = (position: Position, weights: EvalWeights = DEFAULT_WEIGHTS): number => material(position, position.turn, weights);

/** The shallow levels' evaluation: material from `color`'s point of view, plus a bonus for attacking the enemy Marshal. */
export const evaluate = (position: Position, color: Color): number =>
  material(position, color, BASE_WEIGHTS) + (position.phase === 'play' && isMarshalAttacked(position, opposite(color)) ? 40 : 0);
