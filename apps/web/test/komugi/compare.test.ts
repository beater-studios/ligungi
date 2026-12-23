// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { legalMoves } from '@ligungi/engine';
import { describe, expect, it } from 'vitest';
import { replayGame } from '../../src/game/replay.ts';
import type { Chances, RootValue } from '../../src/komugi/analyst.ts';
import {
  addSummaries,
  COMPARE_MIN_VISITS,
  COMPARE_PLAYOUTS,
  comparePlan,
  compareRates,
  EMPTY_SUMMARY,
  judgeMove,
  komugiChoice,
  packCheck,
  summarize,
  UNUSUAL,
  unpackCheck,
  unusualOf,
  type CompareSummary,
  type MoveCheck,
} from '../../src/komugi/compare.ts';

/** A game from the Advanced start: the rulebook draft, then the play phase from move 50, with a forced reply at move 63 (Black's only legal move). */
const GAME = [
  ...['M*g3', 'M*a7', 'C*f2', 'Y*i9', 'S*c1', 'F*d9', 'F*d3', 'S*b7', 'L*c3', 'F*h7', 'Y*d3', 'S*h7', 'P*e2', 'J*g8', 'F*h3', 'A*d9'],
  ...['J*c1', 'G*a9', 'Y*f3', 'J*f9', 'P*h3', 'L*e7', 'G*a3', 'A*i9', 'N*b2', 'T*f9', 'T*g1', 'N*e7', 'K*e3', 'Y*f9', 'S*g1', 'R*g8'],
  ...['N*i2', 'C*d8', 'P*b3', 'K*c7', 'R*c2', 'N*e7', 'N*f3', 'N*b7', 'R*c1', 'P*h7', 'J*a2', 'P*c8', 'A*d1', 'R*c7', 'P*c3', 'P*c9'],
  ...['A*a3', 'P*c7', 'e2e1', 'f9e8', 'c1d1=', 'h7h6', 'c1b1', 'e7e8=', 'b2b3=', 'e8g6', 'a3a2=', 'b7a6', 'h3h2', 'f9g8=', 'a3a6=', 'a7b8', 'b1b2'],
];
const PLAY = 50;
const FORCED = 63;

const white = (score: number, draw = 0): Chances => ({ white: score - draw / 2, draw, black: 1 - score - draw / 2 });
const root = (action: number, score: number, visits = 50): RootValue => ({ action, visits, chances: white(score) });
/** Seven root moves in the engine's ranking: Komugi's choice first. */
const ROOTS = [root(10, 0.6, 180), root(11, 0.58, 90), root(12, 0.52, 60), root(13, 0.5, 30), root(14, 0.3, 20), root(15, 0.62, 5), root(16, 0.2, 0)];
const search = (roots: readonly RootValue[] = ROOTS, playouts = COMPARE_PLAYOUTS) => ({ playouts, roots });

