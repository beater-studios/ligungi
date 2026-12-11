// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Game, initialPosition, legalMoves, moveToString } from '@ligungi/engine';
import type { GameView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { canDeclareWithPlacement, placementsFor } from '../../src/game/doneNext.ts';
import { draftPlan, queueWithDone } from '../../src/pages/game/DraftQueue.tsx';
import { click, find, findAll, openSite, resetSite, server } from '../support/site.tsx';
import { ALICE, gameView } from '../support/fixtures.ts';

beforeEach(resetSite);

/** An Advanced draft where done comes with the last placement, both Marshals down, White to place. */
const draft = () => {
  const game = new Game(initialPosition('advanced', 'white', { doneWithLast: true }));
  game.play('M*e1');
  game.play('M*e9');
  return game.position;
};

describe('done with the last placement', () => {
  it('offers each placement once: with done when asked for, without it otherwise', () => {
    const position = draft();
    const moves = legalMoves(position);
    expect(canDeclareWithPlacement(position, moves)).toBe(true);
    const plain = placementsFor(position, moves, false).map(moveToString);
    const marked = placementsFor(position, moves, true).map(moveToString);
    expect(plain).toContain('P*d1');
    expect(plain.some((name) => name.endsWith('!'))).toBe(false);
    expect(marked).toContain('P*d1!');
    expect(marked.every((name) => name.endsWith('!'))).toBe(true);
    // The rulebook draft has nothing to choose: done stays a move of its own.
    const book = new Game(initialPosition('advanced'));
    book.play('M*e1');
    expect(canDeclareWithPlacement(book.position, legalMoves(book.position))).toBe(false);
  });

  it('marks the last queued placement as done in a correspondence draft', () => {
    const plan = draftPlan(draft(), ['P*d1', 'P*f1'], 'white');
    expect(queueWithDone(plan, legalMoves(plan.position))?.map(moveToString)).toEqual(['P*d1', 'P*f1!']);
    const finished = draftPlan(draft(), ['P*d1!'], 'white');
    expect(finished.endsWithDone).toBe(true);
    expect(queueWithDone(finished, [])).toBeNull();
  });

  const openGame = async (view: GameView) => {
    server.get('/api/games/:id', view);
    await openSite(`/${view.id}`, { account: ALICE });
  };

  it('replaces the Done button with a switch for the next piece, and says how the game declares done', async () => {
    await openGame(gameView({ rated: false, doneWithLast: true, moves: ['M*e1', 'M*e9'] }));
    const toggle = findAll<HTMLButtonElement>('.ligungi-done').find((button) => button.textContent === 'Done with the next piece');
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
    expect(findAll('.ligungi-done').some((button) => button.textContent === 'Done')).toBe(false);
    await click(toggle);
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    expect(find('.ligungi-game-info').textContent).toContain('Done comes with the last piece of each draft');
  });

  it('builds a blind draft on the board, without a turn, and says when the opponent confirmed', async () => {
    server.post('/api/games/:id/queue', {});
    await openGame(
      gameView({
        rated: false,
        freeDraft: true,
        blindDraft: true,
        blindReady: { white: false, black: true },
        timeControl: null,
        clock: null,
        draftQueue: ['M*e1'],
      }),
    );
    expect(find('.ligungi-draft-queue__title').textContent).toBe('Your blind draft');
    expect(find('.ligungi-draft-queue').textContent).toContain('Your opponent has confirmed their draft.');
    expect(findAll('button').some((button) => button.textContent === 'Confirm my draft')).toBe(true);
    expect(findAll('.ligungi-done')).toHaveLength(0);
    expect(find('.ligungi-game-info').textContent).toContain('Blind draft: both players build their army');
  });

  it('keeps the Done button in the rulebook draft', async () => {
    await openGame(gameView({ moves: ['M*e1', 'M*e9'] }));
    expect(findAll('.ligungi-done').map((button) => button.textContent)).toEqual(['Done']);
  });
});
