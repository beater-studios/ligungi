// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BookmarkedGame, ModeStats, PlayerArenas, PlayerPuzzle, StudyList, UserProfile } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, submit, type } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, perMode, userProfile } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';

const HOUR = 3_600_000;

beforeEach(resetSite);

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);

/** Bob's profile with `games` in his history, the other sections empty. */
const bobWith = (games = [gameSummary()]) => {
  server
    .get('/api/users/bob', userProfile())
    .get('/api/users/bob/games', games)
    .get('/api/users/bob/stats/:mode', {
      mode: 'advanced',
      history: [],
      peak: null,
      lowest: null,
      byColor: { white: { wins: 0, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 } },
      byLength: [],
    } satisfies ModeStats)
    .get('/api/users/bob/arenas', {
      counts: { champion: 0, podium: 0, top: 0, arenas: 0, seasons: 0 },
      seasons: [],
      trophies: [],
      history: [],
    } satisfies PlayerArenas)
    .get('/api/studies', { studies: [], more: false } satisfies StudyList);
};

describe("a player's profile", () => {
  it('shows the player, the rating of each mode played and the finished games', async () => {
    bobWith();
    await openSite('/@/bob', { account: ALICE });
    expect(find('.ligungi-profile__hero').textContent).toContain('bob');
    expect(pageText()).toContain('1620');
    const list = find('.ligungi-game-list');
    expect(list.textContent).toContain('alice');
    expect(list.querySelector('a')?.getAttribute('href')).toBe('/game0001');
  });

  it('says so when the player has no games yet, and when the filters match none', async () => {
    bobWith([]);
    await openSite('/@/bob', { account: ALICE });
    expect(find('.ligungi-profile__games').textContent).toContain('No finished games yet.');
    server.get('/api/users/bob/counts', { games: 0, rated: 0, wins: 0, losses: 0, draws: 0 });
    await openSite('/@/bob?mode=intro', { account: ALICE });
    expect(find('.ligungi-profile__games').textContent).toContain('No games match these filters.');
  });

  it('loads older games after the last one, page by page', async () => {
    const page = Array.from({ length: 20 }, (_, i) => gameSummary({ id: `game${String(i).padStart(4, '0')}`, createdAt: Date.UTC(2026, 11, 1) - i * 60_000 }));
    bobWith(page);
    server.get('/api/users/bob/games', (call) => (call.query.has('before') ? [gameSummary({ id: 'oldgame1', createdAt: Date.UTC(2026, 10, 1) })] : page));
    await openSite('/@/bob', { account: ALICE });
    expect(findAll('.ligungi-game-list > li')).toHaveLength(20);

    await click(button('Load more'));
    const older = server.calls.find((call) => call.path === '/api/users/bob/games' && call.query.has('before'));
    expect(older?.query.get('before')).toBe(String(page[19]!.createdAt));
    expect(findAll('.ligungi-game-list > li')).toHaveLength(21);
    // Fewer than a page came back: there is nothing older.
    expect(button('Load more')).toBeUndefined();
  });

  it('follows and unfollows, with the count of followers from the server', async () => {
    bobWith();
    server
      .post('/api/users/bob/follow', { followed: true, canFollow: true, followers: 4 })
      .delete('/api/users/bob/follow', { followed: false, canFollow: true, followers: 3 });
    await openSite('/@/bob', { account: ALICE });
    await click(button('Follow'));
    expect(server.callsTo('/api/users/bob/follow', 'POST')).toHaveLength(1);
    expect(find('.ligungi-profile__hero').textContent).toContain('4');
    await click(button('Unfollow'));
    expect(server.callsTo('/api/users/bob/follow', 'DELETE')).toHaveLength(1);
  });

  it('blocks only on a second click, and unblocks with one', async () => {
    bobWith();
    server
      .post('/api/users/bob/block', { blocked: true, followed: false, canFollow: false, canChallenge: false, followers: 3 })
      .delete('/api/users/bob/block', { blocked: false, followed: false, canFollow: true, canChallenge: true, followers: 3 });
    await openSite('/@/bob', { account: ALICE });
    await click(button('Block'));
    expect(server.callsTo('/api/users/bob/block')).toEqual([]);
    await click(button('Click again to block'));
    expect(server.callsTo('/api/users/bob/block', 'POST')).toHaveLength(1);
    expect(find('.ligungi-profile__blocked').textContent).not.toBe('');
    // Blocked, the player can neither be followed nor challenged: the buttons stay, disabled.
    expect(button('Follow')?.disabled).toBe(true);
    expect(button('Challenge')?.disabled).toBe(true);

    await click(button('Unblock'));
    expect(server.callsTo('/api/users/bob/block', 'DELETE')).toHaveLength(1);
    expect(document.querySelector('.ligungi-profile__blocked')).toBeNull();
  });

  it('reports the player with a reason and details', async () => {
    bobWith();
    server.post('/api/reports', { ok: true });
    await openSite('/@/bob', { account: ALICE });
    await click(button('Report'));
    await click(findAll<HTMLInputElement>('input[name="report-reason"]').find((radio) => radio.closest('label')?.textContent?.includes('Behavior')));
    await type(find<HTMLTextAreaElement>('#report-details'), 'Insults after the game.');
    await submit(find('form.ligungi-report-form'));
    expect(server.callsTo('/api/reports', 'POST')[0]?.body).toMatchObject({ reason: 'behavior', details: 'Insults after the game.', username: 'bob' });
    expect(pageText()).toContain('Report sent. The moderators will look into it.');
  });

  it('names both players in a bookmarked game of others, and says when one is still being played', async () => {
    const others = {
      white: { name: 'bob', user: BOB, rating: 1480, provisional: false, ratingDiff: 9 },
      black: { name: 'carol', user: { id: 'id-carol', name: 'carol' }, rating: 1500, provisional: false, ratingDiff: -9 },
    };
    const kept = (overrides: Parameters<typeof gameSummary>[0]) => ({ game: gameSummary(overrides), note: '', bookmarkedAt: Date.UTC(2026, 11, 2) });
    server
      .get('/api/users/alice', userProfile(ALICE))
      .get('/api/bookmarks', [
        kept({ id: 'others01', players: others }),
        kept({ id: 'others02', players: others, outcome: { winner: 'black', reason: 'resign' } }),
        kept({ id: 'others03', players: others, outcome: { winner: null, reason: 'agreement' } }),
        kept({ id: 'mine0001', status: 'started', outcome: null, endedAt: null, turn: 'white' }),
        kept({ id: 'mine0002' }),
      ] satisfies BookmarkedGame[]);
    await openSite('/@/alice?bookmarks=1', { account: ALICE });
    const rows = findAll('.ligungi-game-row').map((row) =>
      ['result', 'opponent', 'diff'].map((part) => row.querySelector(`.ligungi-game-row__${part}`)!.textContent!.trim()),
    );
    expect(rows).toEqual([
      ['White won', 'bob vs. carol', ''],
      ['Black won', 'bob vs. carol', ''],
      ['Draw', 'bob vs. carol', ''],
      ['In progress', 'vs bob 1480', '+8'],
      ['Win', 'vs bob 1480', '+8'],
    ]);
    expect(findAll('.ligungi-game-row--loss, .ligungi-game-row--win')).toHaveLength(1);
  });

  it('offers no follow, block or report on the own profile, but the link to edit it and the bookmarks', async () => {
    server
      .get('/api/users/alice', userProfile(ALICE))
      .get('/api/users/alice/games', [])
      .get('/api/bookmarks', [{ game: gameSummary({ id: 'kept0001' }), note: 'A good draft', bookmarkedAt: Date.UTC(2026, 11, 2) }] satisfies BookmarkedGame[]);
    await openSite('/@/alice', { account: ALICE });
    expect(button('Follow')).toBeUndefined();
    expect(button('Block')).toBeUndefined();
    expect(find<HTMLAnchorElement>('.ligungi-profile__actions a[href="/account"]').textContent).toContain('Edit profile');

    await openSite('/@/alice?bookmarks=1', { account: ALICE });
    expect(server.callsTo('/api/bookmarks')).toHaveLength(1);
    expect(find('.ligungi-game-list').textContent).toContain('A good draft');
  });

  it('asks a visitor without an account to sign in to follow', async () => {
    bobWith();
    await openSite('/@/bob');
    expect(find<HTMLAnchorElement>('.ligungi-profile__actions a[href="/login"]')).toBeTruthy();
    expect(button('Block')).toBeUndefined();
  });

  it('says so when the player does not exist', async () => {
    server.get('/api/users/:name', failure(404, 'userNotFound', 'User not found'));
    await openSite('/@/nobody', { account: ALICE });
    expect(find('main .error').textContent).not.toBe('');
  });
});

