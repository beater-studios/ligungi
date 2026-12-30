// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  COLORS,
  Game,
  MODES,
  MODE_RULES,
  ROLES,
  ROLE_INFO,
  hasLegalMove,
  findLegalMove,
  isLegalMove,
  initialPosition,
  isMarshalAttacked,
  legalMoves,
  material,
  moveToString,
  opposite,
  parseFen,
  pseudoLegalMoves,
  toFen,
  type Move,
  type Position,
} from '../src/index.ts';

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};

const checkInvariants = (position: Position) => {
  const counts = material(position);
  for (const color of COLORS) {
    for (const role of ROLES) expect(counts[color][role]).toBeLessThanOrEqual(ROLE_INFO[role].count);
  }
  for (const tower of position.board) {
    expect(tower.length).toBeLessThanOrEqual(MODE_RULES[position.mode].maxHeight);
    tower.slice(0, -1).forEach((piece) => expect(piece.role).not.toBe('marshal'));
  }
  if (position.phase === 'play') {
    expect(isMarshalAttacked(position, opposite(position.turn))).toBe(false);
    for (const color of COLORS) expect(counts[color].marshal).toBe(1);
  }
  expect(parseFen(toFen(position))).toEqual(position);
  // The early stop gives the answer of the full list, in every position a game reaches.
  expect(hasLegalMove(position)).toBe(legalMoves(position).length > 0);
  // One move looked for alone is found, or not, as in the full list: written as a move of this position or of none.
  const legal = new Map(legalMoves(position).map((move) => [moveToString(move), move]));
  const written = pseudoLegalMoves(position).filter((_, i) => i % 13 === 0);
  const others: Move[] = [{ kind: 'done' }, { kind: 'move', from: 40, to: 41, action: 'move' }, { kind: 'drop', role: 'soldier', to: 40, done: true }];
  for (const move of [...written, ...others]) {
    expect(findLegalMove(position, move)).toEqual(legal.get(moveToString(move)));
    expect(isLegalMove(position, move)).toBe(legal.has(moveToString(move)));
  }
};

describe('random games', () => {
  for (const mode of MODES) {
    it(`keeps every invariant in ${mode} games`, () => {
      const random = seeded(MODES.indexOf(mode) + 1);
      for (let g = 0; g < 4; g++) {
        const game = new Game(initialPosition(mode));
        for (let ply = 0; ply < 160 && !game.outcome; ply++) {
          const moves = game.legalMoves();
          const done = moves.find((m) => m.kind === 'done');
          const pick = done && random() < 0.08 ? done : moves[Math.floor(random() * moves.length)]!;
          game.play(pick);
          checkInvariants(game.position);
        }
      }
    }, 30_000); // dozens of full random games: slow by nature on a busy machine
  }
});
