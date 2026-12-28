// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ERROR_MESSAGES, type GameView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard, premoveOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { socket } = await import('../../src/core/socket.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);

/** A game with a clock that Alice (White) plays. */
const open = async (view: GameView) => {
  server.get('/api/games/:id', view);
  await openSite(`/${view.id}`, { account: ALICE });
};

const update = async (view: GameView) => {
  server.push({ t: 'game', game: view });
  await settle();
};

const drafting = (moves: readonly string[], overrides: Partial<GameView> = {}) => gameView({ moves, canAbort: false, ...overrides });

const START = ['M*e1', 'M*e9', 'P*e2'];
const queueMessage = (moves: readonly string[], ply = 3) => ({ t: 'queue', game: 'abcd1234', moves, ply });
const button = (label: string) =>
  findAll('.ligungi-draft-queue button').find((element) => (element.getAttribute('aria-label') ?? element.textContent) === label);

describe('a premove in the draft of a game with a clock', () => {
  it('is a queue of one on the server, which plays it, and a click on the board cancels it', async () => {
    await open(drafting(START));
    await premoveOnBoard('S*d3');
    expect(board.premove).toBe('S*d3');
    expect(find('.ligungi-game-info').textContent).toContain('Premove: ');
    expect(find('.ligungi-game-info').textContent).not.toContain('S*d3');
    expect(server.sent('queue')).toEqual([queueMessage(['S*d3'])]);

    await update(drafting(START, { draftQueue: ['S*d3'] }));
    expect(board.premove).toBe('S*d3');
    // Another one replaces it; none cancels it.
    await premoveOnBoard('S*d2');
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['S*d2']));
    await premoveOnBoard(null);
    expect(server.sent('queue').at(-1)).toEqual(queueMessage([]));
    expect(board.premove).toBeNull();
    // The page plays nothing itself.
    await update(drafting([...START, 'P*e8']));
    expect(server.sent('move')).toEqual([]);
  });

  it('is still there after the page is loaded again', async () => {
    await open(drafting(START, { draftQueue: ['S*d3'] }));
    expect(board.premove).toBe('S*d3');
    expect(document.querySelector('.ligungi-draft-queue__list')).toBeNull();
  });

  it('is shown played, with the board waiting, when it was queued just as the turn came', async () => {
    await open(drafting(START));
    await premoveOnBoard('S*d3');
    await update(drafting([...START, 'P*e8']));
    expect(board.movable).toBeNull();
    expect(document.querySelector('button.ligungi-done')).toBeNull();
    await update(drafting([...START, 'P*e8', 'S*d3']));
    expect(board.movable).toBe('white');
    expect(board.premove).toBeNull();
  });

  it('is sent again, once, when the connection was lost with it', async () => {
    await open(drafting(START));
    await premoveOnBoard('S*d3');
    await act(() => socket.reconnect());
    await settle();
    await update(drafting(START));
    expect(server.sent('queue')).toEqual([queueMessage(['S*d3']), queueMessage(['S*d3'])]);
    await update(drafting(START, { draftQueue: ['S*d3'] }));
    expect(server.sent('queue')).toHaveLength(2);
    expect(board.premove).toBe('S*d3');
  });

  it('goes back to what the server has when it refuses the change', async () => {
    await open(drafting(START));
    await premoveOnBoard('S*d3');
    server.push({ t: 'error', code: 'tooManyAttempts', message: ERROR_MESSAGES.tooManyAttempts });
    await settle();
    expect(board.premove).toBeNull();
  });

  it('offers the Marshal alone before it is placed, and nothing to a player who is done', async () => {
    await open(drafting([], { firstPlayer: 'black' }));
    expect(board.premoves.length).toBeGreaterThan(0);
    expect(board.premoves.every((move) => move.startsWith('M*'))).toBe(true);

    await update(drafting(['M*e1', 'M*e9', 'done']));
    expect(board.premoves).toEqual([]);
  });

  it('offers each placement once where done comes with the last one', async () => {
    await open(drafting(START, { rated: false, doneWithLast: true }));
    expect(board.premoves).toContain('S*d3');
    expect(board.premoves.some((move) => move.endsWith('!'))).toBe(false);
  });

  it('says what happens to the piece until the player got it, and never again', async () => {
    await open(drafting(START));
    expect(document.querySelector('.ligungi-draft-queue')).toBeNull();
    await premoveOnBoard('S*d3');
    expect(find('.ligungi-draft-queue').textContent).toContain('This piece will be placed when your turn comes.');
    await click(button('Got it'));
    expect(document.querySelector('.ligungi-draft-queue')).toBeNull();
    await premoveOnBoard('S*d2');
    expect(document.querySelector('.ligungi-draft-queue')).toBeNull();
  });

  it('leaves a correspondence draft to its planned placements', async () => {
    await open(drafting(START, { rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 86_400_000 }));
    expect(find('.ligungi-draft-queue').textContent).toContain('Planned placements');
    expect(board.premoves).toEqual([]);
  });
});

