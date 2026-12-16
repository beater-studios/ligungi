// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseFen, repetitionKey, type Position } from '@ligungi/engine';
import type { GameSummary } from '@ligungi/protocol';

/** Why the computer may not judge a line for a player: a rated game being played live, or a correspondence one the line goes through. */
export type EvaluationBlock = 'live' | 'correspondence';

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

/**
 * Whether the computer may judge the line on an analysis board, whose `positions` lead from its start to the position
 * shown. While the player has a rated game with a clock, nothing is judged: a line one move away from the game would
 * help as much as the game's own position. A correspondence game lasts weeks, so only the lines that go through where it
 * stands now are left out.
 */
export const evaluationBlocked = (positions: readonly Position[], playing: readonly GameSummary[]): EvaluationBlock | null => {
  const rated = playing.filter((game) => game.rated && game.status === 'started');
  if (rated.some((game) => game.daysPerMove === null)) return 'live';
  return positions.some((position) => isRatedGameInProgress(position, rated)) ? 'correspondence' : null;
};
