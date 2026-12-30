// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  AFTER_DRAFT,
  COLORS,
  Game,
  positionOptionsOf,
  optionTags,
  MODES,
  applyMove,
  initialPosition,
  material,
  moveToRulebook,
  moveToString,
  parseGameRecord,
  parseMove,
  toFen,
  type Move,
  type Position,
} from '../src/index.ts';

/** A random game: each pick chooses among the legal moves, so fast-check can shrink a failure down to a short game. */
const games = fc.record({
  mode: fc.constantFrom(...MODES),
  firstPlayer: fc.constantFrom(...COLORS),
  freeDraft: fc.boolean(),
  doneWithLast: fc.boolean(),
  fullDraft: fc.boolean(),
  afterDraft: fc.constantFrom(...AFTER_DRAFT),
  partialBetrayal: fc.boolean(),
  picks: fc.array(fc.nat(), { maxLength: 80 }),
});

type Setup = typeof games extends fc.Arbitrary<infer T> ? T : never;

/** The start of a random game, with its draft options (which the modes with a fixed setup drop). */
const start = ({ mode, firstPlayer, freeDraft, doneWithLast, fullDraft, afterDraft, partialBetrayal }: Setup) =>
  initialPosition(mode, firstPlayer, { freeDraft, doneWithLast, fullDraft, afterDraft, partialBetrayal });

const play = (setup: Setup) => {
  const { picks } = setup;
  const game = new Game(start(setup));
  const steps: { before: Position; move: Move }[] = [];
  for (const pick of picks) {
    if (game.outcome) break;
    const moves = game.legalMoves();
    const move = moves[pick % moves.length]!;
    steps.push({ before: game.position, move });
    game.play(move);
  }
  return { game, steps };
};

const pieces = (position: Position): number => COLORS.reduce((sum, color) => sum + Object.values(material(position)[color]).reduce((a, b) => a + b, 0), 0);

// Each run plays a whole random game, so a few dozen runs per property keep the suite fast. fast-check prints the seed
// and the shrunk game of any failure, which `{ seed, path }` replays.
const RUNS = { numRuns: 40 };
const TIMEOUT = 60_000;

describe('properties of random games', () => {
  it(
    'reads back every move from its notation',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          const { game, steps } = play(setup);
          for (const { move } of steps) expect(parseMove(moveToString(move))).toEqual(move);
          for (const move of game.legalMoves()) expect(parseMove(moveToString(move))).toEqual(move);
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );

  it(
    'is the same game when its moves are given already checked',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          const { game } = play(setup);
          const again = new Game(start(setup), game.moves);
          expect(again.positions).toEqual(game.positions);
          expect(again.moves).toEqual(game.moves);
          expect(again.outcome).toEqual(game.outcome);
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );

  // The export of apps/server/src/game-export.ts: tag pairs, then one numbered move per line, rulebook then machine notation.
  const exported = (setup: Setup, moves: readonly Move[], machine: boolean): string => {
    const tags = [
      `[Mode "${setup.mode}"]`,
      `[FirstPlayer "${setup.firstPlayer}"]`,
      ...optionTags(positionOptionsOf(start(setup))).map(([name, value]) => `[${name} "${value}"]`),
      '',
    ];
    const replay = new Game(start(setup));
    const lines = moves.map((move, index) => {
      const line = `${index + 1}. ${moveToRulebook(replay.position, move)}${machine ? ` {${moveToString(move)}}` : ''}`;
      replay.play(move);
      return line;
    });
    return [...tags, ...lines].join('\n');
  };

  it(
    'replays a game from its export',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          const { game } = play(setup);
          const record = parseGameRecord(exported(setup, game.moves, true));
          expect(record).not.toHaveProperty('kind');
          if ('kind' in record) return;
          expect(record.moves).toEqual(game.moves);
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );

  it(
    'replays a game from the rulebook notation alone, or reports the move two pieces could make',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          const { game } = play(setup);
          const record = parseGameRecord(exported(setup, game.moves, false));
          // The rulebook notation names no starting square, so the only refusal it may cause is an ambiguous move.
          if ('kind' in record) expect(record.kind).toBe('ambiguous');
          else expect(record.moves).toEqual(game.moves);
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );

  it(
    'never changes the position a move is applied to, and always gives the same result',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          for (const { before, move } of play(setup).steps) {
            const fen = toFen(before);
            const next = toFen(applyMove(before, move));
            expect(toFen(before)).toBe(fen);
            expect(toFen(applyMove(before, move))).toBe(next);
          }
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );

  it(
    'never adds pieces: captures remove them, the draft and drops only move them',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          const { game, steps } = play(setup);
          const counts = [...steps.map(({ before }) => pieces(before)), pieces(game.position)];
          counts.slice(1).forEach((count, i) => expect(count).toBeLessThanOrEqual(counts[i]!));
          for (const { before, move } of steps) {
            if (before.phase === 'draft') expect(pieces(applyMove(before, move))).toBe(pieces(before));
          }
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );

  it(
    'always offers a move while the game is not over',
    () => {
      fc.assert(
        fc.property(games, (setup) => {
          const { game } = play(setup);
          if (!game.outcome) expect(game.legalMoves().length).toBeGreaterThan(0);
        }),
        RUNS,
      );
    },
    TIMEOUT,
  );
});