describe('several premoves in the draft, for who turned them on', () => {
  it('adds each placement as fast as they are made, undoes and clears them, and leaves done to the player', async () => {
    updatePrefs({ premoves: 'several' });
    await open(drafting(START));
    await playOnBoard('S*d3');
    await playOnBoard('P*f2');
    // The second went out before the server answered the first.
    expect(server.sent('queue')).toEqual([queueMessage(['S*d3']), queueMessage(['S*d3', 'P*f2'])]);
    expect(findAll('.ligungi-draft-queue__list li')).toHaveLength(2);
    expect(button('Then done')).toBeUndefined();

    // The opponent's placement and the first queued one arrive together, then the server's answer to the second.
    await update(drafting([...START, 'P*e8', 'S*d3']));
    expect(findAll('.ligungi-draft-queue__list li')).toHaveLength(1);
    await update(drafting([...START, 'P*e8', 'S*d3'], { draftQueue: ['P*f2'] }));
    await playOnBoard('P*d2');
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['P*f2', 'P*d2'], 5));
    await click(button('Undo last'));
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['P*f2'], 5));
    await click(button('Clear'));
    expect(server.sent('queue').at(-1)).toEqual(queueMessage([], 5));
  });

  it("keeps its panel on the player's own turn, where the board plays the placement at once", async () => {
    updatePrefs({ premoves: 'several' });
    await open(drafting([...START, 'P*e8']));
    expect(find('.ligungi-draft-queue').textContent).toContain('Planned placements');
    await playOnBoard('S*d3');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'S*d3', ply: 4 }]);
    expect(server.sent('queue')).toEqual([]);
  });
});

describe('a premove after the draft', () => {
  it('is a move on the board, not a drop from the hand', async () => {
    await open(gameView({ mode: 'beginner', moves: ['d1d2'], canAbort: false }));
    expect(board.premoves).toContain('e1d1');
    expect(board.premoves.some((move) => move.includes('*'))).toBe(false);
    await premoveOnBoard('e1d1');
    await update(gameView({ mode: 'beginner', moves: ['d1d2', 'f9f8'], canAbort: false }));
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'e1d1', ply: 2 }]);
  });

  it('is gone when the game ends before it is played', async () => {
    const view = gameView({ mode: 'beginner', moves: ['d1d2'], canAbort: false });
    await open(view);
    await premoveOnBoard('e1d1');
    await update({ ...view, status: 'ended', outcome: { winner: 'white', reason: 'resign' } });
    expect(board.premove).toBeNull();
    expect(find('.ligungi-game-info').textContent).not.toContain('Premove: ');
    expect(server.sent('move')).toEqual([]);
  });
});

describe('premoves turned off', () => {
  beforeEach(() => updatePrefs({ premoves: 'off' }));

  it('offers none, in the draft or after it', async () => {
    await open(drafting(START));
    expect(board.premoves).toEqual([]);
    expect(document.querySelector('.ligungi-draft-queue')).toBeNull();
    await update(gameView({ mode: 'beginner', moves: ['d1d2'], canAbort: false }));
    expect(board.premoves).toEqual([]);
  });

  it('still plans a correspondence draft', async () => {
    await open(drafting(START, { rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 86_400_000 }));
    await playOnBoard('S*d3');
    expect(server.sent('queue')).toEqual([queueMessage(['S*d3'])]);
  });
});
