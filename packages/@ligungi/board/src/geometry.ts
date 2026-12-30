// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOARD_SIZE, squareAt, squareName, type Color, type Square } from '@ligungi/engine';

/** `rulebook`: numbers for columns and rows, as in the official rules. `algebraic`: the machine notation's `a1` to `i9`. */
export type CoordinateStyle = 'rulebook' | 'algebraic';

/** Squares in visual order: left to right, top to bottom, for the given orientation. */
export const visualSquares = (orientation: Color): Square[] => {
  const squares: Square[] = [];
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let column = 0; column < BOARD_SIZE; column++) {
      squares.push(orientation === 'white' ? squareAt(column, BOARD_SIZE - 1 - row) : squareAt(BOARD_SIZE - 1 - column, row));
    }
  }
  return squares;
};

/** Coordinate labels along the top (columns) and the right side (rows), left to right and top to bottom. */
export const coordinateLabels = (orientation: Color, style: CoordinateStyle = 'rulebook'): { columns: string[]; rows: string[] } => {
  if (style === 'algebraic') {
    // Read from the square names themselves, so the labels always match the moves written in that notation.
    const squares = visualSquares(orientation);
    return {
      columns: squares.slice(0, BOARD_SIZE).map((square) => squareName(square)[0]!),
      rows: Array.from({ length: BOARD_SIZE }, (_, row) => squareName(squares[row * BOARD_SIZE]!).slice(1)),
    };
  }
  const descending = Array.from({ length: BOARD_SIZE }, (_, i) => String(BOARD_SIZE - i));
  const ascending = [...descending].reverse();
  return orientation === 'white' ? { columns: descending, rows: ascending } : { columns: ascending, rows: descending };
};

/** A square as the viewer sees it: its column from the left and its row from the top. */
export interface Cell {
  readonly column: number;
  readonly row: number;
}

/** The space between the balloon and the square it is next to, in squares. */
const BALLOON_GAP = 0.1;

/**
 * Where the balloon of a tower goes, in squares from the board's top left corner: beside its square, unless that hides
 * squares the tower's piece can move to (`destinations`). Then it goes to the nearest place on the board that hides
 * none or, when there is none, the fewest, captures last of all.
 */
export const balloonPlace = (
  tower: Cell,
  size: { readonly width: number; readonly height: number },
  destinations: readonly (Cell & { readonly capture: boolean })[],
): { readonly x: number; readonly y: number } => {
  const beside = { x: tower.column >= 5 ? tower.column - BALLOON_GAP - size.width : tower.column + 1 + BALLOON_GAP, y: tower.row };
  const hides = (x: number, y: number, { column, row }: Cell) => x < column + 1 && x + size.width > column && y < row + 1 && y + size.height > row;
  const hidden = (x: number, y: number) => destinations.filter((cell) => hides(x, y, cell));
  if (hidden(beside.x, beside.y).length === 0) return beside;
  let best = beside;
  let least = Infinity;
  for (let column = 0; column < BOARD_SIZE; column++) {
    for (let row = 0; row < BOARD_SIZE; row++) {
      for (const x of [column + BALLOON_GAP, column + 1 - BALLOON_GAP - size.width]) {
        for (const y of [row + BALLOON_GAP, row + 1 - BALLOON_GAP - size.height]) {
          if (x < 0 || y < 0 || x + size.width > BOARD_SIZE || y + size.height > BOARD_SIZE || hides(x, y, tower)) continue;
          const under = hidden(x, y);
          const away = Math.hypot(x + size.width / 2 - tower.column - 0.5, y + size.height / 2 - tower.row - 0.5);
          const cost = under.filter((cell) => cell.capture).length * 10_000 + under.length * 100 + away;
          if (cost < least) {
            least = cost;
            best = { x, y };
          }
        }
      }
    }
  }
  return best;
};
