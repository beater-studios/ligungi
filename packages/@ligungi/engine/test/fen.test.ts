// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { FenError, INITIAL_DRAFT_FEN, MODES, applyMove, initialPosition, legalMoves, parseFen, toFen } from '../src/index.ts';

const board = (first: string) => `${first}/9/9/9/9/9/9/9/9 w - advanced p w`;

describe('position text', () => {
  it('reads back what it writes, from every start and along a game', () => {
    for (const mode of MODES) {
      let position = initialPosition(mode);
      for (let ply = 0; ply < 60; ply++) {
        expect(parseFen(toFen(position))).toEqual(position);
        const moves = legalMoves(position);
        if (moves.length === 0) break;
        position = applyMove(position, moves[(ply * 37 + 11) % moves.length]!);
      }
    }
    expect(toFen(parseFen(INITIAL_DRAFT_FEN))).toBe(INITIAL_DRAFT_FEN);
  });

  it('refuses a tower whose parenthesis is not closed, instead of losing its last piece', () => {
    for (const row of ['8(PA', '8(PA/', '(PA8', '8(', '8)']) expect(() => parseFen(board(row)), row).toThrow(FenError);
    expect(toFen(parseFen(board('8(PA)')))).toBe(board('8(PA)'));
  });

  it('keeps parentheses for towers', () => {
    for (const row of ['8(P)', '8()']) expect(() => parseFen(board(row)), row).toThrow(FenError);
  });

  it('takes only ASCII letters as pieces', () => {
    // The long s and the dotless i turn into S and I in upper case.
    for (const letter of ['\u017F', '\u0131', 'É']) {
      expect(() => parseFen(board(`8${letter}`)), letter).toThrow(FenError);
      expect(() => parseFen(board(`8(P${letter})`)), letter).toThrow(FenError);
      expect(() => parseFen(`9/9/9/9/9/9/9/9/9 w ${letter} advanced p w`), letter).toThrow(FenError);
    }
  });

  it('needs exactly six fields', () => {
    expect(() => parseFen(`${board('9')} extra`)).toThrow(FenError);
    expect(() => parseFen('9/9/9/9/9/9/9/9/9 w - advanced p')).toThrow(FenError);
  });

  it('never reads a hand it could not write back', () => {
    const hand = (text: string) => `9/9/9/9/9/9/9/9/9 w ${text} advanced p w`;
    expect(toFen(parseFen(hand('PPP')))).toBe(hand('3P'));
    expect(toFen(parseFen(hand('99P')))).toBe(hand('99P'));
    expect(() => parseFen(hand('99PP'))).toThrow(FenError);
  });
});
