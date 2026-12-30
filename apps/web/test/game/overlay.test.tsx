// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { find, findAll, openSite, resetSite, server } from '../support/site.tsx';
import { ALICE, BOB, gameView, player } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { OVERLAY_POLL_MS, PLAYING_POLL_MS } from '../../src/pages/OverlayPage.tsx';

beforeEach(resetSite);
afterEach(() => vi.useRealTimers());

/** What `settle` does, with the clock the test moves: answers, effects and renders, but none of the page's waits. */
const flush = async (until: () => boolean = () => true) => {
  for (let i = 0; i < 20 || (i < 500 && !until()); i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      // An answer's body is read off the clock, by the event loop itself.
      await new Promise((resolve) => setImmediate(resolve));
    });
  }
};
/** Opens the overlay with a clock the test moves. */
const openTimed = async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const opening = openSite('/@/bob/overlay');
  await flush();
  await opening;
};

describe('the streaming overlay', () => {
  it('shows only the board, the hands, the players and the clocks of the live game, from the streamer side, as any spectator sees it', async () => {
    server
      .get('/api/users/bob/live', { gameId: 'live0001' })
      // Bob is signed in where the overlay runs: the server sends his own view, draft plan included.
      .get(
        '/api/games/live0001',
        gameView({ id: 'live0001', you: 'black', players: { white: player(ALICE), black: player(BOB) }, daysPerMove: null, draftQueue: ['d'] }),
      );
    await openSite('/@/bob/overlay', { account: BOB });

    expect(document.body.classList.contains('ligungi-overlay')).toBe(true);
    expect(document.querySelector('#top')).toBeNull();
    expect(document.querySelector('.ligungi-footer')).toBeNull();
    expect(find('h1').textContent).toBe('Stream overlay of bob');
    expect(document.title).toBe('Stream overlay of bob · ligungi');
    // Bob at the bottom.
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'game:live0001' });
    expect(find('.ruser-bottom').textContent).toContain('bob');
    expect(find('.ruser-top').textContent).toContain('alice');
    expect(findAll('.rclock')).toHaveLength(2);
    expect(document.querySelector('.board-view')).not.toBeNull();
    // Nothing of the player's own view: no draft plan, no move list, no buttons, no fair play signals.
    expect(document.querySelector('.ligungi-move-queue, .rmoves, .rcontrols, .round__side')).toBeNull();
    expect(findAll('button')).toHaveLength(0);
    expect(server.sent('signals')).toEqual([]);
  });

  it('keeps the last game on screen and moves to the next one once it starts', async () => {
    let gameId: string | null = 'live0001';
    server
      .get('/api/users/bob/live', () => ({ gameId }))
      .get('/api/games/live0001', gameView({ id: 'live0001', you: null }))
      .get('/api/games/live0002', gameView({ id: 'live0002', you: null, players: { white: player(BOB), black: player(ALICE) } }));
    await openTimed();
    await flush(() => document.querySelector('.ruser-bottom') !== null);
    expect(find('.ruser-bottom').textContent).toContain('bob');

    gameId = null;
    await vi.advanceTimersByTimeAsync(PLAYING_POLL_MS);
    await flush();
    expect(find('.ruser-bottom').textContent).toContain('bob');
    expect(server.sent('sub')).not.toContainEqual({ t: 'sub', topic: 'game:live0002' });

    gameId = 'live0002';
    await vi.advanceTimersByTimeAsync(OVERLAY_POLL_MS);
    await flush(() => document.querySelector('.ruser-bottom .ligungi-emblem-box__side--white') !== null);
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'game:live0002' });
    expect(find('.ruser-bottom').textContent).toContain('bob');
    expect(find('.ruser-bottom .ligungi-emblem-box__side--white')).not.toBeNull();
  });

  it('asks less and less often while the server does not answer, and not again about a player who does not exist', async () => {
    const asked = () => server.callsTo('/api/users/bob/live').length;
    let answer = failure(500, 'internal');
    server.get('/api/users/bob/live', () => answer);
    await openTimed();
    expect(asked()).toBe(1);
    await vi.advanceTimersByTimeAsync(OVERLAY_POLL_MS * 2);
    expect(asked()).toBe(2);
    await vi.advanceTimersByTimeAsync(OVERLAY_POLL_MS * 2);
    expect(asked()).toBe(2);
    await vi.advanceTimersByTimeAsync(OVERLAY_POLL_MS * 2);
    expect(asked()).toBe(3);
    answer = failure(404, 'userNotFound');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(asked()).toBe(4);
  });

  it('shows or hides the coordinates as its address says', async () => {
    server.get('/api/users/bob/live', { gameId: 'live0001' }).get('/api/games/live0001', gameView({ id: 'live0001', you: null }));
    await openSite('/@/bob/overlay?coords=0');
    expect(document.querySelector('.gg-has-coords')).toBeNull();
    expect(findAll('.gg-coords span')).toHaveLength(0);
  });
});
