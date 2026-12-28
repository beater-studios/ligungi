// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, hasLegalMove, isMarshalAttacked, legalMoves, moveToString, type Position } from '@ligungi/engine';
import { describe, expect, it } from 'vitest';
import { judgeMove, solvesPuzzle, startPuzzle } from '../src/index.ts';
import { PUZZLES } from '../src/puzzle-data.ts';

const puzzleOf = (id: string) => PUZZLES.find((puzzle) => puzzle.id === id)!;
const solutionOf = (line: readonly string[]) => line.filter((_, index) => index % 2 === 0);
const finish = (position: Position) => legalMoves(position).filter((move) => !hasLegalMove(applyMove(position, move)));

// Black mates in 2 from a game on ligungi. The Marshal's own discovered check wins too, though the game then ends with a
// move that leaves White no move without attacking its Marshal.
const MATE = puzzleOf('a3a122ae');

describe('the judge of puzzle moves', () => {
  it('takes the stored solution of every puzzle, and nothing short of it', () => {
    expect(PUZZLES.filter((puzzle) => !solvesPuzzle(puzzle, solutionOf(puzzle.line))).map((puzzle) => puzzle.id)).toEqual([]);
    expect(solvesPuzzle(MATE, solutionOf(MATE.line).slice(0, 1))).toBe(false);
    expect(solvesPuzzle(MATE, [...solutionOf(MATE.line), MATE.line[0]!])).toBe(false);
    expect(solvesPuzzle(MATE, MATE.line)).toBe(false);
    expect(solvesPuzzle(MATE, ['nonsense'])).toBe(false);
  });

  it('takes a win by force that ends with the opponent out of moves, not in check', () => {
    const judged = judgeMove(MATE, startPuzzle(MATE), 'h7g7=')!;
    expect(judged).toMatchObject({ right: true, reply: expect.any(String) });
    const quiet = finish(judged.next!.position).find((move) => !isMarshalAttacked(applyMove(judged.next!.position, move), 'white'))!;
    expect(solvesPuzzle(MATE, ['h7g7=', moveToString(quiet)])).toBe(true);
  });

  it('takes any move that stops the mate in a defense, and no other', () => {
    const defense = PUZZLES.find((puzzle) => puzzle.kind === 'defense' && puzzle.saves)!;
    const right = legalMoves(startPuzzle(defense).position)
      .map(moveToString)
      .filter((text) => solvesPuzzle(defense, [text]));
    expect(right).toEqual(defense.saves);
    expect(right.length).toBeGreaterThan(1);
  });

  it('says what is wrong and what is not legal', () => {
    const start = startPuzzle(MATE);
    const wins = new Set([...Object.keys(MATE.wins!), MATE.line[0]!]);
    const wrong = legalMoves(start.position)
      .map(moveToString)
      .find((text) => !wins.has(text))!;
    expect(judgeMove(MATE, start, wrong)).toEqual({ right: false, reply: null, next: null });
    expect(judgeMove(MATE, start, 'a1a2')).toBeNull();
    // Off the line only the listed moves count: the line's second move means nothing there.
    expect(judgeMove(MATE, { ...start, onLine: false, wins: null }, MATE.line[0]!)?.right).toBe(false);
  });
});
