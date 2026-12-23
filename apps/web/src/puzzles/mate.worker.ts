// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { longestDefense, solvesMate } from '@ligungi/bot';
import { applyMove, isMarshalAttacked, moveToString, opposite, parseFen, parseMove } from '@ligungi/engine';
import { onPageMessage } from '../core/worker.ts';

interface Request {
  readonly id: number;
  /** The position before the attacker's move. */
  readonly fen: string;
  readonly move: string;
  /** Attacker moves left to mate, this one included. */
  readonly moves: number;
  /** A quiet move the puzzle lists (`Puzzle.quiet`): proven by the generator, so only the defense is searched. */
  readonly quiet?: boolean;
}

/**
 * Checks a solver's move off the stored solution line: it must attack the Marshal and still force mate in the moves
 * left, unless it leaves the defender with no legal move, which wins at once, or is a quiet move the puzzle lists. Answers
 * with the longest defense when the problem goes on.
 */
onPageMessage<Request>(({ id, fen, move, moves, quiet = false }) => {
  const position = parseFen(fen);
  const parsed = parseMove(move);
  if (!parsed) return self.postMessage({ id, check: false, ok: false, defense: null });
  const next = applyMove(position, parsed);
  const check = isMarshalAttacked(next, opposite(position.turn));
  const ok = quiet || solvesMate(position, next, moves);
  const defense = ok && moves > 1 ? longestDefense(next, moves - 1) : null;
  self.postMessage({ id, check, ok, defense: defense ? moveToString(defense) : null });
});
