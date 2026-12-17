// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PieceVisibility } from '@ligungi/board';
import { isMarshalAttacked, type Color, type Position } from '@ligungi/engine';
import { prefs } from './prefs.ts';
import { useStore } from '../core/store.ts';

/**
 * How far the memory training may hide the pieces of a board: not at all (rated games), up to invisible (the player's
 * casual games, the computer and analysis), or only down to their color, where the player comes upon a position they did
 * not follow from the start (puzzles, practice, studies and games they watch).
 */
export type Training = boolean | 'color';

export interface HiddenPieces {
  readonly visibility: PieceVisibility;
  /** Hovering a square shows its top piece. */
  readonly peek: boolean;
  /** Nothing on the page may tell what the pieces on the board are. */
  readonly secret: boolean;
}

/** The training preference, as it applies to one board. */
export const useHiddenPieces = (training: Training): HiddenPieces => {
  const { pieceVisibility, peekPieces } = useStore(prefs);
  const visibility = !training ? 'shown' : training === 'color' && pieceVisibility === 'invisible' ? 'color' : pieceVisibility;
  const hidden = visibility !== 'shown';
  return { visibility, peek: hidden && peekPieces, secret: hidden && !peekPieces };
};

/** The side in check, to say it in words on an invisible board: marking the Marshal's square would give it away. */
export const useWordedCheck = (position: Position | undefined, training: Training): Color | null => {
  const { visibility } = useHiddenPieces(training);
  return visibility === 'invisible' && position?.phase === 'play' && isMarshalAttacked(position, position.turn) ? position.turn : null;
};
