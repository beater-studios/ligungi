// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SQUARES, relativeRank } from './board.ts';
import { FIXED_SETUPS, MODE_RULES } from './modes.ts';
import { isMarshalAttacked } from './movegen.ts';
import { handSize } from './position.ts';
import { ROLE_INFO } from './roles.ts';
import { COLORS, ROLES, opposite, type Color, type Mode, type Position, type Role, type Square } from './types.ts';

/**
 * Why a position set up by hand (the board editor, a study's start) cannot come from a game. `positionProblems` checks
 * it as a play position; `phaseProblems` as a position of its own phase, draft or play.
 */
export type PositionProblem =
  | { readonly kind: 'marshalCount'; readonly color: Color; readonly count: number }
  | { readonly kind: 'marshalInHand'; readonly color: Color }
  | { readonly kind: 'tooMany'; readonly color: Color; readonly role: Role; readonly count: number; readonly max: number }
  | { readonly kind: 'tooHigh'; readonly square: Square; readonly height: number; readonly max: number }
  | { readonly kind: 'marshalCovered'; readonly square: Square }
  | { readonly kind: 'marshalStacked'; readonly square: Square }
  | { readonly kind: 'waitingInCheck'; readonly color: Color }
  | { readonly kind: 'doneWithMarshalInHand'; readonly color: Color }
  | { readonly kind: 'doneToMove'; readonly color: Color }
  | { readonly kind: 'draftOver' }
  | { readonly kind: 'outsideDraftZone'; readonly square: Square };

/** How many pieces of each role a player has in a mode: the fixed setup and its hand, or the full set of the draft modes. */
export const pieceLimits = (mode: Mode): Readonly<Record<Role, number>> => {
  const fixed = FIXED_SETUPS[mode];
  const limits = Object.fromEntries(ROLES.map((role) => [role, fixed ? (fixed.hand[role] ?? 0) : ROLE_INFO[role].count])) as Record<Role, number>;
  if (fixed) for (const [, , role] of fixed.layout) limits[role]++;
  return limits;
};

export const positionProblems = (position: Position): PositionProblem[] => {
  const problems: PositionProblem[] = [];
  const rules = MODE_RULES[position.mode];
  const limits = pieceLimits(position.mode);
  const counts = { white: { ...position.hands.white }, black: { ...position.hands.black } };
  const marshals = { white: 0, black: 0 };
  for (const square of SQUARES) {
    const tower = position.board[square]!;
    if (tower.length > rules.maxHeight) problems.push({ kind: 'tooHigh', square, height: tower.length, max: rules.maxHeight });
    tower.forEach((piece, level) => {
      counts[piece.color][piece.role]++;
      if (piece.role !== 'marshal') return;
      marshals[piece.color]++;
      // Nothing may stand on a Marshal, and in the simpler modes it never stands on another piece either.
      if (level < tower.length - 1) problems.push({ kind: 'marshalCovered', square });
      if (level > 0 && !rules.marshalStacks) problems.push({ kind: 'marshalStacked', square });
    });
  }
  for (const color of COLORS) {
    if (marshals[color] !== 1) problems.push({ kind: 'marshalCount', color, count: marshals[color] });
    if (position.hands[color].marshal > 0) problems.push({ kind: 'marshalInHand', color });
    for (const role of ROLES) {
      if (counts[color][role] > limits[role]) problems.push({ kind: 'tooMany', color, role, count: counts[color][role], max: limits[role] });
    }
  }
  // The side that just moved cannot have left its Marshal attacked: the move that led here would have been illegal. The
  // draft does not check it, though, so play can start that way (docs/rules.md, section 9).
  const waiting: Color = position.turn === 'white' ? 'black' : 'white';
  if (marshals.white === 1 && marshals.black === 1 && isMarshalAttacked(position, waiting) && !canFollowDraft(position, counts, limits)) {
    problems.push({ kind: 'waitingInCheck', color: waiting });
  }
  if (position.phase === 'draft') problems.push(...draftProblems(position));
  return problems;
};

/** Whether a square has a piece outside its side's starting territory, its first three rows. */
const outsideDraftZone = (position: Position, square: Square): boolean => position.board[square]!.some((piece) => relativeRank(square, piece.color) > 2);

/** Whether play can have just started here: a mode with a draft, no piece out of its side's territory and none taken. */
const canFollowDraft = (position: Position, counts: Readonly<Record<Color, Record<Role, number>>>, limits: Readonly<Record<Role, number>>): boolean =>
  MODE_RULES[position.mode].draft &&
  COLORS.every((color) => ROLES.every((role) => counts[color][role] === limits[role])) &&
  !SQUARES.some((square) => outsideDraftZone(position, square));

/**
 * What only the draft rules out (docs/rules.md, 7.1): pieces are placed in their side's starting territory (its first
 * three rows) and nothing moves, so no piece stands outside it; and the declarations of done must fit, as a player
 * declares only after placing the Marshal and never places again, and the draft is over once the second player is done
 * (in the free draft and the full one, once both are). A player with nothing left to place is done too. The modes that
 * start from a fixed setup have no draft at all.
 */
const draftProblems = (position: Position): PositionProblem[] => {
  const { turn } = position;
  const problems: PositionProblem[] = [];
  for (const square of SQUARES) if (outsideDraftZone(position, square)) problems.push({ kind: 'outsideDraftZone', square });
  for (const color of COLORS) {
    if (position.draftDone[color] && position.hands[color].marshal > 0) problems.push({ kind: 'doneWithMarshalInHand', color });
  }
  const done = (color: Color): boolean => position.draftDone[color] || handSize(position.hands[color]) === 0;
  const over = position.freeDraft || position.fullDraft ? done('white') && done('black') : done(opposite(position.firstPlayer));
  if (over || !MODE_RULES[position.mode].draft) problems.push({ kind: 'draftOver' });
  else if (done(turn)) problems.push({ kind: 'doneToMove', color: turn });
  return problems;
};

/**
 * Problems the draft allows: a Marshal still in hand, as long as it is the first piece its side places (docs/rules.md,
 * 7.1), and a Marshal attacked, since nothing can be captured yet.
 */
const allowedInDraft = (position: Position, problem: PositionProblem): boolean => {
  if (problem.kind === 'waitingInCheck') return true;
  if (problem.kind === 'marshalCount') return problem.count === 0 && position.hands[problem.color].marshal > 0;
  return problem.kind === 'marshalInHand' && !position.board.some((tower) => tower.some((piece) => piece.color === problem.color));
};

/**
 * The problems that make a position impossible in its own phase: all of `positionProblems` in play, and during the draft
 * only those the draft cannot reach either (too many pieces, towers too high, a covered Marshal, two Marshals or none).
 */
export const phaseProblems = (position: Position): PositionProblem[] =>
  position.phase === 'play' ? positionProblems(position) : positionProblems(position).filter((problem) => !allowedInDraft(position, problem));
