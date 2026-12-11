// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  Game,
  positionOptionsOf,
  optionTags,
  formatGameRecord,
  handSize,
  initialPosition,
  moveToString,
  parseFen,
  parseGameRecord,
  toFen,
  type AfterDraft,
  type PositionOptions,
} from '../src/index.ts';

const draft = (options: PositionOptions) => new Game(initialPosition('advanced', 'white', options));

/** Black declares while White has not: under the rulebook, Black's done ends both drafts. */
const CUT = ['M*e1', 'M*e9', 'P*d1', 'done'];

/** In a free draft Black declares first, then White does. */
const BOTH_DONE = ['M*e1', 'M*e9', 'P*d1', 'done', 'done'];

/** Who moves first after `moves`, under `afterDraft`. */
const starter = (afterDraft: AfterDraft, moves: readonly string[], options: PositionOptions = {}) => {
  const game = draft({ ...options, afterDraft });
  for (const move of moves) game.play(move);
  expect(game.position.phase).toBe('play');
  return game.position.turn;
};

describe('who moves first after the draft', () => {
  it('is the first player in the rulebook, or the second player when asked', () => {
    expect(starter('first', CUT)).toBe('white');
    expect(starter('second', CUT)).toBe('black');
  });

  it('is whoever finished first or last, the second player having finished first when their done cuts the first', () => {
    // Black declares while White has not: the rulebook cut ends both drafts, and Black finished first.
    expect(starter('finishedFirst', CUT)).toBe('black');
    expect(starter('finishedLast', CUT)).toBe('white');
    // In a free draft Black declares first and White keeps placing: Black finished first.
    expect(starter('finishedFirst', BOTH_DONE, { freeDraft: true })).toBe('black');
    expect(starter('finishedLast', BOTH_DONE, { freeDraft: true })).toBe('white');
    // White declares first, then Black: White finished first.
    expect(starter('finishedFirst', ['M*e1', 'M*e9', 'done', 'done'])).toBe('white');
  });
});

describe('the full draft', () => {
  it('offers no done, and plays every piece of both hands before the game starts', () => {
    const game = draft({ fullDraft: true });
    game.play('M*e1');
    game.play('M*e9');
    expect(game.legalMoves().some((move) => move.kind === 'done' || (move.kind === 'drop' && move.done))).toBe(false);
    while (game.position.phase === 'draft') game.play(game.legalMoves()[0]!);
    expect(handSize(game.position.hands.white) + handSize(game.position.hands.black)).toBe(0);
    expect(game.position.turn).toBe('white');
  });

  it('drops the free draft and done with the last placement, which have nothing to change there', () => {
    const start = initialPosition('advanced', 'white', { fullDraft: true, freeDraft: true, doneWithLast: true });
    expect(positionOptionsOf(start)).toEqual({ fullDraft: true, freeDraft: false, doneWithLast: false, afterDraft: 'first', partialBetrayal: false });
    expect(initialPosition('beginner', 'white', { fullDraft: true, afterDraft: 'second' })).toMatchObject({ fullDraft: false, afterDraft: 'first' });
  });
});

describe('the draft options in writing', () => {
  it('round-trip through the FEN', () => {
    for (const options of [
      { fullDraft: true },
      { fullDraft: true, afterDraft: 'second' },
      { freeDraft: true, doneWithLast: true, afterDraft: 'finishedLast' },
    ] as const) {
      const start = initialPosition('intermediate', 'white', options);
      expect(parseFen(toFen(start))).toEqual(start);
    }
    expect(toFen(initialPosition('advanced', 'white', { fullDraft: true, afterDraft: 'finishedFirst' }))).toMatch(/ d\*f w$/);
  });

  it('round-trip through a game record, by their tags', () => {
    const start = initialPosition('advanced', 'white', { fullDraft: true, afterDraft: 'second' });
    const tags = optionTags(positionOptionsOf(start));
    expect(tags).toEqual([
      ['Draft', 'full'],
      ['AfterDraft', 'second'],
    ]);
    const game = new Game(start);
    game.play('M*e1');
    const record = parseGameRecord(formatGameRecord({ start, moves: game.moves, tags, result: '?' }));
    expect(record).toMatchObject({ fullDraft: true, afterDraft: 'second', freeDraft: false });
    if ('kind' in record) throw new Error('unreadable');
    expect(record.moves.map(moveToString)).toEqual(['M*e1']);
    expect(optionTags(positionOptionsOf(initialPosition('advanced')))).toEqual([]);
  });
});
