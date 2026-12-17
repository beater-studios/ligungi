// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameSummary } from '@ligungi/protocol';

const KEY = 'ligungi.playing';

/** A game in progress, as far as the fair play rule needs it (`evaluationBlocked`). */
export type GameInProgress = Pick<GameSummary, 'status' | 'timeControl' | 'fen'>;

/**
 * Leaves in the browser where the player's games without a clock stand, so the computer keeps off them without a
 * connection too. A game with a clock is left out: it does not wait for the player to come back online.
 */
export const rememberPlaying = (playing: readonly GameInProgress[]): void => {
  const fens = playing.filter((game) => game.status === 'started' && game.timeControl === null).map((game) => game.fen);
  try {
    if (fens.length) localStorage.setItem(KEY, JSON.stringify(fens));
    else localStorage.removeItem(KEY);
  } catch {}
};

/** The games last remembered, for when the server cannot say which are in progress. */
export const rememberedPlaying = (): readonly GameInProgress[] => {
  try {
    const fens: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(fens)) return [];
    return fens.filter((fen): fen is string => typeof fen === 'string').map((fen) => ({ status: 'started', timeControl: null, fen }));
  } catch {
    return [];
  }
};