describe('the contributor mark', () => {
  const open = async (contributions: UserProfile['contributions']) => {
    bobWith();
    server.get('/api/users/bob', userProfile(BOB, { contributions }));
    await openSite('/@/bob', { account: ALICE });
  };

  it('says what the player helped with, and leads to how to contribute', async () => {
    await open(['code', 'translations']);
    const mark = find<HTMLAnchorElement>('.ligungi-profile__identity .ligungi-contributor');
    expect(mark.textContent).toBe('Contributes to ligungi: code and translations');
    expect(mark.getAttribute('href')).toBe('/about');
  });

  it('is not there for everyone else', async () => {
    await open([]);
    expect(findAll('.ligungi-contributor')).toEqual([]);
  });
});

describe('the rating history', () => {
  it('shows the figures of the mode played most and links to the insights', async () => {
    bobWith();
    server.get('/api/users/bob/stats/:mode', {
      mode: 'advanced',
      history: [
        { at: Date.UTC(2026, 10, 1), rating: 1550, change: 50, gameId: 'g1' },
        { at: Date.UTC(2026, 10, 20), rating: 1700, change: 150, gameId: 'g2' },
        { at: Date.UTC(2026, 11, 1), rating: 1620, change: -80, gameId: 'g3' },
      ],
      peak: { rating: 1700, at: Date.UTC(2026, 10, 20) },
      lowest: { rating: 1550, at: Date.UTC(2026, 10, 1) },
      byColor: { white: { wins: 10, draws: 1, losses: 4 }, black: { wins: 8, draws: 1, losses: 6 } },
      byLength: [
        { wins: 5, draws: 0, losses: 2 },
        { wins: 10, draws: 1, losses: 5 },
        { wins: 3, draws: 1, losses: 3 },
      ],
    } satisfies ModeStats);
    await openSite('/@/bob', { account: ALICE });
    // The games come first; the history is the other tab, loaded only when opened.
    expect(document.querySelector('.ligungi-history')).toBeNull();
    expect(server.callsTo('/api/users/bob/stats/advanced')).toHaveLength(0);
    await click(find('.ligungi-profile__tabs a[href="/@/bob?view=history"]'));
    expect(server.callsTo('/api/users/bob/stats/advanced')).toHaveLength(1);
    expect(find('.ligungi-profile__tabs [aria-current="page"]').textContent).toContain('Rating history');
    expect(document.querySelector('.ligungi-profile__games')).toBeNull();
    const history = find('.ligungi-history');
    expect(history.textContent).toContain('1700');
    expect(history.textContent).toContain('1550');
    expect(history.querySelector('a[href="/@/bob/insights?mode=advanced"]')).toBeTruthy();
  });

  it('has no tabs while the player has no rated game, only the games', async () => {
    bobWith([]);
    server.get('/api/users/bob', userProfile(BOB, { ratings: perMode({ rating: 1500, deviation: 350, games: 0, provisional: true }) }));
    await openSite('/@/bob?view=history', { account: ALICE });
    expect(document.querySelector('.ligungi-profile__tabs')).toBeNull();
    expect(document.querySelector('.ligungi-history')).toBeNull();
    expect(find('.ligungi-profile__games h2').className).toBe('');
  });
});

