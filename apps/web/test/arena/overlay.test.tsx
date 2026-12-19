// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ArenaList, ArenaPlayerLook, ArenaStanding, ArenaSummary, ArenaView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board } = await import('../support/board.ts');
const { FakeWebSocket } = await import('../support/server.ts');
import { followGames, gameAfter, NEXT_GAME_MS, NO_GAME, overlayArena, pageOf, RESULT_MS } from '../../src/arena/overlay.ts';
import { holiday } from '../../src/holiday/holiday.ts';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { failure } from '../support/server.ts';
import { ALICE, BOB, gameSummary, gameView, player, user } from '../support/fixtures.ts';

const MINUTE = 60_000;

const standing = (rank: number, account: typeof ALICE, over: Partial<ArenaStanding> = {}): ArenaStanding => ({
  rank,
  user: account,
  rating: 1600 - rank * 20,
  provisional: false,
  score: 0,
  games: 0,
  wins: 0,
  performance: null,
  fire: false,
  sheet: [],
  state: null,
  trophy: null,
  tiebreak: null,
  ...over,
});

const people = (n: number) => [ALICE, BOB, ...Array.from({ length: 40 }, (_, i) => user(`p${i}`))].slice(0, n).map((u, i) => standing(i + 1, u));

const arena = (over: Partial<ArenaView> = {}): ArenaView => ({
  id: 'arena001',
  status: 'created',
  mode: 'advanced',
  timeControl: { initial: 600, increment: 5 },
  rated: true,
  durationMinutes: 180,
  minPlayers: 4,
  startsAt: Date.now() + 10 * MINUTE,
  startedAt: null,
  endsAt: null,
  finishedAt: null,
  season: 'S0',
  players: 0,
  standings: [],
  games: [],
  you: null,
  ...over,
});

const running = (over: Partial<ArenaView> = {}) =>
  arena({ status: 'started', startsAt: Date.now() - MINUTE, startedAt: Date.now() - MINUTE, endsAt: Date.now() + 120 * MINUTE, ...over });

const summary = (view: ArenaView): ArenaSummary => ({ ...view, joined: view.standings.length, winner: null });

const open = async (view: ArenaView, { next = null, path = '/arena/overlay' }: { next?: ArenaView | null; path?: string } = {}) => {
  const over = view.status === 'finished' || view.status === 'canceled';
  const looks: ArenaPlayerLook[] = [{ user: ALICE, look: { emblem: null, title: null }, country: 'br' }];
  server
    .get('/api/arena', { current: over ? next : view, recent: over ? [summary(view)] : [] } satisfies ArenaList)
    .get('/api/arena/:id', view)
    .get('/api/arena/:id/players', looks);
  await openSite(path);
  await settle();
};

const push = (view: ArenaView) => act(() => server.push({ t: 'arena', arena: view }));

beforeEach(resetSite);
afterEach(() => vi.useRealTimers());

describe('what the Arena overlay follows', () => {
  it('shows the Arena running, the one just over for a while, or the next', () => {
    const next = arena({ id: 'next0001' });
    const ended = summary(arena({ id: 'ended001', status: 'finished', finishedAt: 1_000_000 }));
    expect(overlayArena({ current: next, recent: [ended] }, 1_000_000 + RESULT_MS - 1)).toBe('ended001');
    expect(overlayArena({ current: next, recent: [ended] }, 1_000_000 + RESULT_MS)).toBe('next0001');
    expect(overlayArena({ current: running(), recent: [ended] }, 1_000_001)).toBe('arena001');
    expect(overlayArena({ current: null, recent: [ended] }, 1_000_000 + RESULT_MS)).toBe('ended001');
    expect(overlayArena({ current: null, recent: [] }, 0)).toBeNull();
  });

  it('keeps a game until it ends and its result for a moment', () => {
    const first = followGames(NO_GAME, ['a', 'b'], 0);
    expect(first.game).toBe('a');
    // A stronger game starts: the one on screen stays.
    expect(followGames(first, ['z', 'a', 'b'], 1)).toBe(first);
    const over = followGames(first, ['z', 'b'], 100);
    expect(over).toEqual({ game: 'a', overAt: 100, last: null });
    expect(followGames(over, ['z', 'b'], 99 + NEXT_GAME_MS)).toBe(over);
    expect(followGames(over, ['z', 'b'], 100 + NEXT_GAME_MS)).toEqual({ game: 'z', overAt: null, last: 'a' });
    expect(followGames(over, [], 100 + NEXT_GAME_MS)).toEqual({ game: null, overAt: null, last: 'a' });
  });

  it('goes through every other game and every page of a list', () => {
    expect([gameAfter(['a', 'b', 'c'], 'a'), gameAfter(['a', 'b', 'c'], 'c'), gameAfter(['a'], 'a'), gameAfter([], 'a'), gameAfter(['b'], 'a')]).toEqual([
      'b',
      'a',
      null,
      null,
      'b',
    ]);
    expect([0, 10_000, 20_000].map((now) => pageOf([1, 2, 3], 2, now))).toEqual([[1, 2], [3], [1, 2]]);
    expect(pageOf([], 2, 10_000)).toEqual([]);
  });
});

