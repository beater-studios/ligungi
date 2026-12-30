// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, hasLegalMove, isMarshalAttacked, legalMoves, legalSuccessors, opposite, type Move, type Position } from '@ligungi/engine';

/**
 * Mate search for the mate problems, with the tsume convention: every move of the attacking side attacks the opposing
 * Marshal. A side with no legal move loses (docs/rules.md, section 9), so the defender is mated once it has no reply.
 * Depths count the attacker's moves only: mate in 2 is attacker, defender, attacker.
 */

const checks = (position: Position) => legalSuccessors(position, (next) => isMarshalAttacked(next, opposite(position.turn)));

/** The attacker's checking moves, each with the position it leads to. */
export const checkingMoves = (position: Position): Array<{ readonly move: Move; readonly next: Position }> => [...checks(position)];

/** With the defender to move: whether the attacker mates within `moves` more checking moves, whatever the defense. */
export const isForcedMate = (position: Position, moves: number): boolean => {
  for (const { next } of legalSuccessors(position)) if (!matesWithin(next, moves)) return false;
  return true;
};

/**
 * Whether the attacker's move, leading to `next`, solves a mate problem with `moves` attacker moves left (this one
 * included): a checking move that still forces mate, or any move that leaves the defender with no legal move. That one
 * wins on the spot (docs/rules.md, section 9), so it is accepted although the search, which keeps to checking moves to
 * stay fast, would not find it.
 */
export const solvesMate = (before: Position, next: Position, moves: number): boolean =>
  isMarshalAttacked(next, opposite(before.turn)) ? isForcedMate(next, moves - 1) : !hasLegalMove(next);

/** With the attacker to move: whether some checking move forces mate within `moves` attacker moves; never within none. */
export const matesWithin = (position: Position, moves: number): boolean => {
  if (moves <= 0) return false;
  for (const { next } of checks(position)) if (isForcedMate(next, moves - 1)) return true;
  return false;
};

/** With the attacker to move: every checking move that forces mate within `moves` attacker moves. */
export const mateSolutions = (position: Position, moves: number): Move[] =>
  moves <= 0
    ? []
    : checkingMoves(position)
        .filter(({ next }) => isForcedMate(next, moves - 1))
        .map(({ move }) => move);

/** With the attacker to move: the fewest attacker moves that force mate, up to `max`; `null` beyond it. */
export const mateDistance = (position: Position, max: number): number | null => {
  for (let moves = 1; moves <= max; moves++) if (matesWithin(position, moves)) return moves;
  return null;
};

/**
 * With the defender to move, mated within `moves` attacker moves whatever it does: the reply that holds out longest.
 * Among equally long defenses, the first one in move order, so the same position always gets the same answer.
 * `null` when the defender has no reply (it is mated).
 */
export const longestDefense = (position: Position, moves: number): Move | null => {
  let best: Move | null = null;
  let bestDistance = -1;
  for (const reply of legalMoves(position)) {
    const distance = mateDistance(applyMove(position, reply), moves) ?? moves + 1;
    if (distance > bestDistance) {
      best = reply;
      bestDistance = distance;
    }
  }
  return best;
};
