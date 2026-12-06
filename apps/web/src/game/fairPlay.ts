// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseFen, repetitionKey, type Position } from '@ligungi/engine';
import type { GameSummary } from '@ligungi/protocol';

const sameKey = (position: Position): string => `${position.mode} ${position.phase} ${repetitionKey(position)}`;

/**
 * Whether `position` is where one of the player's rated games in progress stands now: the computer must not play it
 * for them.
 */
export const isRatedGameInProgress = (position: Position, playing: readonly GameSummary[]): boolean => {
  const key = sameKey(position);
  return playing.some((game) => {
    if (!game.rated || game.status !== 'started') return false;
    try {
      return sameKey(parseFen(game.fen)) === key;
    } catch {
      return false;
    }
  });
};
