// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, hasLegalMove, legalMoves, moveToString, parseFen, parseMove, type Position } from '@ligungi/engine';
import type { MateWins, Puzzle } from './puzzles.ts';

/** A puzzle being solved. */
export interface PuzzleProgress {
  readonly position: Position;
  /** Moves played, the opponent's replies included. */
  readonly played: number;
  /** Still on the stored solution line (a mate can leave it for another winning move). */
  readonly onLine: boolean;
  /** The other winning moves here, in a mate with two or more left. */
  readonly wins: MateWins | null;
}

/** `reply` is the opponent's answer and `next` the puzzle after it, both `null` once solved or lost. */
export interface JudgedMove {
  readonly right: boolean;
  readonly reply: string | null;
  readonly next: PuzzleProgress | null;
}

const WRONG: JudgedMove = { right: false, reply: null, next: null };
const SOLVED: JudgedMove = { right: true, reply: null, next: null };

export const startPuzzle = (puzzle: Puzzle): PuzzleProgress => ({ position: parseFen(puzzle.fen), played: 0, onLine: true, wins: puzzle.wins ?? null });

/**
 * Judges a solver's move, the same way on the page and on the server: right on the stored line and, in mates, whenever it
 * still wins by force in the moves left, attacking the Marshal or not; in defenses, on any move that stops the mate. The
 * generator worked those moves out once (`Puzzle.wins`, `Puzzle.saves`), so nothing is searched here. `null` for a move
 * that is not legal.
 */
export const judgeMove = (puzzle: Puzzle, { position, played, onLine, wins }: PuzzleProgress, text: string): JudgedMove | null => {
  const move = legalMoves(position).find((candidate) => moveToString(candidate) === text);
  if (!move) return null;
  const after = applyMove(position, move);
  const stays = onLine && puzzle.line[played] === text;
  // Leaving the opponent without a legal move wins at once (docs/rules.md, section 9).
  if (puzzle.kind === 'mate' && !hasLegalMove(after)) return SOLVED;
  if (puzzle.saves?.includes(text)) return SOLVED;
  const win = wins?.[text];
  if (!stays && !win) return WRONG;
  const reply = stays ? puzzle.line[played + 1] : win?.reply;
  if (!reply) return SOLVED;
  return { right: true, reply, next: { position: applyMove(after, parseMove(reply)!), played: played + 2, onLine: stays, wins: win?.wins ?? null } };
};

/** Whether the solver's moves, without the opponent's replies, solve the puzzle from start to end with none left over. */
export const solvesPuzzle = (puzzle: Puzzle, moves: readonly string[]): boolean => {
  let progress: PuzzleProgress | null = startPuzzle(puzzle);
  for (const text of moves) {
    const judged: JudgedMove | null = progress && judgeMove(puzzle, progress, text);
    if (!judged?.right) return false;
    progress = judged.next;
  }
  return progress === null;
};