describe('the Arena overlay', () => {
  it('counts down with who joined, alone on the page, and in a grid when many did', async () => {
    await open(arena({ standings: people(5) }));
    expect(document.querySelector('#top, .ligungi-footer')).toBeNull();
    expect(document.title).toBe('Weekly Arena on stream · ligungi');
    expect(find('.countdown strong').textContent).toMatch(/^(10:00|9:5\d)$/);
    expect(pageText()).toContain('UTC · 3 hours · at least 4 players');
    expect(pageText()).toContain('Joined (5)');
    expect(find('.joined li').textContent).toContain('alice');
    expect(find('.joined li .ligungi-flag').getAttribute('src')).toBeTruthy();

    push(arena({ standings: people(30) }));
    await settle();
    expect(findAll('.joined .grid li')).toHaveLength(24);
    expect(pageText()).toContain('and 6 more');
  });

  it('says how many players are missing once the time comes, and that it was canceled', async () => {
    const startsAt = Date.now() - 3 * MINUTE;
    await open(arena({ startsAt, standings: people(3) }));
    expect(find('.countdown strong').textContent).toBe('3 of 4');
    expect(pageText()).toContain('One more player and it starts right away');
    expect(pageText()).toMatch(/Canceled in (7:00|6:5\d)/);

    await resetSite();
    const next = arena({ id: 'next0001', startsAt: Date.UTC(2099, 11, 26, 18) });
    await open(arena({ status: 'canceled', startsAt, finishedAt: Date.now(), standings: people(3) }), { next });
    expect(pageText()).toContain('This Arena was canceled');
    expect(pageText()).toContain('It needs at least 4 players, and 3 joined.');
    expect(pageText()).toContain('December 26');
    expect(pageText()).toContain('18:00 UTC');
  });

  it('shows the strongest game and another one, which a click brings up', async () => {
    const CAROL = user('carol');
    const DAVE = user('dave');
    server
      .get('/api/games/game0001', gameView({ id: 'game0001', you: null, players: { white: player(ALICE), black: player(BOB) } }))
      .get('/api/games/game0002', gameView({ id: 'game0002', you: null, players: { white: player(CAROL), black: player(DAVE) } }));
    const games = ['game0001', 'game0002'].map((id) => gameSummary({ id, status: 'started', outcome: null }));
    const standings = people(16).map((s) => ({ ...s, score: s.rank === 1 ? 1 : 0, state: 'playing' as const }));
    await open(running({ games, standings }));
    expect(findAll('.player .name').map((name) => name.textContent)).toEqual(['bob', 'alice']);
    expect(find('.player:last-child').textContent).toContain('1st · 1 pt');
    expect(findAll('.aside-standings li')).toHaveLength(5);
    expect(pageText()).toContain('and 11 more');

    await click(find('.small-game button'));
    await settle();
    expect(findAll('.player .name').map((name) => name.textContent)).toEqual(['dave', 'carol']);

    push(running({ games: games.slice(1), standings }));
    await settle();
    expect(document.querySelector('.small-game')).toBeNull();
    expect(findAll('.aside-standings li')).toHaveLength(12);
  });

  it('shows only the Arena champion title, and who went berserk', async () => {
    server.get(
      '/api/games/game0001',
      gameView({
        id: 'game0001',
        you: null,
        players: {
          white: player(ALICE, { look: { emblem: null, title: 'arenaChampion' } }),
          black: player(BOB, { look: { emblem: null, title: 'unstoppable' } }),
        },
        berserk: { white: false, black: true },
      }),
    );
    const games = [gameSummary({ id: 'game0001', status: 'started', outcome: null })];
    await open(running({ games, standings: people(2).map((s) => ({ ...s, state: 'playing' as const })) }));
    const [black, white] = findAll('.player');
    expect(white!.querySelector('.tags')?.textContent).toBe('Arena Champion');
    expect(white!.querySelector('.ligungi-berserk-tag')).toBeNull();
    // Another title stays off the stream; going berserk shows, with its swords.
    expect(black!.querySelector('.ligungi-title')).toBeNull();
    expect(black!.querySelector('.ligungi-berserk-tag')?.textContent).toBe('Berserk');
    expect(black!.querySelector('.ligungi-berserk-tag')?.getAttribute('data-icon')).toBeTruthy();
  });

  it('numbers the last moves by round, as the game page does', async () => {
    const moves =
      'M*e1 M*b9 P*d3 P*b7 P*e3 P*c7 P*f3 F*d8 N*e2 P*b7 N*d3 F*a9 N*e3 T*a9 R*d1 P*c9 R*f1 R*a7 Y*f3 A*b7 S*e2 done J*e2 a7a5 Y*f3 N*a5 f3b7x A*a9 b7d5 a5a2 e1d1= a2a1 P*f1 K*d8 d1f1= S*i5 G*d1'.split(
        ' ',
      );
    server.get('/api/games/game0001', gameView({ id: 'game0001', you: null, moves }));
    const games = [gameSummary({ id: 'game0001', status: 'started', outcome: null })];
    await open(running({ games, standings: people(2).map((s) => ({ ...s, state: 'playing' as const })) }));
    // 37 moves: the last three rounds are the 17th to the 19th, where Black has not answered yet.
    const rounds = findAll('.moves li');
    expect(rounds.map((round) => round.querySelector('.number')?.textContent)).toEqual(['17', '18', '19']);
    expect(rounds.map((round) => round.querySelectorAll('.move').length)).toEqual([2, 2, 2]);
    expect(rounds[2]!.querySelectorAll('.move')[1]!.textContent).toBe('');
    expect(findAll('.moves .current')).toEqual([rounds[2]!.querySelector('.move')]);
  });

  it('goes back through the moves with the keys, the wheel and a click, and says so over the board', async () => {
    const moves =
      'M*e1 M*b9 P*d3 P*b7 P*e3 P*c7 P*f3 F*d8 N*e2 P*b7 N*d3 F*a9 N*e3 T*a9 R*d1 P*c9 R*f1 R*a7 Y*f3 A*b7 S*e2 done J*e2 a7a5 Y*f3 N*a5 f3b7x A*a9 b7d5 a5a2 e1d1= a2a1 P*f1 K*d8 d1f1= S*i5 G*d1'.split(
        ' ',
      );
    server.get('/api/games/game0001', gameView({ id: 'game0001', you: null, moves }));
    const games = [gameSummary({ id: 'game0001', status: 'started', outcome: null })];
    await open(running({ games, standings: people(2).map((s) => ({ ...s, state: 'playing' as const })) }));
    const key = (name: string) =>
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: name, cancelable: true }));
      });
    const numbers = () => findAll('.moves .number').map((n) => n.textContent);
    expect(document.querySelector('.review')).toBeNull();

    // One move back: Black's 18th.
    key('ArrowLeft');
    await settle();
    expect(find('.review').textContent).toBe('Looking back · move 18');
    expect(numbers()).toEqual(['16', '17', '18']);
    expect(find('.moves .current')).toBe(findAll('.moves li')[2]!.querySelectorAll('.move')[1]);

    key('Home');
    await settle();
    expect(find('.review').textContent).toBe('Looking back · start');
    expect(numbers()).toEqual(['1', '2', '3']);
    expect(document.querySelector('.moves .current')).toBeNull();

    // The wheel goes a move at a time, and a click on a move shows the board after it.
    await act(() => {
      find('.moves').dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    });
    await settle();
    expect(find('.review').textContent).toBe('Looking back · move 1');
    await click(findAll('.moves li')[1]!.querySelector('.move'));
    expect(find('.review').textContent).toBe('Looking back · move 2');

    // The game goes on underneath; a click on the sign comes back to it.
    await click(find('.review'));
    expect(document.querySelector('.review')).toBeNull();
    expect(numbers()).toEqual(['17', '18', '19']);

    // Keys pressed faster than the page renders all count: three back from the 37th move is Black's 17th.
    for (let i = 0; i < 3; i++) key('ArrowLeft');
    await settle();
    expect(find('.review').textContent).toBe('Looking back · move 17');
  });

  it('lets the commentator draw arrows, gone with the next move', async () => {
    const game = gameView({ id: 'game0001', you: null });
    server.get('/api/games/game0001', game);
    const games = [gameSummary({ id: 'game0001', status: 'started', outcome: null })];
    await open(running({ games, standings: people(2).map((s) => ({ ...s, state: 'playing' as const })) }));
    expect(board.movable).toBeNull();
    await act(() => board.onDraw!({ kind: 'arrow', from: 40, to: 31 }));
    expect(board.shapes).toEqual([{ kind: 'arrow', from: 40, to: 31 }]);
    await act(() => server.push({ t: 'game', game: { ...game, moves: ['M*e1'] } }));
    await settle();
    expect(board.shapes).toEqual([]);
  });

  it('shows who is playing, waiting or paused beside the standings, and only watches', async () => {
    const standings = people(4).map((s, i) => ({ ...s, state: (['playing', 'waiting', 'paused', 'away'] as const)[i]! }));
    server.get('/api/games/game0001', gameView({ id: 'game0001', you: null }));
    await open(running({ games: [gameSummary({ id: 'game0001', status: 'started', outcome: null })], standings }));
    expect(findAll('.aside-standings li .state-mark').map((mark) => mark.getAttribute('aria-label'))).toEqual(['Playing', 'Waiting', 'Paused', null]);
    expect(find('.aside-standings .legend').textContent).toBe('PlayingWaitingPaused');
    // Its connection only watches, so the server does not take it for the player on the Arena page.
    expect(FakeWebSocket.opened.at(-1)!.url).toMatch(/\/ws\?watch=1$/);
  });

  it('keeps the game its address names', async () => {
    server.get('/api/games/pinned01', gameView({ id: 'pinned01', you: null, status: 'ended', outcome: { winner: 'white', reason: 'mate' } }));
    await open(arena({ standings: people(2) }), { path: '/arena/overlay?game=pinned01' });
    expect(find('.result').textContent).toContain('White wins');
    expect(document.querySelector('.small-game')).toBeNull();

    // A code typed wrong says so instead of leaving the picture empty.
    await resetSite();
    server.get('/api/games/wrong001', failure(404, 'gameNotFound'));
    await open(arena(), { path: '/arena/overlay?game=wrong001' });
    expect(find('.result').textContent).toBe('Game not found.');
  });

  it('shows the standings, and the game that ended, when nobody is playing', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    server.get('/api/games/game0001', () => gameView({ id: 'game0001', you: null, status: 'ended', outcome: { winner: 'black', reason: 'resign' } }));
    const standings = people(3).map((s) => ({ ...s, state: 'waiting' as const }));
    await open(running({ standings, games: [gameSummary({ id: 'game0001', status: 'started', outcome: null })] }));
    push(running({ standings }));
    await settle();
    expect(document.querySelector('.screen.game')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(NEXT_GAME_MS + 2000);
    });
    await settle();
    expect(find('.last-game .score').textContent).toContain('0 - 1');
    expect(findAll('.table li')).toHaveLength(3);
    expect(pageText()).toContain('Keep ligungi.org/arena open to be paired.');

    push(running({ standings, endsAt: Date.now() + 5 * MINUTE }));
    await settle();
    expect(pageText()).toContain('Pairings are closed');
  });

  it('asks for the emblems again when the Arena ends, since the gold color leaves the last champion', async () => {
    const standings = people(4).map((s) => ({ ...s, games: 3 }));
    await open(running({ standings }));
    const emblem = { symbol: 'bell', color: 'charcoal', pattern: 'plain', frame: 'gold' } as const;
    server.get('/api/arena/:id/players', [{ user: ALICE, look: { emblem, title: null }, country: null }] satisfies ArenaPlayerLook[]);
    const asked = server.callsTo('/api/arena/arena001/players').length;
    push(running({ standings, status: 'finished', finishedAt: Date.now() }));
    await settle();
    expect(server.callsTo('/api/arena/arena001/players')).toHaveLength(asked + 1);
    expect(findAll('.podium .ligungi-emblem')).toHaveLength(1);
  });

  it('ends with the podium, the trophies won and the next date', async () => {
    const standings = people(4).map((s) => ({
      ...s,
      score: 8 - s.rank * 2,
      games: s.rank === 4 ? 0 : 3,
      sheet: [{ points: 4, doubled: true, berserk: false }],
      trophy: s.rank === 1 ? ('arenaChampion' as const) : null,
    }));
    await open(arena({ status: 'finished', startsAt: Date.now() - 200 * MINUTE, finishedAt: Date.now(), players: 3, standings }), {
      next: arena({ id: 'next0001', startsAt: Date.UTC(2099, 11, 26, 18) }),
    });
    expect(findAll('.step .name').map((name) => name.textContent)).toEqual(['bob', 'alice', 'p0']);
    expect(findAll('.step')[1]!.textContent).toContain('6 points');
    // Whoever joined and did not play is left out.
    expect(findAll('.table li')).toHaveLength(3);
    expect(find('footer').textContent).toContain('December 26');
  });
});

describe('during the holidays', () => {
  it('has the sky behind it and the logo of the New Year', async () => {
    const logo = () => find<HTMLImageElement>('.stage > header > img').src;
    await act(() => holiday.set('newYear'));
    await open(arena());
    expect(find('.ligungi-arena-overlay .ligungi-sky').className).toContain('ligungi-sky--newYear');
    const festive = logo();
    await act(() => holiday.set(null));
    expect(document.querySelector('.ligungi-arena-overlay .ligungi-sky')).toBeNull();
    expect(logo()).not.toBe(festive);
  });
});