describe('who is playing', () => {
  it('shows a game the player is in now, with a link to watch it', async () => {
    bobWith();
    server.get(
      '/api/users/bob',
      userProfile(BOB, { playing: [gameSummary({ id: 'live0001', status: 'started', outcome: null, endedAt: null, turn: 'white' })] }),
    );
    await openSite('/@/bob', { account: ALICE });
    expect(find<HTMLAnchorElement>('.ligungi-live-strip a').getAttribute('href')).toBe('/live0001');
    expect(find('.ligungi-live-strip .ligungi-live-badge').textContent).toBe('Live');
  });

  it('sums up the correspondence games in one line, with a tab that lists them, those waiting on the player first', async () => {
    bobWith();
    const going = (id: string, deadlineIn: number, waitingOn: readonly ('white' | 'black')[]) =>
      gameSummary({
        id,
        status: 'started',
        outcome: null,
        endedAt: null,
        timeControl: null,
        daysPerMove: 3,
        turn: waitingOn[0] ?? 'white',
        waitingOn,
        deadlineIn,
      });
    server.get(
      '/api/users/bob',
      userProfile(BOB, {
        playing: [
          going('corr0001', 3 * HOUR, ['white']),
          going('corr0002', 2 * HOUR, ['black']),
          going('corr0003', 9 * HOUR, ['black']),
          gameSummary({ id: 'live0001', status: 'started', outcome: null, endedAt: null, turn: 'white' }),
        ],
      }),
    );
    await openSite('/@/bob', { account: ALICE });
    const strips = findAll('.ligungi-live-strip');
    expect(strips).toHaveLength(2);
    expect(strips[0]!.querySelector('a')!.getAttribute('href')).toBe('/live0001');
    expect(strips[1]!.querySelector('.ligungi-live-badge')!.classList.contains('is-correspondence')).toBe(true);
    expect(strips[1]!.querySelector('.ligungi-live-strip__text')!.textContent).toBe("3 games in progress · 2 waiting for bob's move");
    const tab = find<HTMLAnchorElement>('.ligungi-profile__games-head a[href="/@/bob?playing=1"]');
    expect(tab.textContent).toBe('In progress 3');
    await click(strips[1]!.querySelector('a')!);
    expect(location.search).toBe('?playing=1');
    expect(find('.ligungi-profile__games-head a.active').textContent).toBe('In progress 3');
    expect(findAll('.ligungi-history-filters')).toHaveLength(0);
    const rows = findAll<HTMLAnchorElement>('.ligungi-profile__playing a');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual(['/corr0002', '/corr0003', '/corr0001']);
    expect(rows.map((row) => row.querySelector('.ligungi-game-row__result')!.textContent)).toEqual(['To move', 'To move', 'Waiting']);
    expect(rows[0]!.classList.contains('is-their-move')).toBe(true);
    expect(rows[0]!.querySelector('.ligungi-game-row__date')!.textContent).toContain('left');
  });
});

