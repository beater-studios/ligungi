// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { longestDefense, solvesMate } from '@ligungi/bot';
import type { Puzzle, PuzzleInfo } from '@ligungi/content';
import { applyMove, legalMoves, moveToString, parseFen, parseMove, type Position } from '@ligungi/engine';

export interface PuzzleEntry {
  readonly puzzle: Puzzle;
  readonly info: PuzzleInfo;
}

/** A puzzle being solved. */
export interface PuzzleProgress {
  readonly position: Position;
  /** Moves played, the opponent's replies included. */
  readonly played: number;
  /** Still on the stored solution line (a mate can leave it for another mating move). */
  readonly onLine: boolean;
}

export const startPuzzle = ({ puzzle }: PuzzleEntry): PuzzleProgress => ({ position: parseFen(puzzle.fen), played: 0, onLine: true });

/**
 * Judges a solver's move as the puzzle page does: right on the stored line, or in mates any other move that still forces
 * mate. `next` is the puzzle after the opponent's reply, `null` once solved or lost. `null` for a move that is not legal.
 */
export const judgeMove = (
  { puzzle, info }: PuzzleEntry,
  { position, played, onLine }: PuzzleProgress,
  text: string,
): { readonly right: boolean; readonly next: PuzzleProgress | null } | null => {
  const move = legalMoves(position).find((candidate) => moveToString(candidate) === text);
  if (!move) return null;
  const left = info.moves - Math.floor(played / 2);
  const after = applyMove(position, move);
  const answer = (reply: string | null | undefined, stays: boolean) => {
    const parsed = left > 1 && reply ? parseMove(reply) : undefined;
    return { right: true, next: parsed ? { position: applyMove(after, parsed), played: played + 2, onLine: stays } : null };
  };
  if (onLine && puzzle.line[played] === text) return answer(puzzle.line[played + 1], true);
  const listed = onLine && puzzle.quiet?.[played / 2]?.includes(text) === true;
  if (info.kind === 'mate' && (listed || solvesMate(position, after, left))) {
    const defense = left > 1 ? longestDefense(after, left - 1) : null;
    return answer(defense && moveToString(defense), false);
  }
  return { right: false, next: null };
};

/** Whether the solver's moves, without the opponent's replies, solve the puzzle from start to end with none left over. */
export const solvesPuzzle = (entry: PuzzleEntry, moves: readonly string[]): boolean => {
  let progress: PuzzleProgress | null = startPuzzle(entry);
  for (const text of moves) {
    const judged: ReturnType<typeof judgeMove> = progress && judgeMove(entry, progress, text);
    if (!judged?.right) return false;
    progress = judged.next;
  }
  return progress === null;
};
