// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, toFen, type Position } from '@ligungi/engine';
import type { GameSummary } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { evaluationBlocked, isRatedGameInProgress } from '../../src/game/fairPlay.ts';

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

describe('fair play', () => {
  const start = initialPosition('beginner');
  const live = applyMove(start, legalMoves(start)[0]!);

  it("recognizes the position of one of the player's rated games in progress", () => {
    expect(isRatedGameInProgress(live, [summary(live)])).toBe(true);
  });

  it('leaves alone casual games, finished games and other positions', () => {
    expect(isRatedGameInProgress(live, [summary(live, { rated: false })])).toBe(false);
    expect(isRatedGameInProgress(live, [summary(live, { status: 'ended' })])).toBe(false);
    expect(isRatedGameInProgress(start, [summary(live)])).toBe(false);
    expect(isRatedGameInProgress(live, [])).toBe(false);
  });

  it('judges no line while a rated live game goes on, and not the lines through a rated correspondence one', () => {
    const next = applyMove(live, legalMoves(live)[0]!);
    expect(evaluationBlocked([start], [summary(live)])).toBe('live');
    const days = summary(live, { daysPerMove: 3, timeControl: null });
    expect(evaluationBlocked([start, live], [days])).toBe('correspondence');
    expect(evaluationBlocked([start, live, next], [days])).toBe('correspondence');
    expect(evaluationBlocked([start], [days])).toBeNull();
    expect(evaluationBlocked([start, live], [summary(live, { rated: false }), summary(live, { status: 'ended' })])).toBeNull();
    expect(evaluationBlocked([start], [days, summary(start)])).toBe('live');
  });
});
