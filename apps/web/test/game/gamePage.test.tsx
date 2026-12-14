// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, parseMove } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { ALICE, BOB, gameView } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { updatePrefs } from '../../src/prefs/prefs.ts';
import { TURN_SOUND_DELAY_MS } from '../../src/sound.ts';

beforeEach(resetSite);
afterEach(() => vi.restoreAllMocks());

describe('the game page', () => {
  it('loads the game, follows it over the socket and shows each move the server sends', async () => {
    server.get('/api/games/:id', (_, { id = '' }) => gameView({ id }));
    await openSite('/abcd1234', { account: ALICE });
    expect(server.callsTo('/api/games/abcd1234')).toHaveLength(1);
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'game:abcd1234' });
    expect(pageText()).toContain('alice');
    expect(pageText()).toContain('bob');

    const played = () => findAll('.rmoves z7yx:not(.empty)').map((cell) => cell.getAttribute('aria-label') ?? cell.textContent);
    expect(played()).toEqual([]);

    server.push({ t: 'game', game: gameView({ moves: ['M*e1'], canAbort: false }) });
    await settle();
    expect(played()).toHaveLength(1);
    expect(played()[0]).toMatch(/Marshal/);
  });

  it('opens at the move given after # in the address, where a puzzle links to the game it came from', async () => {
    const moves: string[] = [];
    let position = initialPosition('advanced');
    for (let i = 0; i < 4; i++) {
      const move = legalMoves(position)[0]!;
      moves.push(moveToString(move));
      position = applyMove(position, move);
    }
    server.get('/api/games/:id', (_, { id = '' }) => gameView({ id, moves, canAbort: false }));
    await openSite('/abcd1234#2', { account: ALICE });
    await settle();
    const cells = findAll('.rmoves z7yx:not(.empty)');
    expect(cells).toHaveLength(4);
    expect(cells.findIndex((cell) => cell.classList.contains('a1t'))).toBe(1);
  });

  it("chimes when the opponent's move makes it the player's turn, if they turned it on, and only while away when they asked", async () => {
    const played: string[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.resolve();
    });
    const chimes = () => played.filter((src) => src.includes('GenericNotify')).length;
    const looking = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    // Alice (White) places, then Bob answers: four placements, two of them Bob's.
    const moves: string[] = [];
    let position = initialPosition('advanced');
    for (let i = 0; i < 4; i++) {
      const move = legalMoves(position)[0]!;
      moves.push(moveToString(move));
      position = applyMove(position, parseMove(moves[i]!)!);
    }
    server.get('/api/games/:id', (_, { id = '' }) => gameView({ id, canAbort: false }));
    await openSite('/abcd1234', { account: ALICE });
    // The start of the game has its own sound, the same file.
    played.length = 0;
    const push = async (plies: number) => {
      server.push({ t: 'game', game: gameView({ moves: moves.slice(0, plies), canAbort: false }) });
      await settle();
      await act(() => new Promise((resolve) => setTimeout(resolve, TURN_SOUND_DELAY_MS + 50)));
    };

    updatePrefs({ turnSound: 'always' });
    await push(1);
    expect(chimes()).toBe(0);
    await push(2);
    expect(chimes()).toBe(1);

    updatePrefs({ turnSound: 'background' });
    await push(3);
    await push(4);
    expect(chimes()).toBe(1);
    looking.mockReturnValue(false);
    server.push({ t: 'game', game: gameView({ moves: moves.slice(0, 3), canAbort: false }) });
    await settle();
    await push(4);
    expect(chimes()).toBe(2);
  });

  it('shows how many watch the game, from the socket, and nothing while nobody does', async () => {
    server.get('/api/games/:id', (_, { id = '' }) => gameView({ id }));
    await openSite('/abcd1234', { account: ALICE });
    expect(findAll('.ligungi-game-info__spectators')).toHaveLength(0);

    server.push({ t: 'spectators', game: 'abcd1234', count: 3 });
    await settle();
    expect(find('.ligungi-game-info__spectators').textContent).toBe('3 spectators');
    // Another game's count is not this one's.
    server.push({ t: 'spectators', game: 'zzzz9999', count: 1 });
    await settle();
    expect(find('.ligungi-game-info__spectators').textContent).toBe('3 spectators');

    server.push({ t: 'spectators', game: 'abcd1234', count: 0 });
    await settle();
    expect(findAll('.ligungi-game-info__spectators')).toHaveLength(0);
  });

  it('resigns only after the player confirms', async () => {
    server.get('/api/games/:id', gameView({ moves: ['M*e1', 'M*e9'], canAbort: false }));
    await openSite('/abcd1234', { account: ALICE });

    await click(find('button.resign'));
    expect(server.sent('resign')).toEqual([]);
    expect(find('.act-confirm').textContent).toContain('Resign?');

    await click(find('.act-confirm button.no'));
    expect(server.sent('resign')).toEqual([]);

    await click(find('button.resign'));
    await click(find('.act-confirm button.yes'));
    expect(server.sent('resign')).toEqual([{ t: 'resign', game: 'abcd1234' }]);
  });

  it('shows the result of a finished game, and no game controls to a spectator', async () => {
    server.get(
      '/api/games/:id',
      gameView({
        moves: ['M*e1', 'M*e9'],
        status: 'ended',
        outcome: { winner: 'black', reason: 'resign' },
        clock: { white: 120_000, black: 90_000, running: null },
        you: null,
        canAbort: false,
        endedAt: Date.UTC(2026, 11, 5, 12, 10),
      }),
    );
    await openSite('/abcd1234', { account: BOB });
    expect(find('.rmoves .result-wrap .status').textContent).toMatch(/resign/i);
    expect(document.querySelector('button.resign')).toBeNull();
  });

  it('says so when the game does not exist', async () => {
    server.get('/api/games/:id', failure(404, 'gameNotFound', 'Game not found'));
    await openSite('/zzzz9999', { account: ALICE });
    expect(find('h1').textContent).toBe('Game not found');
  });
});
