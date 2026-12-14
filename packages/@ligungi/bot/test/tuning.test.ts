// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Game, initialPosition, type Position } from '@ligungi/engine';
import { DEFAULT_WEIGHTS, Searcher, chooseMove, evaluateForSideToMove, type EvalWeights } from '../src/index.ts';
import { features, fromVector, linearEval, matchStats, playDraft, playGame, toVector, tune, type Sample } from '../src/tuning.ts';

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};

/** Play positions from random games, so they hold towers, pieces in hand and both colors to move. */
const positions = (count: number): Position[] => {
  const found: Position[] = [];
  for (let seed = 1; found.length < count; seed++) {
    const random = seeded(seed);
    const game = new Game(initialPosition('advanced'));
    for (let ply = 0; ply < 160 && !game.outcome; ply++) {
      if (game.position.phase === 'play' && ply % 7 === 0) found.push(game.position);
      game.play(chooseMove(game.position, 1, { random }));
    }
  }
  return found.slice(0, count);
};

const OTHER: EvalWeights = {
  value: { ...DEFAULT_WEIGHTS.value, general: 950, soldier: 100, tactician: 380 },
  height: 0.2,
  advance: 6,
  hand: { ...DEFAULT_WEIGHTS.hand, general: 700, lieutenant: 500, soldier: 90 },
  frontier: 12,
  stepping: -7,
  escapes: 30,
  zone: -40,
  mobility: 12,
};

describe('tuning', () => {
  const sample = positions(60);

  it('evaluates from features exactly as the search does', () => {
    for (const weights of [DEFAULT_WEIGHTS, OTHER]) {
      for (const position of sample) {
        expect(linearEval(features(position), toVector(weights))).toBeCloseTo(evaluateForSideToMove(position, weights), 6);
      }
    }
  });

  it('round-trips the weights through the parameter vector', () => {
    expect(fromVector(toVector(OTHER))).toEqual(OTHER);
  });

  it('moves the weights toward the ones that produced the results', () => {
    // Results drawn from the odds of other weights: tuning from the defaults has to bring the loss down.
    const random = seeded(11);
    const target = toVector(OTHER);
    const make = (list: readonly Position[]): Sample[] =>
      list.map((position) => {
        const f = features(position);
        const p = 1 / (1 + 10 ** (-linearEval(f, target) / 400));
        return { features: f, result: random() < p ? 1 : 0 };
      });
    const repeat = (times: number) => Array.from({ length: times }, () => sample).flat();
    const result = tune(make(repeat(5)), make(repeat(2)), DEFAULT_WEIGHTS, { epochs: 200, rate: 0.01, patience: 50 });
    expect(result.end.train).toBeLessThan(result.start.train);
    expect(result.end.valid).toBeLessThanOrEqual(result.start.valid);
  });

  it('stops a search at the node budget and plays the same move again with the same seed', () => {
    const position = sample[10]!;
    const limits = { timeMs: Number.POSITIVE_INFINITY, maxDepth: 12, maxNodes: 3000 };
    const first = new Searcher(limits, seeded(3)).choose(position);
    const again = new Searcher(limits, seeded(3)).choose(position);
    expect(first.nodes).toBeLessThanOrEqual(3000);
    expect(again.move).toEqual(first.move);
  });

  it('leaves the node budget to choose, so the analysis tools of the same searcher still finish', () => {
    const searcher = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 12, maxNodes: 10 }, seeded(4));
    expect(searcher.analyse(sample[3]!, 1).length).toBeGreaterThan(1);
    expect(Number.isFinite(searcher.quiescence(sample[3]!))).toBe(true);
  });

  it('plays a game between two players from a drafted position', () => {
    const start = playDraft(initialPosition('advanced'), seeded(5));
    expect(start.phase).toBe('play');
    const player = { weights: DEFAULT_WEIGHTS, limits: { timeMs: Number.POSITIVE_INFINITY, maxDepth: 2, maxNodes: 300 } };
    const game = playGame(start, { white: player, black: player }, seeded(6), 40);
    expect(game.positions[0]).toBe(start);
    expect(game.positions.length).toBeGreaterThan(0);
    expect(game.positions.length).toBeLessThanOrEqual(40);
    if (game.capped) expect(game.winner).toBeNull();
  });

  it('accepts a candidate only when the whole interval is above an even score', () => {
    const even = matchStats(Array.from({ length: 50 }, (_, i) => ({ first: i % 2, second: i % 4 < 2 ? 0.5 : 1 - (i % 2) })));
    expect(even.score).toBe(0.5);
    expect(even.low).toBeLessThan(0.5);
    const better = matchStats(Array.from({ length: 50 }, (_, i) => ({ first: 1, second: i % 3 === 0 ? 0 : 0.5 })));
    expect(better.low).toBeGreaterThan(0.5);
    expect(better.elo).toBeGreaterThan(0);
    expect(better.wins + better.draws + better.losses).toBe(100);
  });
});
