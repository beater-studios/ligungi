// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { ALICE, BOB, gameView } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';

beforeEach(resetSite);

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
