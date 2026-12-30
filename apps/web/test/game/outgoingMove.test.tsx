// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, parseMove, toFen } from '@ligungi/engine';
import { ERROR_MESSAGES, type GameView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { find, openSite, pageText, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { socket } = await import('../../src/core/socket.ts');
const { ENGLISH } = await import('../../src/i18n/messages.ts');

beforeEach(resetSite);

const START = initialPosition('beginner');
const PLAYED = toFen(applyMove(START, parseMove('d1d2')!));
const game = (overrides: Partial<GameView> = {}) => gameView({ mode: 'beginner', canAbort: false, ...overrides });
const MOVE = { t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 };

const open = async () => {
  server.get('/api/games/:id', game());
  await openSite('/abcd1234', { account: ALICE });
  expect(board.fen).toBe(toFen(START));
};
/** The game as the server sends it over the socket in use. */
const receive = async (view: GameView) => {
  await act(() => server.push({ t: 'game', game: view }));
  await settle();
};
const reconnect = async () => {
  await act(() => socket.reconnect());
  await settle();
};

describe('a move on its way to the server', () => {
  it('is shown played, with the board waiting, until the game comes back with it', async () => {
    await open();
    await playOnBoard('d1d2');
    expect([board.fen, board.movable]).toEqual([PLAYED, null]);
    expect(server.sent('move')).toEqual([MOVE]);

    // Anything else that changes in the game meanwhile neither loses the move nor sends it twice.
    await receive(game({ drawOffer: 'black' }));
    expect([board.fen, board.movable]).toEqual([PLAYED, null]);
    expect(server.sent('move')).toEqual([MOVE]);

    await receive(game({ moves: ['d1d2'] }));
    expect([board.fen, board.movable]).toEqual([PLAYED, 'white']);
  });

  it('is sent again, once, when the connection was lost with it', async () => {
    await open();
    await playOnBoard('d1d2');
    await reconnect();
    // The new connection alone says nothing about the move: the game does.
    expect(server.sent('move')).toEqual([MOVE]);
    await receive(game());
    expect(server.sent('move')).toEqual([MOVE, MOVE]);
    expect(board.fen).toBe(PLAYED);
    await receive(game());
    expect(server.sent('move')).toEqual([MOVE, MOVE]);
    await receive(game({ moves: ['d1d2'] }));
    expect(board.fen).toBe(PLAYED);
  });

  it('has the connection replaced when no answer comes, and goes over the new one', async () => {
    await open();
    const silent = server.socket;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await playOnBoard('d1d2');
      await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
      expect(server.socket).toBe(silent);
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)));
      await settle();
      expect(server.socket).not.toBe(silent);
      await receive(game());
      expect(server.sent('move')).toEqual([MOVE, MOVE]);
      expect(board.fen).toBe(PLAYED);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is not sent again when the server had taken it before the connection was lost', async () => {
    await open();
    await playOnBoard('d1d2');
    await reconnect();
    await receive(game({ moves: ['d1d2', 'f9f8'] }));
    expect(server.sent('move')).toEqual([MOVE]);
    expect(board.movable).toBe('white');
  });

  it('goes once there is a connection, when it was played without one', async () => {
    await open();
    await act(() => server.socket.close());
    await playOnBoard('d1d2');
    expect(server.sent('move')).toEqual([]);
    expect(board.fen).toBe(PLAYED);
    expect(pageText()).toContain(ENGLISH.offline);
    await reconnect();
    await receive(game());
    expect(server.sent('move')).toEqual([MOVE]);
  });

  it('is taken back when the server refuses it, and the player can move again', async () => {
    await open();
    await playOnBoard('d1d2');
    await act(() => server.push({ t: 'error', code: 'illegalMove', message: ERROR_MESSAGES.illegalMove, game: MOVE.game }));
    await receive(game());
    expect([board.fen, board.movable]).toEqual([toFen(START), 'white']);
    await playOnBoard('d1d2');
    expect(server.sent('move')).toEqual([MOVE, MOVE]);
  });

  it('is not taken back for what the server refused in another game', async () => {
    await open();
    await playOnBoard('d1d2');
    await act(() => server.push({ t: 'error', code: 'illegalMove', message: ERROR_MESSAGES.illegalMove, game: 'other001' }));
    await settle();
    expect(board.fen).toBe(PLAYED);
    expect(pageText()).not.toContain(ENGLISH.errors.illegalMove);
  });

  it('is dropped when the game ended first', async () => {
    await open();
    await playOnBoard('d1d2');
    await reconnect();
    await receive(game({ status: 'ended', outcome: { winner: 'black', reason: 'timeout' } }));
    expect(server.sent('move')).toEqual([MOVE]);
    expect(board.fen).toBe(toFen(START));
  });

  it('says it is being sent, in place of "Your turn", when it takes long', async () => {
    await open();
    expect(find('.ruser-bottom').textContent).toContain(ENGLISH.common.yourTurn);
    await playOnBoard('d1d2');
    expect(find('.ruser-bottom').textContent).not.toContain(ENGLISH.common.yourTurn);
    expect(pageText()).not.toContain(ENGLISH.game.sendingMove);
    await vi.waitFor(
      async () => {
        await settle(1);
        expect(find('.ruser-bottom').textContent).toContain(ENGLISH.game.sendingMove);
      },
      { timeout: 4000 },
    );
    await receive(game({ moves: ['d1d2'] }));
    expect(pageText()).not.toContain(ENGLISH.game.sendingMove);
  });
});
