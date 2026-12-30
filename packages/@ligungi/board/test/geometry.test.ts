// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOARD_SIZE, squareAt, squareName } from '@ligungi/engine';
import { describe, expect, it } from 'vitest';
import { balloonPlace } from '../src/geometry.ts';
import { coordinateLabels, visualSquares } from '../src/index.ts';

describe('board geometry', () => {
  it('lays out every square once, White at the bottom or Black at the bottom', () => {
    for (const orientation of ['white', 'black'] as const) {
      const squares = visualSquares(orientation);
      expect(squares).toHaveLength(BOARD_SIZE * BOARD_SIZE);
      expect(new Set(squares).size).toBe(BOARD_SIZE * BOARD_SIZE);
    }
    const white = visualSquares('white');
    // The bottom left corner is White's first square and the top right Black's.
    expect(white[BOARD_SIZE * (BOARD_SIZE - 1)]).toBe(squareAt(0, 0));
    expect(white[BOARD_SIZE - 1]).toBe(squareAt(BOARD_SIZE - 1, BOARD_SIZE - 1));
    // Turning the board around is a half turn: the same squares, in reverse.
    expect(visualSquares('black')).toEqual([...white].reverse());
  });

  it('labels the columns and rows as the rulebook does, or with the squares of the machine notation', () => {
    const rulebook = coordinateLabels('white');
    expect(rulebook.columns).toEqual(['9', '8', '7', '6', '5', '4', '3', '2', '1']);
    expect(rulebook.rows).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(coordinateLabels('black')).toEqual({ columns: rulebook.rows, rows: rulebook.columns });
    for (const orientation of ['white', 'black'] as const) {
      const { columns, rows } = coordinateLabels(orientation, 'algebraic');
      const squares = visualSquares(orientation);
      // Each label matches the name of the squares beside it.
      columns.forEach((column, i) => expect(squareName(squares[i]!)[0]).toBe(column));
      rows.forEach((row, i) => expect(squareName(squares[i * BOARD_SIZE]!).slice(1)).toBe(row));
    }
    expect(coordinateLabels('white', 'algebraic').columns[0]).toBe('a');
  });

  describe("the balloon of a tower's pieces", () => {
    const size = { width: 4, height: 2.4 };
    const at = (column: number, row: number, capture = false) => ({ column, row, capture });
    const hides = ({ x, y }: { x: number; y: number }, { column, row }: { column: number; row: number }) =>
      x < column + 1 && x + size.width > column && y < row + 1 && y + size.height > row;

    it('opens beside the square, towards the middle of the board', () => {
      expect(balloonPlace({ column: 2, row: 3 }, size, [])).toEqual({ x: 3.1, y: 3 });
      expect(balloonPlace({ column: 6, row: 3 }, size, [])).toEqual({ x: expect.closeTo(1.9), y: 3 });
      expect(balloonPlace({ column: 6, row: 3 }, size, [at(6, 2), at(7, 3)])).toEqual({ x: expect.closeTo(1.9), y: 3 });
    });

    it('moves away from the squares the piece can go to, and stays on the board', () => {
      // A player's game: White's General on 3-7 could take on 4-7 or go to 4-8, both under the balloon.
      const destinations = [at(5, 6, true), at(5, 7)];
      const place = balloonPlace({ column: 6, row: 6 }, size, destinations);
      for (const cell of [...destinations, { column: 6, row: 6 }]) expect(hides(place, cell)).toBe(false);
      expect(place.x).toBeGreaterThanOrEqual(0);
      expect(place.x + size.width).toBeLessThanOrEqual(BOARD_SIZE);
      expect(place.y + size.height).toBeLessThanOrEqual(BOARD_SIZE);
    });

    it('hides as few of them as it can when they are everywhere, and captures last', () => {
      const tower = { column: 4, row: 4 };
      const everywhere = Array.from({ length: 81 }, (_, i) => at(i % 9, Math.floor(i / 9), i % 9 < 4)).filter((cell) => cell.column !== 4 || cell.row !== 4);
      const place = balloonPlace(tower, size, everywhere);
      expect(hides(place, tower)).toBe(false);
      expect(everywhere.some((cell) => cell.capture && hides(place, cell))).toBe(false);
    });
  });
});
