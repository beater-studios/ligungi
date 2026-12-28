// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, parseMove, toFen, type Move, type Position } from '@ligungi/engine';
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

export type Drawn =
  | { readonly kind: 'arrow'; readonly from: number; readonly to: number; readonly color?: string }
  | { readonly kind: 'square'; readonly square: number; readonly color?: string };

/**
 * What the page last gave the board: who may move, which side is at the bottom, where the moves and drawings go, the
 * drawings shown, whether taps draw, the position as a FEN, and the moves and premoves offered and the premove queued
 * (machine notation).
 */
export const board = {
  onMove: null as ((move: Move) => void) | null,
  onDraw: null as ((shape: Drawn) => void) | null,
  onErase: null as (() => void) | null,
  shapes: [] as readonly Drawn[],
  drawMode: false,
  movable: null as string | null,
  orientation: null as string | null,
  fen: null as string | null,
  onPremove: null as ((move: Move | null) => void) | null,
  moves: [] as readonly string[],
  premoves: [] as readonly string[],
  premove: null as string | null,
};

interface Props {
  readonly onMove?: (move: Move) => void;
  readonly onDraw?: ((shape: Drawn) => void) | null;
  readonly onErase?: (() => void) | null;
  readonly shapes?: readonly Drawn[];
  readonly drawMode?: boolean;
  readonly movableColor?: string | null;
  readonly orientation?: string;
  readonly position?: Position;
  readonly onPremove?: ((move: Move | null) => void) | null;
  readonly moves?: readonly Move[];
  readonly premoveMoves?: readonly Move[];
  readonly premove?: Move | null;
}

export const stubBoardView = async <M extends object>(actual: M) => {
  const { h } = await import('preact');
  return {
    ...actual,
    BoardView: (props: Props) => {
      board.onMove = props.onMove ?? null;
      board.onDraw = props.onDraw ?? null;
      board.onErase = props.onErase ?? null;
      board.shapes = props.shapes ?? [];
      board.drawMode = props.drawMode ?? false;
      board.movable = props.movableColor ?? null;
      board.orientation = props.orientation ?? null;
      board.fen = props.position ? toFen(props.position) : null;
      board.onPremove = props.onPremove ?? null;
      board.moves = (props.moves ?? []).map(moveToString);
      board.premoves = (props.premoveMoves ?? []).map(moveToString);
      board.premove = props.premove ? moveToString(props.premove) : null;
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

/** Queues `text` (machine notation) as a premove, one of those the page offers, or cancels the one queued with null. */
export const premoveOnBoard = async (text: string | null): Promise<void> => {
  const move = text === null ? null : parseMove(text);
  if (move === undefined || !board.onPremove || (text !== null && !board.premoves.includes(text)))
    throw new Error(`The board takes no such premove now (${text})`);
  const onPremove = board.onPremove;
  await act(() => onPremove(move));
  const { settle } = await import('./site.tsx');
  await settle();
};

/** Draws `shape` on the board, as a player (or the author of a study) would. */
export const drawOnBoard = async (shape: Drawn): Promise<void> => {
  if (!board.onDraw) throw new Error('The board takes no drawing now');
  const onDraw = board.onDraw;
  await act(() => onDraw(shape));
  const { settle } = await import('./site.tsx');
  await settle();
};

/** Presses the board with the main button, which erases the drawings (the press itself is not played here). */
export const pressBoard = async (): Promise<void> => {
  const onErase = board.onErase;
  if (onErase && board.shapes.length > 0 && !board.drawMode) await act(() => onErase());
  const { settle } = await import('./site.tsx');
  await settle();
};
