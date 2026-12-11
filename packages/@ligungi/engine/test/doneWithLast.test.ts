// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Game, formatGameRecord, initialPosition, moveToRulebook, moveToString, parseFen, parseGameRecord, parseMove, toFen } from '../src/index.ts';

/** A draft where done comes with the last placement (docs/rules.md section 7.1, the casual option). */
const draft = (options: { freeDraft?: boolean } = {}) => new Game(initialPosition('advanced', 'white', { doneWithLast: true, ...options }));

const names = (game: Game) => game.legalMoves().map(moveToString);

describe('declaring done with the last placement', () => {
  it('offers done only together with a placement, from the Marshal on', () => {
    const game = draft();
    expect(names(game)).not.toContain('done');
    expect(names(game)).toContain('M*e1!');
    expect(names(game).every((name) => name.startsWith('M*'))).toBe(true);
    game.play('M*e1');
    game.play('M*e9');
    expect(names(game)).not.toContain('done');
    expect(names(game)).toContain('P*d1!');
    expect(names(game)).toContain('P*d1');
  });

  it('ends a player’s draft with the placement, and the second player’s cut ends it for both', () => {
    const game = draft();
    game.play('M*e1');
    game.play('M*e9');
    game.play('P*d1!');
    expect(game.position.draftDone).toEqual({ white: true, black: false });
    expect(game.position.turn).toBe('black');
    game.play('P*d9');
    expect(game.position.turn).toBe('black');
    game.play('P*f9!');
    expect(game.position.phase).toBe('play');
    expect(game.position.turn).toBe('white');
  });

  it('cuts the draft one tempo earlier than declaring done on a turn of its own', () => {
    // Rulebook reading: White places, Black places and declares in two turns, so White gets one more placement between.
    const own = new Game(initialPosition('advanced'));
    for (const move of ['M*e1', 'M*e9', 'P*d1', 'P*d9', 'P*f1', 'done']) own.play(move);
    expect(own.position.phase).toBe('play');
    const withLast = draft();
    for (const move of ['M*e1', 'M*e9', 'P*d1', 'P*d9!']) withLast.play(move);
    expect(withLast.position.phase).toBe('play');
  });

  it('keeps the free draft going until both have declared with a placement', () => {
    const game = draft({ freeDraft: true });
    for (const move of ['M*e1', 'M*e9', 'P*d1', 'P*d9!']) game.play(move);
    expect(game.position.phase).toBe('draft');
    expect(game.position.turn).toBe('white');
    game.play('P*f1!');
    expect(game.position.phase).toBe('play');
  });

  it('is not offered in the rulebook draft, where a placement cannot carry done', () => {
    const game = new Game(initialPosition('advanced'));
    game.play('M*e1');
    game.play('M*e9');
    expect(names(game).some((name) => name.endsWith('!'))).toBe(false);
    expect(() => game.play('P*d1!')).toThrow();
  });

  it('writes the option in the FEN, and the done in both notations', () => {
    const start = initialPosition('advanced', 'white', { doneWithLast: true, freeDraft: true });
    expect(toFen(start)).toMatch(/ d\+! w$/);
    expect(parseFen(toFen(start))).toEqual(start);
    expect(parseFen(toFen(initialPosition('intermediate', 'white', { doneWithLast: true }))).doneWithLast).toBe(true);
    expect(initialPosition('beginner', 'white', { doneWithLast: true }).doneWithLast).toBe(false);
    const game = draft();
    game.play('M*e1');
    game.play('M*e9');
    const move = parseMove('P*d1!')!;
    expect(move).toMatchObject({ kind: 'drop', role: 'soldier', done: true });
    expect(moveToRulebook(game.position, move)).toBe('6-9-1 兵新 済み');
    expect(parseMove('e1e2!')).toBeUndefined();
  });

  it('keeps the option in a game record', () => {
    const game = draft();
    for (const move of ['M*e1', 'M*e9', 'P*d1!']) game.play(move);
    const text = formatGameRecord({
      start: initialPosition('advanced', 'white', { doneWithLast: true }),
      moves: game.moves,
      tags: [['Done', 'last']],
      result: '?',
    });
    const record = parseGameRecord(text);
    expect(record).toMatchObject({ doneWithLast: true, freeDraft: false });
    if ('kind' in record) throw new Error('unreadable');
    expect(record.moves.map(moveToString)).toEqual(['M*e1', 'M*e9', 'P*d1!']);
  });
});
