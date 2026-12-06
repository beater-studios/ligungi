// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseMove, type Move } from '@ligungi/engine';
import { act } from 'preact/test-utils';

/**
 * A stand-in for the board, for tests where the player moves or draws on it. The real board refuses presses a script
 * makes (fair play), and every event in jsdom is one. A test file puts it in place with
 *
 *   vi.mock('../../src/components/BoardView.tsx', async (importOriginal) =>
 *     (await import('../support/board.ts')).stubBoardView(await importOriginal()));
 *
 * and then moves with `playOnBoard('d1d2')` or draws with `board.onDraw`. Do not import `site.tsx` here: the site imports
 * the board, so this module must load before it.
 */

export type Drawn = { readonly kind: 'arrow'; readonly from: number; readonly to: number } | { readonly kind: 'square'; readonly square: number };

/** What the page last gave the board: who may move, which side is at the bottom, and where the moves and drawings go. */
export const board = {
  onMove: null as ((move: Move) => void) | null,
  onDraw: null as ((shape: Drawn) => void) | null,
  movable: null as string | null,
  orientation: null as string | null,
};

interface Props {
  readonly onMove?: (move: Move) => void;
  readonly onDraw?: ((shape: Drawn) => void) | null;
  readonly movableColor?: string | null;
  readonly orientation?: string;
}

export const stubBoardView = async <M extends object>(actual: M) => {
  const { h } = await import('preact');
  return {
    ...actual,
    BoardView: (props: Props) => {
      board.onMove = props.onMove ?? null;
      board.onDraw = props.onDraw ?? null;
      board.movable = props.movableColor ?? null;
      board.orientation = props.orientation ?? null;
      return h('div', { class: 'test-board' });
    },
  };
};

/** Plays `text` (machine notation) on the board, as the player would, and lets the page react. */
export const playOnBoard = async (text: string): Promise<void> => {
  const move = parseMove(text);
  if (!move || !board.onMove) throw new Error(`The board takes no move now (${text})`);
  const onMove = board.onMove;
  await act(() => onMove(move));
  const { settle } = await import('./site.tsx');
  await settle();
};

/** Draws `shape` on the board, as the author of a study would. */
export const drawOnBoard = async (shape: Drawn): Promise<void> => {
  if (!board.onDraw) throw new Error('The board takes no drawing now');
  const onDraw = board.onDraw;
  await act(() => onDraw(shape));
  const { settle } = await import('./site.tsx');
  await settle();
};
