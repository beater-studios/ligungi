// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, handSize, initialPosition, legalMoves, moveToString } from '@ligungi/engine';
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
const { TURN_SOUND_DELAY_MS } = await import('../../src/sound.ts');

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
  findAll('.ligungi-move-queue button').find((element) => (element.getAttribute('aria-label') ?? element.textContent) === label);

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
    expect(document.querySelector('.ligungi-move-queue__list')).toBeNull();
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
    expect(document.querySelector('.ligungi-move-queue')).toBeNull();
    await premoveOnBoard('S*d3');
    expect(find('.ligungi-move-queue').textContent).toContain('This piece will be placed when your turn comes.');
    await click(button('Got it'));
    expect(document.querySelector('.ligungi-move-queue')).toBeNull();
    await premoveOnBoard('S*d2');
    expect(document.querySelector('.ligungi-move-queue')).toBeNull();
  });

  it('leaves a correspondence draft to its planned placements', async () => {
    await open(drafting(START, { rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 86_400_000 }));
    expect(find('.ligungi-move-queue').textContent).toContain('Planned placements');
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
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(2);
    expect(button('Then done')).toBeUndefined();

    // The opponent's placement and the first queued one arrive together, then the server's answer to the second.
    await update(drafting([...START, 'P*e8', 'S*d3']));
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(1);
    await update(drafting([...START, 'P*e8', 'S*d3'], { draftQueue: ['P*f2'] }));
    await playOnBoard('P*d2');
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['P*f2', 'P*d2'], 5));
    await click(button('Undo last'));
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['P*f2'], 5));
    await click(button('Clear'));
    expect(server.sent('queue').at(-1)).toEqual(queueMessage([], 5));
  });

  it('offers no move of the play phase after the placement that ends the draft', async () => {
    updatePrefs({ premoves: 'several' });
    // Each player has one piece left, and Black's, the second player's, ends the draft.
    const moves: string[] = [];
    let position = initialPosition('intermediate');
    while (handSize(position.hands.black) > 1) {
      const next = legalMoves(position).find((move) => move.kind === 'drop')!;
      moves.push(moveToString(next));
      position = applyMove(position, next);
    }
    await open(drafting(moves, { mode: 'intermediate', you: 'black' }));
    expect(board.moves.length).toBeGreaterThan(0);
    await playOnBoard(board.moves[0]!);
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(1);
    expect(find('.ligungi-move-queue').textContent).toContain('Planned placements');
    expect(board.moves).toEqual([]);
  });

  it("keeps its panel on the player's own turn, where the board plays the placement at once", async () => {
    updatePrefs({ premoves: 'several' });
    await open(drafting([...START, 'P*e8']));
    expect(find('.ligungi-move-queue').textContent).toContain('Planned placements');
    await playOnBoard('S*d3');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'S*d3', ply: 4 }]);
    expect(server.sent('queue')).toEqual([]);
  });
});

const playing = (moves: readonly string[], overrides: Partial<GameView> = {}) => gameView({ mode: 'beginner', moves, canAbort: false, ...overrides });