describe("the puzzles from a player's games", () => {
  const puzzle = (n: number, overrides: Partial<PlayerPuzzle> = {}): PlayerPuzzle => ({
    id: `0000000${n}`,
    mode: 'advanced',
    color: 'black',
    kind: 'mate',
    moves: 2,
    rating: 1400 + n,
    ownSide: true,
    solved: false,
    ...overrides,
  });

  it('show what each asks and which the viewer solved, the first ones until asked for all', async () => {
    const list = [puzzle(0, { solved: true }), puzzle(1, { kind: 'material', ownSide: false }), ...[2, 3, 4, 5, 6, 7].map((n) => puzzle(n))];
    server.get('/api/users/:name', userProfile()).get('/api/users/:name/puzzles', list);
    await openSite('/@/bob', { account: ALICE });
    const links = () => findAll('a[href^="/puzzles/0000000"]');
    expect(links()).toHaveLength(6);
    expect(links()[0]!.textContent).toContain('Black to play and mate in 2');
    expect(links()[0]!.textContent).toContain('Solved');
    expect(links()[1]!.textContent).toContain('Black to play and win material');
    expect(links()[1]!.textContent).toContain("From the opponent's side");
    expect(links()[1]!.textContent).not.toContain('Solved');
    expect(pageText()).toContain('1 of 8 solved');
    await click(findAll('button').find((button) => button.textContent === 'Show all 8'));
    expect(links()).toHaveLength(8);
  });

  it('are not mentioned when there are none, and count what the browser solved without an account', async () => {
    server.get('/api/users/:name', userProfile()).get('/api/users/:name/puzzles', []);
    await openSite('/@/bob', { account: ALICE });
    expect(pageText()).not.toContain('Puzzles from games');
    await resetSite();
    localStorage.setItem('ligungi.puzzlesSolved', JSON.stringify(['00000001']));
    server.get('/api/users/:name', userProfile()).get('/api/users/:name/puzzles', [puzzle(0), puzzle(1)]);
    await openSite('/@/bob');
    expect(pageText()).toContain('1 of 2 solved');
  });
});

describe('the order of a profile', () => {
  const before = (first: string, second: string) => Boolean(find(first).compareDocumentPosition(find(second)) & Node.DOCUMENT_POSITION_FOLLOWING);
  const withDragon = userProfile(BOB, { achievements: [{ id: 'dragon', at: Date.UTC(2026, 11, 12), game: null }] });

  it('puts what the player won before their games, also while filtering them', async () => {
    server.get('/api/users/:name', withDragon).get('/api/users/:name/games', [gameSummary()]);
    await openSite('/@/bob', { account: ALICE });
    expect(before('.ligungi-achievements', '.ligungi-profile__games')).toBe(true);
    await click(findAll('.ligungi-profile__games .ligungi-chip').find((chip) => chip.textContent === 'Advanced'));
    expect(window.location.search).toBe('?mode=advanced');
    expect(before('.ligungi-achievements', '.ligungi-profile__games')).toBe(true);
  });

  it('puts the games first when the link asked for some of them', async () => {
    server.get('/api/users/:name', withDragon).get('/api/users/:name/games', [gameSummary()]);
    await openSite('/@/bob?vs=alice', { account: ALICE });
    expect(before('.ligungi-profile__games', '.ligungi-achievements')).toBe(true);
    // Anything else in the address asks for no games.
    await resetSite();
    server.get('/api/users/:name', withDragon).get('/api/users/:name/games', [gameSummary()]);
    await openSite('/@/bob?lang=en', { account: ALICE });
    expect(before('.ligungi-achievements', '.ligungi-profile__games')).toBe(true);
  });

  it('moves the achievements up beside who the player is in one column', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width: 979'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    server.get('/api/users/:name', withDragon);
    await openSite('/@/bob', { account: ALICE });
    vi.unstubAllGlobals();
    expect(findAll('.ligungi-achievements')).toHaveLength(1);
    expect(before('.ligungi-achievements', '.ligungi-profile__ratings')).toBe(true);
    expect(find('.ligungi-achievements a[href="/achievements"]').textContent).toBe('See all');
  });
});
