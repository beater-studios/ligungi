// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { COLORS, parseFen, ROLES, type Position, type Tower } from '@ligungi/engine';
import type { GameInProgress } from './playing.ts';

/** Why the computer may not judge a line for a player: a game with a clock in progress, or one without where the line goes through or near. */
export type EvaluationBlock = 'live' | 'near';

/** How many moves apart two positions may be and still count as the same game. */
const NEAR_MOVES = 4;

/**
 * A draft counts once it has this many pieces on the board. Before that different games often match (their first two
 * pieces did in 1 of 15 pairs of real games, their first four in 1 of 300), and a game left there would lock every draft.
 */
const DRAFT_PIECES = 4;

const startsWith = (tower: Tower, base: Tower): boolean =>
  base.every((piece, level) => tower[level]?.role === piece.role && tower[level]?.color === piece.color);
const sameTower = (a: Tower, b: Tower): boolean => a.length === b.length && startsWith(a, b);

const handsApart = (a: Position, b: Position): number =>
  COLORS.reduce((sum, color) => sum + ROLES.reduce((n, role) => n + Math.abs(a.hands[color][role] - b.hands[color][role]), 0), 0);

/**
 * Whether `position` is where `game` stands or a few moves from it: judged, it would tell the player almost as much.
 * It is read from the boards, since a position set up by hand has no moves behind it. In a draft placed pieces stay
 * put, so only a position that keeps them all is the same draft, and those before it are free. In play a move changes
 * at most two squares and takes few pieces from a hand; with few pieces left, the boards may differ in no more squares
 * than the game has occupied, or any two endings would be near. The mode is left out, as the same board can be set up
 * in another.
 */
const isNear = (position: Position, game: Position): boolean => {
  const hands = handsApart(position, game);
  if (position.phase === 'draft' && game.phase === 'draft')
    return position.mode === game.mode && hands <= NEAR_MOVES && position.board.every((tower, square) => startsWith(tower, game.board[square]!));
  const squares = position.board.filter((tower, square) => !sameTower(tower, game.board[square]!)).length;
  const occupied = game.board.filter((tower) => tower.length > 0).length;
  return squares <= Math.min(NEAR_MOVES * 2, occupied) && hands <= NEAR_MOVES * 2;
};

const standing = (game: GameInProgress): Position | null => {
  try {
    const position = parseFen(game.fen);
    const pieces = position.board.reduce((sum, tower) => sum + tower.length, 0);
    return position.phase === 'draft' && pieces < DRAFT_PIECES ? null : position;
  } catch {
    return null;
  }
};

/**
 * Whether the computer may judge the line on an analysis board, whose `positions` lead from its start to the position
 * shown. Help is against the rules in every game against a person, so casual games count as rated ones do. While the
 * player has a game with a clock, nothing is judged: a line one move away from it would help as much as its own
 * position. A correspondence game, or one without a clock, can last weeks, so only the lines that go through where it
 * stands now, or near it, are left out.
 */
export const evaluationBlocked = (positions: readonly Position[], playing: readonly GameInProgress[]): EvaluationBlock | null => {
  const started = playing.filter((game) => game.status === 'started');
  if (started.some((game) => game.timeControl !== null)) return 'live';
  const games = started.map(standing).filter((game) => game !== null);
  return games.some((game) => positions.some((position) => isNear(position, game))) ? 'near' : null;
};