describe('a premove after the draft', () => {
  it('is a queue of one on the server too, of a piece on the board or in hand', async () => {
    await open(playing(['d1d2']));
    expect(board.premoves).toContain('e1d1');
    expect(board.premoves).toContain('R*a2');
    await premoveOnBoard('e1d1');
    expect(board.premove).toBe('e1d1');
    expect(server.sent('queue')).toEqual([queueMessage(['e1d1'], 1)]);
    await premoveOnBoard('R*a2');
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['R*a2'], 1));
    await update(playing(['d1d2', 'f9f8', 'R*a2']));
    expect(board.premove).toBeNull();
    expect(server.sent('move')).toEqual([]);
  });

  it('is still there after the page is loaded again', async () => {
    await open(playing(['d1d2'], { draftQueue: ['e1d1'] }));
    expect(board.premove).toBe('e1d1');
  });

  it('says it was dropped when the opponent made it impossible, until the next move', async () => {
    await open(playing(['d1d3=']));
    await premoveOnBoard('d3d7x');
    await update(playing(['d1d3=', 'd7d6']));
    expect(board.premove).toBeNull();
    expect(board.movable).toBe('white');
    expect(find('.ligungi-game-info').textContent).toContain('Your premove was no longer possible, so it was dropped.');
    await update(playing(['d1d3=', 'd7d6', 'i3i4']));
    expect(find('.ligungi-game-info').textContent).not.toContain('dropped');
  });

  it("lets the opponent's move and the turn chime be heard too when both moves arrive together", async () => {
    updatePrefs({ turnSound: 'always' });
    await open(playing(['d1d3=', 'a7a6'], { draftQueue: [] }));
    // The delayed sounds of the previous test.
    await new Promise((resolve) => setTimeout(resolve, 2 * TURN_SOUND_DELAY_MS));
    const played: { readonly file: string; readonly at: number }[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push({ file: this.src.split('/').pop()!.split('.')[0]!, at: performance.now() });
      return Promise.resolve();
    });
    // Alice's capture and Bob's answer.
    await update(playing(['d1d3=', 'a7a6', 'd3d7x', 'a6a5']));
    await vi.waitFor(() => expect(played.map(({ file }) => file)).toEqual(['Capture', 'Move', 'GenericNotify']));
    const [capture, answer, chime] = played.map(({ at }) => at);
    expect(answer! - capture!).toBeGreaterThan(TURN_SOUND_DELAY_MS / 2);
    expect(chime! - answer!).toBeGreaterThan(TURN_SOUND_DELAY_MS / 2);
    vi.restoreAllMocks();
  });

  it('says nothing of the kind when it was played, cancelled or taken back', async () => {
    await open(playing(['d1d2'], { draftQueue: ['e1d1'] }));
    await update(playing(['d1d2', 'f9f8', 'e1d1', 'a7a6']));
    expect(find('.ligungi-game-info').textContent).not.toContain('dropped');
    await update(playing(['d1d2', 'f9f8', 'e1d1', 'a7a6', 'i3i4'], { draftQueue: ['a3a4'] }));
    await premoveOnBoard(null);
    await update(playing(['d1d2', 'f9f8', 'e1d1', 'a7a6', 'i3i4', 'i7i6']));
    expect(find('.ligungi-game-info').textContent).not.toContain('dropped');
    await update(playing(['d1d2', 'f9f8', 'e1d1'], { draftQueue: ['a3a4'] }));
    await update(playing(['d1d2', 'f9f8']));
    expect(find('.ligungi-game-info').textContent).not.toContain('dropped');
  });

  it('is gone when the game ends before it is played', async () => {
    const view = playing(['d1d2'], { draftQueue: ['e1d1'] });
    await open(view);
    expect(find('.ligungi-game-info').textContent).toContain('Premove: ');
    await update({ ...view, status: 'ended', outcome: { winner: 'white', reason: 'resign' }, draftQueue: [] });
    expect(board.premove).toBeNull();
    expect(find('.ligungi-game-info').textContent).not.toContain('Premove: ');
    expect(find('.ligungi-game-info').textContent).not.toContain('dropped');
  });

  it('is never made of a placement meant for the draft that was still on its way when the draft ended', async () => {
    await open(drafting(START));
    await premoveOnBoard('S*d3');
    await update(drafting([...START, 'done']));
    expect(board.premove).toBeNull();
    expect(board.movable).toBe('white');
  });
});

describe('several premoves after the draft, for who turned them on', () => {
  beforeEach(() => updatePrefs({ premoves: 'several' }));

  it('shows the board with the moves played, an arrow for each, and undoes them from the last', async () => {
    await open(playing(['d1d3=']));
    expect(find('.ligungi-move-queue').textContent).toContain('Planned moves');
    await playOnBoard('i3i4');
    await playOnBoard('i4i5');
    await playOnBoard('R*a2');
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['i3i4', 'i4i5', 'R*a2'], 1));
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(3);
    expect(board.shapes.map((shape) => shape.kind)).toEqual(['arrow', 'arrow', 'square']);
    await click(button('Undo last'));
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['i3i4', 'i4i5'], 1));

    await update(playing(['d1d3=', 'a7a6', 'i3i4'], { draftQueue: ['i4i5'] }));
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(1);
    // The opponent stopped the rest: the panel, now empty, says so.
    await update(playing(['d1d3=', 'a7a6', 'i3i4', 'i7i6']));
    expect(find('.ligungi-move-queue').textContent).toContain('no longer possible');
  });

  it('takes 10 at most', async () => {
    const back = ['i3i4', 'e1d1', 'd1e1', 'e1d1', 'd1e1', 'e1d1', 'd1e1', 'e1d1', 'd1e1'];
    await open(playing(['d1d2'], { draftQueue: back }));
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(9);
    expect(board.moves.length).toBeGreaterThan(0);
    await playOnBoard('e1d1');
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(10);
    expect(board.moves).toEqual([]);
  });

  it('takes one at a time in a correspondence game', async () => {
    await open(playing(['d1d2'], { rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 86_400_000 }));
    expect(document.querySelector('.ligungi-move-queue')).toBeNull();
    await premoveOnBoard('e1d1');
    await premoveOnBoard('i3i4');
    expect(server.sent('queue').at(-1)).toEqual(queueMessage(['i3i4'], 1));
  });
});

describe('premoves turned off', () => {
  beforeEach(() => updatePrefs({ premoves: 'off' }));

  it('offers none, in the draft or after it', async () => {
    await open(drafting(START));
    expect(board.premoves).toEqual([]);
    expect(document.querySelector('.ligungi-move-queue')).toBeNull();
    await update(gameView({ mode: 'beginner', moves: ['d1d2'], canAbort: false }));
    expect(board.premoves).toEqual([]);
  });

  it('still plans a correspondence draft', async () => {
    await open(drafting(START, { rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 86_400_000 }));
    await playOnBoard('S*d3');
    expect(server.sent('queue')).toEqual([queueMessage(['S*d3'])]);
  });
});
