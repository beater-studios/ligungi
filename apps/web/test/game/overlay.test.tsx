// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { find, findAll, openSite, resetSite, server, settle } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, gameView, player, userProfile } from '../support/fixtures.ts';
import { OVERLAY_POLL_MS } from '../../src/pages/OverlayPage.tsx';

beforeEach(resetSite);
afterEach(() => vi.useRealTimers());

const live = (id: string, createdAt: number) => gameSummary({ id, status: 'started', outcome: null, endedAt: null, createdAt });

describe('the streaming overlay', () => {
  it('shows only the board, the hands, the players and the clocks of the live game, from the streamer side, as any spectator sees it', async () => {
    server
      .get(
        '/api/users/bob',
        userProfile(BOB, {
          playing: [live('live0001', Date.UTC(2026, 11, 7, 12)), { ...live('corr0001', Date.UTC(2026, 11, 7, 13)), daysPerMove: 3 }],
        }),
      )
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
    // The live game, not the correspondence one started later, with Bob at the bottom.
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'game:live0001' });
    expect(find('.ruser-bottom').textContent).toContain('bob');
    expect(find('.ruser-top').textContent).toContain('alice');
    expect(findAll('.rclock')).toHaveLength(2);
    expect(document.querySelector('.board-view')).not.toBeNull();
    // Nothing of the player's own view: no draft plan, no move list, no buttons, no fair play signals.
    expect(document.querySelector('.ligungi-draft-queue, .rmoves, .rcontrols, .round__side')).toBeNull();
    expect(findAll('button')).toHaveLength(0);
    expect(server.sent('signals')).toEqual([]);
  });

  it('keeps the last game on screen and moves to the next one once it starts', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let playing = [live('live0001', Date.UTC(2026, 11, 7, 12))];
    server
      .get('/api/users/bob', () => userProfile(BOB, { playing }))
      .get('/api/games/live0001', gameView({ id: 'live0001', you: null }))
      .get('/api/games/live0002', gameView({ id: 'live0002', you: null, players: { white: player(BOB), black: player(ALICE) } }));
    await openSite('/@/bob/overlay');
    expect(find('.ruser-bottom').textContent).toContain('bob');

    playing = [];
    act(() => {
      vi.advanceTimersByTime(OVERLAY_POLL_MS);
    });
    await settle();
    expect(find('.ruser-bottom').textContent).toContain('bob');
    expect(server.sent('sub')).not.toContainEqual({ t: 'sub', topic: 'game:live0002' });

    playing = [live('live0002', Date.UTC(2026, 11, 7, 14))];
    act(() => {
      vi.advanceTimersByTime(OVERLAY_POLL_MS);
    });
    await settle();
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'game:live0002' });
    expect(find('.ruser-bottom').textContent).toContain('bob');
    expect(find('.ruser-bottom .ligungi-emblem-box__side--white')).not.toBeNull();
  });

  it('shows or hides the coordinates as its address says', async () => {
    server.get('/api/users/bob', userProfile(BOB, { playing: [live('live0001', 0)] })).get('/api/games/live0001', gameView({ id: 'live0001', you: null }));
    await openSite('/@/bob/overlay?coords=0');
    expect(document.querySelector('.gg-has-coords')).toBeNull();
    expect(findAll('.gg-coords span')).toHaveLength(0);
  });
});
