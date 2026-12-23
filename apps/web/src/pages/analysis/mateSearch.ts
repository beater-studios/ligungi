// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isForcedMate, longestDefense, mateSolutions, matesWithin } from '@ligungi/bot';
import { applyMove, handSize, type Move, type Position } from '@ligungi/engine';

/** A forced mate for the side to move: its length in that side's moves, and the line with the longest defense. */
export interface FoundMate {
  readonly moves: number;
  readonly line: readonly Move[];
}

/** Every piece in hand adds dozens of drops to each ply, so the search goes less deep the fuller the hands are. */
const depthFor = ({ hands }: Position): number => {
  const held = handSize(hands.white) + handSize(hands.black);
  return held <= 4 ? 3 : held <= 10 ? 2 : 1;
};

/**
 * The shortest forced mate by checks from here, if there is one within reach (`depth` moves, by default less the fuller
 * the hands are). Takes from milliseconds to seconds.
 */
export const findMate = (position: Position, depth = depthFor(position)): FoundMate | null => {
  if (position.phase !== 'play') return null;
  for (let moves = 1; moves <= depth; moves++) {
    if (!matesWithin(position, moves)) continue;
    const line: Move[] = [];
    let at = position;
    for (let left = moves; left > 0; left--) {
      const attack = mateSolutions(at, left)[0];
      if (!attack) break;
      line.push(attack);
      at = applyMove(at, attack);
      const defense = left > 1 && !isForcedMate(at, 0) ? longestDefense(at, left - 1) : null;
      if (!defense) break;
      line.push(defense);
      at = applyMove(at, defense);
    }
    return { moves, line };
  }
  return null;
};
