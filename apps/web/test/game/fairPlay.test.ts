// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, fenFromTowers, initialPosition, legalMoves, parseFen, toFen, type Position } from '@ligungi/engine';
import type { GameSummary } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { evaluationBlocked } from '../../src/game/fairPlay.ts';

const summary = (position: Position, over: Partial<GameSummary> = {}): GameSummary => ({
  id: 'g1',
  mode: position.mode,
  rated: true,
  timeControl: { initial: 600, increment: 5 },
  players: {
    white: { name: 'ana', user: { id: 'u1', name: 'ana' }, rating: 1500, provisional: false, ratingDiff: null },
    black: { name: 'bia', user: { id: 'u2', name: 'bia' }, rating: 1500, provisional: false, ratingDiff: null },
  },
  status: 'started',
  outcome: null,
  plies: 1,
  fen: toFen(position),
  createdAt: 0,
  endedAt: null,
  clock: null,
  daysPerMove: null,
  deadlineIn: null,
  turn: position.turn,
  waitingOn: [position.turn],
  voided: false,
  arena: null,
  ...over,
});

/** The position after `plies` moves from `from`, always the move at `pick` (from the end when negative). */
const play = (from: Position, plies: number, pick = 0): Position => {
  let position = from;
  for (let i = 0; i < plies; i++) position = applyMove(position, legalMoves(position).at(pick)!);
  return position;
};

describe('fair play', () => {
  const days = (position: Position, over: Partial<GameSummary> = {}) => summary(position, { daysPerMove: 3, timeControl: null, ...over });
  const start = initialPosition('beginner');
  const draft = initialPosition('advanced');

  it('judges nothing while a game with a clock goes on, rated or casual', () => {
    expect(evaluationBlocked([draft], [summary(start)])).toBe('live');
    expect(evaluationBlocked([draft], [summary(start, { rated: false })])).toBe('live');
    expect(evaluationBlocked([draft], [days(start), summary(start)])).toBe('live');
  });

  it('leaves alone finished games', () => {
    expect(evaluationBlocked([start], [])).toBeNull();
    expect(evaluationBlocked([start], [summary(start, { status: 'ended' }), days(start, { status: 'ended' })])).toBeNull();
  });

  it('refuses the lines through where a correspondence game, or one without a clock, stands', () => {
    const game = play(draft, 6);
    expect(evaluationBlocked([game], [days(game)])).toBe('near');
    expect(evaluationBlocked([draft, game, play(game, 12)], [days(game)])).toBe('near');
    expect(evaluationBlocked([game], [days(game, { rated: false })])).toBe('near');
    expect(evaluationBlocked([game], [summary(game, { rated: false, timeControl: null })])).toBe('near');
    expect(evaluationBlocked([draft], [summary(game, { rated: false, timeControl: null })])).toBeNull();
  });

  it('leaves a draft just begun alone, since many games start alike', () => {
    for (const plies of [0, 1, 3]) expect(evaluationBlocked([draft, play(draft, plies), play(draft, 12)], [days(play(draft, plies))])).toBeNull();
    expect(evaluationBlocked([draft, play(draft, 4)], [days(play(draft, 4))])).toBe('near');
  });

  it('refuses a position set up a few moves ahead of a draft, but not the ones before it nor another draft', () => {
    const game = play(draft, 10);
    for (const plies of [1, 2, 4]) expect(evaluationBlocked([parseFen(toFen(play(game, plies)))], [days(game)])).toBe('near');
    expect(evaluationBlocked([draft, play(draft, 9)], [days(game)])).toBeNull();
    expect(evaluationBlocked([play(draft, 12, 1)], [days(game)])).toBeNull();
  });

  it('refuses a position set up near a game in play, in any mode, but not one far from it', () => {
    const game = play(start, 6);
    for (const plies of [1, 2, 4]) expect(evaluationBlocked([play(game, plies, -1)], [days(game)])).toBe('near');
    expect(evaluationBlocked([{ ...play(game, 1), mode: 'advanced' }], [days(game)])).toBe('near');
    const ending = parseFen(fenFromTowers({ e1: 'M', d2: 'G', e9: 'm' }));
    expect(evaluationBlocked([ending], [days(game)])).toBeNull();
    // Two nearly empty boards, one of them of a draft just begun with everything in hand.
    expect(evaluationBlocked([ending], [days(draft)])).toBeNull();
  });

  it('tells an ending from another one with few pieces', () => {
    const ending = parseFen(fenFromTowers({ e1: 'M', d2: 'G', c3: 'P', e9: 'm', h7: 's' }));
    expect(evaluationBlocked([parseFen(fenFromTowers({ b1: 'M', f5: 'G', g9: 'm' }))], [days(ending)])).toBeNull();
    for (const plies of [1, 2]) expect(evaluationBlocked([play(ending, plies)], [days(ending)])).toBe('near');
  });
});
