// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color, Move, Position, Role, Square } from '@ligungi/engine';
import type { CoordinateStyle } from './geometry.ts';
import type { PieceStyle } from './glyph.ts';
import type { Labels, PieceNames } from './labels.ts';

/** How the board shows the pieces under the top of each tower (see `Config.towerContents`). */
export const TOWER_CONTENTS = ['none', 'stack', 'corners'] as const;
export type TowerContents = (typeof TOWER_CONTENTS)[number];

/** What the board tells of the pieces on it: everything, only their color, or nothing (see `Config.pieceVisibility`). */
export const PIECE_VISIBILITIES = ['shown', 'color', 'invisible'] as const;
export type PieceVisibility = (typeof PIECE_VISIBILITIES)[number];

export type Selection = { readonly kind: 'square'; readonly square: Square } | { readonly kind: 'hand'; readonly color: Color; readonly role: Role };

/** A drawing over the board. `color` names a brush of the stylesheet (`green`, `red`, `blue` or `orange`). */
export type Shape =
  | { readonly kind: 'arrow'; readonly from: Square; readonly to: Square; readonly color: string }
  | { readonly kind: 'square'; readonly square: Square; readonly color: string };

export interface Config {
  /** Position to display. */
  position: Position;
  /** Color shown at the bottom. */
  orientation: Color;
  /** Which side the user may move, only on its turn. */
  movableColor: Color | 'both' | null;
  /** Legal moves for the side to move, usually `legalMoves(position)` or `game.legalMoves()`. */
  moves: readonly Move[];
  lastMove: Move | null;
  coordinates: boolean;
  /** Numbers as in the rulebook, or the letters and numbers of the machine notation. */
  coordinateStyle: CoordinateStyle;
  pieceNames: PieceNames;
  /** Marks around each piece showing how it moves at tier 1 (the beginner aid). */
  moveGuides: boolean;
  /** What each piece shows: kanji, an icon, the icon as outlines or letters (see `PieceStyle`). */
  pieceStyle: PieceStyle;
  /**
   * The pieces under the top one, in place of the tower's height: `stack` piles them in the bottom right corner, the
   * base below and the next tier in front of it; `corners` puts the base in the bottom right corner and the tier just
   * under the top in the top right one.
   */
  towerContents: TowerContents;
  /**
   * Memory training: `color` shows only the color of the pieces on the board and the height of the towers, `invisible`
   * shows an empty board with the last move. The hands always show their pieces, to pick one to drop.
   */
  pieceVisibility: PieceVisibility;
  /** With hidden pieces, hovering a square shows its top piece. */
  peekPieces: boolean;
  labels: Partial<Labels>;
  /** Called after the user picks a move. The board already shows the resulting position. */
  onMove: ((move: Move) => void) | null;
  /**
   * Moves the user may queue while waiting for the opponent, usually the legal moves of the
   * position with the turn handed to the user. Only used when `movableColor` is a single color.
   */
  premoveMoves: readonly Move[];
  /** Queued premove to highlight. */
  premove: Move | null;
  /** Called when the user queues (move) or cancels (null) a premove. */
  onPremove: ((move: Move | null) => void) | null;
  /** Animates moves that arrive through `set` and moves made by clicking. */
  animation: boolean;
  /**
   * Render the hands into these elements instead of above and below the board, e.g. the pocket
   * areas of a page layout. Only read when the board is created.
   */
  handElements: { readonly top: HTMLElement; readonly bottom: HTMLElement } | null;
  /** Shows the floating tower panel next to hovered towers. */
  inspector: boolean;
  /**
   * The floating panel also shows the tower of the selected piece, not only of a tower that cannot be moved: on a
   * touch screen, where nothing is hovered, tapping an own tower selects it.
   */
  inspectSelection: boolean;
  /**
   * Called with the square whose tower the user is looking at (hovered, tapped or selected), or
   * null. Lets the page show the tower in a fixed panel instead of the floating one.
   */
  onInspect: ((square: Square | null) => void) | null;
  /** Marks the squares a hovered piece (of either side) could reach. */
  hoverReach: boolean;
  /** Squares marked with a star, such as the goals of a lesson. */
  targets: readonly Square[];
  /** Arrows and painted squares to show. */
  shapes: readonly Shape[];
  /**
   * Lets the user draw: dragging with the right button from one square to another makes an arrow, a right click
   * paints the square. The board only reports the gesture; the page decides what it adds or erases.
   */
  onDraw: ((shape: Shape) => void) | null;
  /**
   * Brush of the shapes the user draws. Holding Shift, Alt or both while drawing with the right button picks red,
   * blue or orange instead, as on lichess.
   */
  drawColor: string;
  /** A press with the main button on a board that shows shapes: the page may erase them (as lichess does). */
  onErase: (() => void) | null;
  /**
   * Taps draw instead of moving pieces, for touch screens: a tap picks the start square, a tap on another square
   * makes an arrow and a second tap on the same square paints it.
   */
  drawMode: boolean;
  /**
   * Ignores presses that a script made rather than the user (`event.isTrusted` false), such as a browser extension
   * playing by clicking the board from JavaScript. Assistive technology produces trusted events, and typed moves never
   * go through the board, so neither is affected.
   */
  trustedInput: boolean;
  /** Called for each press `trustedInput` ignored, so the page can count them (the fair play signals of a rated game). */
  onUntrusted: (() => void) | null;
}

export interface Api {
  set(config: Partial<Config>): void;
  toggleOrientation(): void;
  /** Clears the selection and closes any open chooser. */
  cancel(): void;
  readonly selection: Selection | null;
  destroy(): void;
}
