// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, hasLegalMove, isMarshalAttacked, legalMoves, moveToString, opposite, parseFen, type Position } from '@ligungi/engine';
import { mateDistance } from '@ligungi/bot';
import { describe, expect, it } from 'vitest';
import { PUZZLES } from '../src/puzzle-data.ts';
import { puzzleInfo, puzzlePositions, type MateWins } from '../src/puzzles.ts';

describe('puzzles', () => {
  it('has unique puzzles of every kind', () => {
    expect(new Set(PUZZLES.map((puzzle) => puzzle.id)).size).toBe(PUZZLES.length);
    expect(new Set(PUZZLES.map((puzzle) => puzzle.fen)).size).toBe(PUZZLES.length);
    const kinds = new Set(PUZZLES.map((puzzle) => puzzleInfo(puzzle).kind));
    expect(kinds).toEqual(new Set(['mate', 'material', 'defense']));
  });

  it('stores lines that are legal, end with the solver to have moved and keep to their kind', () => {
    for (const puzzle of PUZZLES) {
      expect(puzzle.id).toMatch(/^[0-9a-f]{8}$/);
      expect(puzzle.line.length % 2, puzzle.id).toBe(1);
      const positions = puzzlePositions(puzzle);
      const info = puzzleInfo(puzzle);
      // The stored kind matches the line: a mate leaves the defender with no move.
      expect(legalMoves(positions[positions.length - 1]!).length === 0, puzzle.id).toBe(puzzle.kind === 'mate');
      expect(positions[0]!.phase, puzzle.id).toBe('play');
      expect(info.moves).toBeLessThanOrEqual(3);
      if (info.kind === 'mate') {
        // Tsume: every solver move attacks the Marshal.
        for (let index = 1; index < positions.length; index += 2) {
          expect(isMarshalAttacked(positions[index]!, opposite(info.color)), `${puzzle.id} move ${index}`).toBe(true);
        }
        expect(info.themes).toContain(`mateIn${info.moves}`);
      } else if (info.kind === 'defense') {
        expect(info.moves, puzzle.id).toBe(1);
        expect(info.themes).toContain('defense');
      } else {
        // The material is won by the solver's last move.
        expect(
          info.themes.some((theme) => theme === 'capture' || theme === 'betrayal'),
          puzzle.id,
        ).toBe(true);
        expect(info.themes).toContain('material');
      }
    }
    // Replays every stored line with full move generation, which takes a while with hundreds of puzzles.
  }, 120_000);

  // The pages take the listed moves without searching, so each must be a legal move whose answer leaves a win.
  it('lists the other winning moves of the mates with an answer to each, down to the last move', () => {
    const wins = (position: Position) => legalMoves(position).some((move) => !hasLegalMove(applyMove(position, move)));
    const check = (id: string, position: Position, list: MateWins, left: number) => {
      const legal = new Map(legalMoves(position).map((move) => [moveToString(move), move]));
      expect(Object.keys(list).length, id).toBeGreaterThan(0);
      for (const [text, { reply, wins: deeper }] of Object.entries(list)) {
        expect(legal.has(text), `${id} ${text}`).toBe(true);
        const next = applyMove(position, legal.get(text)!);
        const answer = legalMoves(next).find((move) => moveToString(move) === reply);
        expect(answer, `${id} ${text} ${reply}`).toBeDefined();
        const after = applyMove(next, answer!);
        expect(deeper !== undefined, `${id} ${text}`).toBe(left > 2);
        if (deeper) check(`${id} ${text}`, after, deeper, left - 1);
        else expect(wins(after), `${id} ${text} ${reply}`).toBe(true);
      }
    };
    const listed = PUZZLES.filter((puzzle) => puzzle.wins);
    expect(listed.length).toBeGreaterThan(0);
    for (const puzzle of listed) {
      expect(puzzle.kind, puzzle.id).toBe('mate');
      expect(puzzle.wins![puzzle.line[0]!]?.reply, puzzle.id).toBe(puzzle.line[1]);
      check(puzzle.id, parseFen(puzzle.fen), puzzle.wins!, puzzleInfo(puzzle).moves);
    }
  }, 120_000);

  // The generator proves every move, which takes minutes for all of them. Here the whole proof (every other move loses, no
  // stored one does) runs on two quick puzzles; in the rest, no stored move may allow a mate in 1.
  it('makes defenses where the stored moves stop the mate', () => {
    const proved = ['403a5558', '6925818c'];
    const defenses = PUZZLES.filter((puzzle) => puzzle.kind === 'defense');
    expect(defenses.map((puzzle) => puzzle.id)).toEqual(expect.arrayContaining(proved));
    for (const puzzle of defenses) {
      const start = parseFen(puzzle.fen);
      const moves = legalMoves(start);
      const saves = puzzle.saves ?? puzzle.line;
      expect(moves.length, puzzle.id).toBeGreaterThanOrEqual(8);
      expect(saves.length, puzzle.id).toBeLessThanOrEqual(2);
      expect(saves, puzzle.id).toContain(puzzle.line[0]);
      expect(moves.map(moveToString), puzzle.id).toEqual(expect.arrayContaining([...saves]));
      expect(mateDistance(start, 2), puzzle.id).toBeNull();
      const depth = proved.includes(puzzle.id) ? 2 : 1;
      const holding = (depth === 2 ? moves : moves.filter((move) => saves.includes(moveToString(move)))).filter(
        (move) => mateDistance(applyMove(start, move), depth) === null,
      );
      expect(holding.map(moveToString), puzzle.id).toEqual(saves);
    }
  }, 60_000);

  it('reads the start rating from the kind and length', () => {
    const mateInOne = PUZZLES.map(puzzleInfo).find((info) => info.kind === 'mate' && info.moves === 1)!;
    expect(mateInOne.startRating).toBe(1000);
  });
});
