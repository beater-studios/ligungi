// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Game, initialPosition, parseMove, type Color, type Mode, type Move, type Position } from '@ligungi/engine';

export interface Replay {
  readonly game: Game;
  /** `positions[i]` is the position before move `i`; the last one is the current position. */
  readonly positions: readonly Position[];
  readonly moves: readonly Move[];
}

export const replayFrom = (start: Position, moves: readonly (Move | string)[]): Replay => {
  const game = new Game(start);
  for (const entry of moves) {
    const move = typeof entry === 'string' ? parseMove(entry) : entry;
    if (!move) break;
    try {
      game.play(move);
    } catch {
      break;
    }
  }
  return { game, positions: game.positions, moves: game.moves };
};

/** Replays a game of the site from its mode's start, with its draft options (`GameView.freeDraft`, `doneWithLast`). */
export const replayGame = (
  mode: Mode,
  firstPlayer: Color,
  options: { readonly freeDraft: boolean; readonly doneWithLast: boolean },
  moves: readonly string[],
): Replay => replayFrom(initialPosition(mode, firstPlayer, options), moves);