describe("the comparison of a player's moves with Komugi's choices", () => {
  it('compares the moves of the play phase only, skipping forced moves and the ones the server timed in time trouble', () => {
    const { positions, moves } = replayGame('advanced', 'white', {}, GAME);
    expect(moves).toHaveLength(GAME.length);
    expect(positions[PLAY - 1]!.phase).toBe('draft');
    expect(positions[PLAY]!.phase).toBe('play');
    expect(legalMoves(positions[FORCED]!)).toHaveLength(1);
    const plan = comparePlan(positions, moves, new Set([PLAY + 2, 10]));
    // The draft is never compared, whatever the server said of it.
    expect(plan.map((entry) => entry.ply)).toEqual(Array.from({ length: GAME.length - PLAY }, (_, i) => PLAY + i));
    expect(plan.filter((entry) => entry.skip !== null).map(({ ply, skip }) => [ply, skip])).toEqual([
      [PLAY + 2, 'trouble'],
      [FORCED, 'forced'],
    ]);
    expect(plan[0]).toMatchObject({ side: 'white', skip: null, action: expect.any(Number) });
    expect(plan[1]).toMatchObject({ side: 'black', skip: null });
    expect(plan.filter((entry) => entry.skip !== null).every((entry) => entry.action === null)).toBe(true);
  });

  it("takes Komugi's choice from the engine's own ranking, not from the highest mean", () => {
    expect(komugiChoice(ROOTS)).toBe(ROOTS[0]);
    expect(komugiChoice([root(1, 0.5, 0)])).toBeNull();
    expect(komugiChoice([])).toBeNull();
    // Move 15 has the highest mean, but too few visits for the engine to pick it.
    expect(judgeMove(search(), 15, 'white')).toEqual({ first: false, top: false, loss: null });
  });

  it('says whether the move played is the choice or in the top 3, and what it gives up against the choice', () => {
    expect(judgeMove(search(), 10, 'white')).toEqual({ first: true, top: true, loss: 0 });
    const third = judgeMove(search(), 12, 'white');
    expect(third).toMatchObject({ first: false, top: true });
    expect((third as { loss: number }).loss).toBeCloseTo(0.08);
    const fifth = judgeMove(search(), 14, 'white');
    expect(fifth).toMatchObject({ first: false, top: false });
    expect((fifth as { loss: number }).loss).toBeCloseTo(0.3);
    // From Black's side the same values are losses the other way round, draws counting half.
    const black = [root(20, 0.4, 200), { action: 21, visits: 40, chances: white(0.45, 0.3) }];
    expect((judgeMove(search(black), 21, 'black') as { loss: number }).loss).toBeCloseTo(0.05);
    // A move valued above the choice gives up nothing.
    const better = [root(30, 0.5, 200), root(31, 0.55, 40)];
    expect(judgeMove(search(better), 31, 'white')).toEqual({ first: false, top: true, loss: 0 });
  });

  it('leaves the loss unknown, never zero, when the search barely looked at the move played', () => {
    const barely = [root(10, 0.6, 200), root(11, 0.1, COMPARE_MIN_VISITS - 1)];
    expect(judgeMove(search(barely), 11, 'white')).toEqual({ first: false, top: true, loss: null });
    expect(judgeMove(search(), 99, 'white')).toEqual({ first: false, top: false, loss: null });
    const enough = [root(10, 0.6, 200), root(11, 0.1, COMPARE_MIN_VISITS)];
    expect((judgeMove(search(enough), 11, 'white') as { loss: number }).loss).toBeCloseTo(0.5);
  });

  it('skips a position Komugi answered without a search', () => {
    expect(judgeMove(search(ROOTS, COMPARE_PLAYOUTS / 2 - 1), 10, 'white')).toBe('quick');
    expect(judgeMove(search([]), 10, 'white')).toBe('quick');
    expect(judgeMove(search([root(10, 0.6, 0)]), 10, 'white')).toBe('quick');
    expect(judgeMove(search(ROOTS, COMPARE_PLAYOUTS - 1), 10, 'white')).not.toBe('quick');
  });

  it('sums up each side, the moves without a value counting for the rates and not for the loss', () => {
    const checks: MoveCheck[] = [
      { ply: 50, side: 'white', first: true, top: true, loss: 0 },
      { ply: 51, side: 'black', first: false, top: true, loss: 0.05 },
      { ply: 52, side: 'white', first: false, top: true, loss: 0.01 },
      { ply: 53, side: 'black', skip: 'forced' },
      { ply: 54, side: 'white', first: false, top: false, loss: 0.09 },
      { ply: 55, side: 'black', first: false, top: false, loss: null },
      { ply: 56, side: 'white', first: false, top: false, loss: null },
      { ply: 57, side: 'black', skip: 'quick' },
      { ply: 58, side: 'white', skip: 'trouble' },
    ];
    const mine = summarize(checks, 'white');
    expect(mine).toMatchObject({ measured: 4, skipped: 1, first: 1, top: 2, valued: 3, close: 2 });
    expect(mine.lossSum).toBeCloseTo(0.1);
    expect(compareRates(mine)).toMatchObject({ first: 0.25, top: 0.5, close: 2 / 3 });
    expect(compareRates(mine).loss).toBeCloseTo(0.1 / 3);
    const theirs = summarize(checks, 'black');
    expect(theirs).toEqual({ measured: 2, skipped: 2, first: 0, top: 1, valued: 1, lossSum: 0.05, close: 0 });
    expect(addSummaries(mine, theirs)).toMatchObject({ measured: 6, skipped: 3, first: 1, top: 3, valued: 4, close: 2 });
    expect(addSummaries(mine, theirs).lossSum).toBeCloseTo(0.15);
    expect(compareRates(EMPTY_SUMMARY)).toEqual({ first: null, top: null, loss: null, close: null });
  });

  it('calls a number unusual only far from the opponents and over enough moves', () => {
    const side = (measured: number, first: number, loss: number): CompareSummary => ({
      measured,
      skipped: 0,
      first: Math.round(first * measured),
      top: measured,
      valued: measured,
      lossSum: loss * measured,
      close: 0,
    });
    const enough = UNUSUAL.minMoves;
    expect(unusualOf(side(enough, 0.6, 0.01), side(enough, 0.35, 0.05))).toEqual(['first']);
    // A much lower average loss alone is not unusual: it rests on the moves Komugi valued, about half of them.
    expect(unusualOf(side(enough, 0.36, 0.001), side(enough, 0.35, 0.05))).toEqual([]);
    // Close to the opponents: a strong honest player matches Komugi often too.
    expect(unusualOf(side(enough, 0.5, 0.03), side(enough, 0.35, 0.05))).toEqual([]);
    // Far from them, but over too few moves on either side.
    expect(unusualOf(side(enough - 1, 0.6, 0.01), side(enough, 0.35, 0.05))).toEqual([]);
    expect(unusualOf(side(enough, 0.6, 0.01), side(enough - 1, 0.35, 0.05))).toEqual([]);
    // Worse than the opponents is never unusual here.
    expect(unusualOf(side(enough, 0.1, 0.2), side(enough, 0.5, 0.01))).toEqual([]);
  });

  it('keeps the checks compactly and reads back only what it kept', () => {
    const checks: MoveCheck[] = [
      { ply: 50, side: 'white', first: true, top: true, loss: 0 },
      { ply: 51, side: 'black', first: false, top: true, loss: 0.0512 },
      { ply: 52, side: 'white', first: false, top: false, loss: null },
      { ply: 53, side: 'black', skip: 'forced' },
      { ply: 54, side: 'white', skip: 'unsupported' },
    ];
    expect(checks.map(packCheck)).toEqual([
      [50, 0, 1, 1, 0],
      [51, 1, 0, 1, 0.0512],
      [52, 0, 0, 0, -1],
      [53, 1, 0],
      [54, 0, 3],
    ]);
    expect(checks.map(packCheck).map(unpackCheck)).toEqual(checks);
    for (const bad of [null, 'x', [], [1], [1, 2, 0], [1, 0, 9], [1, 0, 1, 1], ['1', 0, 0], [1, 0, 1, 1, 0, 0]]) expect(unpackCheck(bad)).toBeNull();
  });
});
