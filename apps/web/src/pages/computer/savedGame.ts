// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LEVEL_NAMES, type LevelName } from '@komugi-ai/engine';
import { BOT_LEVELS, type BotLevel } from '@ligungi/bot';
import { MODES, parseFen, parseMove, type Color, type Mode } from '@ligungi/engine';
import { localJson } from '../../syncedProgress.ts';
import type { Opponent } from './computerOptions.ts';

/** A game against the computer that is not over, kept in the browser so it can go on after the page is closed or an Arena. */
export interface SavedGame {
  /** The set-up position it started from; `null` from the mode's start. */
  readonly fen: string | null;
  readonly mode: Mode;
  readonly freeDraft: boolean;
  readonly moves: readonly string[];
  readonly me: Color;
  readonly rival: Opponent;
  readonly level: BotLevel;
  readonly strength: LevelName;
  /** The player's clock: the time left, and the index of its preset. */
  readonly clock: { readonly preset: number; readonly left: number } | null;
}

const store = localJson('ligungi.computerGame');

/** The game kept, or `null` when there is none or what is there cannot be played. */
export const readSavedGame = (): SavedGame | null => {
  const value = store.read() as Partial<SavedGame> | null | undefined;
  if (typeof value !== 'object' || value === null) return null;
  const { fen, mode, freeDraft, moves, me, rival, level, strength, clock } = value;
  if (fen !== null) {
    try {
      parseFen(fen as string);
    } catch {
      return null;
    }
  }
  if (!MODES.includes(mode as Mode) || typeof freeDraft !== 'boolean' || (me !== 'white' && me !== 'black')) return null;
  if (!Array.isArray(moves) || moves.length === 0 || !moves.every((move) => typeof move === 'string' && parseMove(move))) return null;
  if ((rival !== 'builtin' && rival !== 'komugi') || !BOT_LEVELS.includes(level as BotLevel) || !LEVEL_NAMES.includes(strength as LevelName)) return null;
  if (clock !== null && (typeof clock?.preset !== 'number' || typeof clock.left !== 'number')) return null;
  return value as SavedGame;
};

export const saveGame = (game: SavedGame): void => store.write(game);
export const forgetSavedGame = (): void => store.write(null);
