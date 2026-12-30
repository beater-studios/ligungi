// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, legalMoves, moveToString, parseFen, parseMove, type Position } from '@ligungi/engine';
import { describe, expect, it } from 'vitest';
import { checkingMoves, isForcedMate, longestDefense, mateDistance, mateSolutions, matesWithin, solvesMate } from '../src/index.ts';

// Two positions found by scripts/mate-problems.ts, with the solutions it recorded.
const MATE_IN_TWO = { fen: '4m4/p6(yj)1/p5(fj)2/g1f6/9/7(YN)1/PM2(PR)4/5(FL)3/2r6 b - intro p w', line: ['a6b5', 'b3a2', 'b5b1'] };
const MATE_IN_ONE = { fen: '9/2M6/mk7/7(fr)1/2P3(sf)2/4P4/9/5(CPF)2(KS)/1(YP)7 w - advanced p w', line: ['c8b7='] };
// Puzzle 9742ab9c after its first move and the answer: mate in 2 by its line, or at once by a move that attacks nothing.
const QUIET_WIN = { fen: 'm8/9/1M7/9/5L3/9/9/2F5p/9 w - intro p w', check: 'f5f4', win: 'f5i2x' };

const play = (position: Position, text: string): Position => applyMove(position, parseMove(text)!);

describe('mate search', () => {
  it('finds a mate in one and nothing shorter or longer than needed', () => {
    const position = parseFen(MATE_IN_ONE.fen);
    expect(mateDistance(position, 3)).toBe(1);
    expect(mateSolutions(position, 1).map(moveToString)).toEqual(MATE_IN_ONE.line);
    expect(legalMoves(play(position, MATE_IN_ONE.line[0]!))).toEqual([]);
  });

  it('solves a mate in two with a single first move and the longest defense', () => {
    const position = parseFen(MATE_IN_TWO.fen);
    expect(mateDistance(position, 3)).toBe(2);
    expect(mateSolutions(position, 1)).toEqual([]);
    expect(mateSolutions(position, 2).map(moveToString)).toEqual([MATE_IN_TWO.line[0]]);
    const afterKey = play(position, MATE_IN_TWO.line[0]!);
    expect(isForcedMate(afterKey, 1)).toBe(true);
    expect(isForcedMate(afterKey, 0)).toBe(false);
    expect(moveToString(longestDefense(afterKey, 1)!)).toBe(MATE_IN_TWO.line[1]);
    const final = play(play(afterKey, MATE_IN_TWO.line[1]!), MATE_IN_TWO.line[2]!);
    expect(legalMoves(final)).toEqual([]);
    expect(longestDefense(final, 0)).toBeNull();
  });

  it('only counts moves that attack the Marshal, as in tsume', () => {
    const position = parseFen(MATE_IN_TWO.fen);
    const checks = checkingMoves(position).map(({ move }) => moveToString(move));
    expect(checks).toContain(MATE_IN_TWO.line[0]);
    expect(checks.length).toBeLessThan(legalMoves(position).length);
    // A quiet move never solves a problem, even if it might lead to mate later.
    const quiet = legalMoves(position).find((move) => !checks.includes(moveToString(move)))!;
    expect(mateSolutions(position, 2).map(moveToString)).not.toContain(moveToString(quiet));
  });

  it("accepts a solver's move that leaves the defender no move, attacking the Marshal or not", () => {
    const position = parseFen(QUIET_WIN.fen);
    const win = play(position, QUIET_WIN.win);
    expect(legalMoves(win)).toEqual([]);
    expect(checkingMoves(position).map(({ move }) => moveToString(move))).not.toContain(QUIET_WIN.win);
    expect(solvesMate(position, win, 2)).toBe(true);
    expect(solvesMate(position, play(position, QUIET_WIN.check), 2)).toBe(true);
    // Any other move that attacks nothing, and does not end the game, still fails.
    const quiet = legalMoves(position).find((move) => {
      const next = applyMove(position, move);
      return legalMoves(next).length > 0 && !checkingMoves(position).some((check) => moveToString(check.move) === moveToString(move));
    })!;
    expect(solvesMate(position, applyMove(position, quiet), 2)).toBe(false);
  });

  it('finds nothing with no moves left, however many checks there are', () => {
    const position = parseFen(MATE_IN_TWO.fen);
    const check = checkingMoves(position)[0]!.next;
    for (const moves of [0, -1]) {
      expect(mateSolutions(position, moves)).toEqual([]);
      expect(matesWithin(position, moves)).toBe(false);
      expect(isForcedMate(check, moves)).toBe(false);
      expect(solvesMate(position, check, moves)).toBe(false);
    }
  });
});
