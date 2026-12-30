// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  SUGGESTED_TIME,
  TIME_PRESETS,
  previousDay,
  sameTimeControl,
  type DailyPuzzle,
  type GameSettings,
  type LobbyView,
  type SeekView,
} from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, me, player, tvGame, NO_LOOK } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { navigate } from '../../src/core/router.ts';
import { logout } from '../../src/core/session.ts';
import { ENGLISH } from '../../src/i18n/messages.ts';
import { addLocalDailyDay, localDailyDays } from '../../src/puzzles/dailyDays.ts';

beforeEach(resetSite);
afterEach(() => vi.useRealTimers());

// After the dates the fixtures use and outside every date the site dresses up for or points to the year in review on.
const ORDINARY_DAY = Date.UTC(2026, 11, 15);
const pinDate = (now: number) => {
  // Only the date: timeouts keep running, so the page still settles.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
};

const settings = (overrides: Partial<GameSettings> = {}): GameSettings => ({
  mode: 'advanced',
  rated: true,
  timeControl: TIME_PRESETS[1]!,
  daysPerMove: null,
  color: 'random',
  freeDraft: false,
  doneWithLast: false,
  fullDraft: false,
  afterDraft: 'first',
  blindDraft: false,
  partialBetrayal: false,
  randomFirst: false,
  ...overrides,
});

const seek = (id: string, overrides: Partial<SeekView> = {}): SeekView => ({
  id,
  settings: settings(),
  player: { name: 'bob', user: BOB, rating: 1600, provisional: false, look: NO_LOOK },
  mine: false,
  createdAt: Date.UTC(2026, 11, 5),
  ...overrides,
});

const lobby = (seeks: SeekView[]): LobbyView => ({ seeks, playing: 3, online: 12 });
const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const pools = () => findAll<HTMLButtonElement>('.ligungi-pool');

describe('the home page', () => {
  it('shows a visitor the quick games, unrated, with how many wait in each, and the open games', async () => {
    server.get(
      '/api/lobby',
      lobby([seek('seek0001', { settings: settings({ rated: false }) }), seek('seek0002', { settings: settings({ timeControl: null, daysPerMove: 3 }) })]),
    );
    await openSite('/');
    expect(pools()).toHaveLength(TIME_PRESETS.length);
    expect(pools()[1]!.textContent).toContain('Casual');
    expect(pools()[1]!.querySelector('.ligungi-pool__waiting')?.textContent).toBe('1 waiting');
    expect(pools()[0]!.querySelector('.ligungi-pool__waiting')?.textContent).toBe('nobody waiting');
    const suggested = TIME_PRESETS.findIndex((tc) => sameTimeControl(tc, SUGGESTED_TIME.advanced));
    expect(findAll('.ligungi-pool--suggested')).toEqual([pools()[suggested]]);
    expect(pools()[suggested]!.querySelector('.ligungi-pool__suggested')?.textContent).toBe('Suggested');
    expect(find('.ligungi-home__newcomer').textContent).toContain('New to Gungi?');
    expect(find('.ligungi-home__account a').getAttribute('href')).toBe('/signup');

    // Live games and correspondence ones are listed apart.
    expect(findAll('.ligungi-seek')).toHaveLength(1);
    await click(findAll('.ligungi-home__open-tabs button')[1]);
    expect(findAll('.ligungi-seek')).toHaveLength(1);
    expect(find('.ligungi-seek__time').textContent).toContain('3');
  });

  it('keeps the open games up to date over the socket, and joins one', async () => {
    server.get('/api/lobby', lobby([])).post('/api/seeks/:id/accept', { gameId: 'game0001' });
    await openSite('/', { account: ALICE });
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'lobby' });
    expect(pageText()).toContain('No open games.');
    server.push({ t: 'lobby', lobby: lobby([seek('seek0003')]) });
    await settle();
    await click(button('Join'));
    expect(server.callsTo('/api/seeks/seek0003/accept', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/game0001');
  });

  it('asks for one quick game however many times it is clicked, and offers them again when it fails', async () => {
    server.get('/api/lobby', lobby([])).post('/api/seeks', { seekId: 'seek0009' });
    await openSite('/', { account: ALICE });
    const pool = pools()[0]!;
    await act(() => {
      pool.click();
      pool.click();
      pools()[1]!.click();
    });
    await settle();
    expect(server.callsTo('/api/seeks', 'POST')).toHaveLength(1);
    // Until the lobby shows the player waiting.
    expect(pools().every((one) => one.disabled)).toBe(true);

    await resetSite();
    server.get('/api/lobby', lobby([])).post('/api/seeks', failure(429, 'tooManySeeks'));
    await openSite('/', { account: ALICE });
    await click(pools()[0]);
    expect(find('.ligungi-home__error').textContent).toBe(ENGLISH.errors.tooManySeeks);
    expect(pools().some((one) => one.disabled)).toBe(false);
  });

  it('says why joining failed', async () => {
    server.get('/api/lobby', lobby([seek('seek0004')])).post('/api/seeks/:id/accept', failure(409, 'seekNotFound', 'Seek not found'));
    await openSite('/', { account: ALICE });
    await click(button('Join'));
    expect(find('.ligungi-home__error').textContent).toBe('Seek not found.');
    expect(window.location.pathname).toBe('/');
  });

  it('seeks a rated quick game in the mode picked, waits for it, and cancels it after asking', async () => {
    server.get('/api/lobby', lobby([])).post('/api/seeks', { seekId: 'seek0005' }).delete('/api/seeks/:id', { ok: true });
    await openSite('/', { account: ALICE });
    expect(document.querySelector('.ligungi-home__newcomer')).toBeNull();
    await click(findAll('.ligungi-home__modes button').find((element) => element.textContent === 'Beginner'));
    expect(localStorage.getItem('ligungi.quickMode')).toBe('beginner');
    expect(pools()[0]!.textContent).toContain('Rated');
    await click(pools()[0]);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toEqual({
      mode: 'beginner',
      rated: true,
      timeControl: TIME_PRESETS[0],
      color: 'random',
      freeDraft: false,
    });

    const mine = seek('seek0005', {
      mine: true,
      player: { name: 'alice', user: ALICE, rating: 1500, provisional: false, look: NO_LOOK },
      settings: settings({ mode: 'beginner', timeControl: TIME_PRESETS[0]! }),
    });
    server.push({ t: 'lobby', lobby: lobby([mine]) });
    await settle();
    expect(find('.ligungi-waiting h2').textContent).toBe('Waiting for an opponent');

    await click(button('Cancel game'));
    await click(button('Keep waiting'));
    expect(server.callsTo('/api/seeks/seek0005', 'DELETE')).toEqual([]);
    await click(button('Cancel game'));
    await click(button('Yes, cancel'));
    expect(server.callsTo('/api/seeks/seek0005', 'DELETE')).toHaveLength(1);
  });

  it('posts a game waiting in the queue on Discord, or offers to link Discord first', async () => {
    const mine = (posted = false) =>
      seek('seek0007', { mine: true, posted, player: { name: 'alice', user: ALICE, rating: 1500, provisional: false, look: NO_LOOK } });
    const link = { discordName: 'alice_d', tier: null, paused: false, relink: false, linkedAt: 0 };
    server
      .get('/api/account/discord', { enabled: true, matchmaking: true, link })
      .get('/api/lobby', lobby([mine()]))
      .post('/api/seeks/seek0007/discord', { posted: true });
    await openSite('/', { account: ALICE });
    expect(find('.ligungi-waiting__discord').textContent).toContain('as @alice_d');
    await click(button('Post on Discord'));
    expect(server.callsTo('/api/seeks/seek0007/discord', 'POST')).toHaveLength(1);
    expect(find('.ligungi-waiting__posted').textContent).toBe('Posted in #matchmaking');
    await resetSite();

    server.get('/api/account/discord', { enabled: true, matchmaking: true, link: null }).get('/api/lobby', lobby([mine()]));
    await openSite('/', { account: ALICE });
    expect(find<HTMLAnchorElement>('.ligungi-waiting__discord-link').getAttribute('href')).toBe('/api/discord/link?back=home');
    await resetSite();

    // Already posted, and a server without the channel.
    server.get('/api/account/discord', { enabled: true, matchmaking: true, link }).get('/api/lobby', lobby([mine(true)]));
    await openSite('/', { account: ALICE });
    expect(find('.ligungi-waiting__posted')).toBeTruthy();
    await resetSite();
    server.get('/api/account/discord', { enabled: true, matchmaking: false, link }).get('/api/lobby', lobby([mine()]));
    await openSite('/', { account: ALICE });
    expect(document.querySelector('.ligungi-waiting__discord')).toBeNull();
  });

  it('shows a correspondence game just created in its own tab', async () => {
    server.get('/api/lobby', lobby([]));
    await openSite('/', { account: ALICE });
    server.push({ t: 'lobby', lobby: lobby([seek('seek0006', { mine: true, settings: settings({ timeControl: null, daysPerMove: 3 }) })]) });
    await settle();
    expect(findAll('.ligungi-home__open-tabs button')[1]!.getAttribute('aria-pressed')).toBe('true');
    expect(findAll('.ligungi-seek--mine')).toHaveLength(1);
    // Correspondence seeks never hold the quick pairing grid.
    expect(pools()).toHaveLength(TIME_PRESETS.length);
  });

  it("lists the player's games in progress, those waiting for their move first", async () => {
    pinDate(ORDINARY_DAY);
    server.get('/api/lobby', lobby([]));
    // Signed in on another page first: opening the site answers /api/me with an account and no games.
    await openSite('/learn', { account: ALICE });
    server.get(
      '/api/me',
      me(ALICE, {
        playing: [
          gameSummary({ id: 'theirs01', status: 'started', outcome: null, endedAt: null, turn: 'black', daysPerMove: 3, deadlineIn: 86_400_000 }),
          gameSummary({
            id: 'mine0001',
            status: 'started',
            outcome: null,
            endedAt: null,
            turn: 'white',
            daysPerMove: 3,
            deadlineIn: 3_600_000,
            players: { white: player(ALICE), black: player(BOB) },
          }),
        ],
      }),
    );
    await act(() => navigate('/'));
    await settle();
    const strips = findAll('.ligungi-live-strip');
    expect(strips.map((strip) => strip.querySelector('a')?.getAttribute('href'))).toEqual(['/mine0001', '/theirs01']);
    expect(strips[0]!.classList.contains('is-my-turn')).toBe(true);
    expect(strips[0]!.textContent).toContain('1:00:00 left');
    expect(strips[1]!.textContent).toContain("opponent's turn");
  });

  it('invites to the year in review in January, after the games in progress', async () => {
    pinDate(Date.UTC(2027, 0, 15));
    server.get('/api/lobby', lobby([]));
    await openSite('/learn', { account: ALICE });
    server.get(
      '/api/me',
      me(ALICE, { playing: [gameSummary({ id: 'mine0002', status: 'started', outcome: null, endedAt: null, turn: 'white', daysPerMove: 3 })] }),
    );
    await act(() => navigate('/'));
    await settle();
    const strips = findAll('.ligungi-live-strip');
    expect(strips.map((strip) => strip.querySelector('a')?.getAttribute('href'))).toEqual(['/mine0002']);
    expect(strips[0]!.nextElementSibling?.querySelector('a')?.getAttribute('href')).toBe('/wrapped');
  });

  it('says "your turn" to both players while they build a blind draft, until each confirms', async () => {
    server.get('/api/lobby', lobby([]));
    await openSite('/learn', { account: BOB });
    const blind = (waitingOn: ('white' | 'black')[]) =>
      gameSummary({ id: 'blind001', status: 'started', outcome: null, endedAt: null, turn: 'white', waitingOn, daysPerMove: 3, deadlineIn: 86_400_000 });
    server.get('/api/me', me(BOB, { playing: [blind(['white', 'black'])] }));
    await act(() => navigate('/'));
    await settle();
    expect(find('.ligungi-live-strip').classList.contains('is-my-turn')).toBe(true);
    server.get('/api/me', me(BOB, { playing: [blind(['white'])] }));
    await act(() => navigate('/learn'));
    await act(() => navigate('/'));
    await settle();
    expect(find('.ligungi-live-strip').textContent).toContain("opponent's turn");
  });

  it('pauses the live game, which then keeps its board and clocks until resumed', async () => {
    const live = (id: string) => tvGame({ id });
    server.get('/api/lobby', lobby([])).get('/api/tv', [live('live0001')]);
    await openSite('/');
    const shown = () => find('.ligungi-home__live-game').getAttribute('href');
    // White is to move, and its clock is the last one of the card.
    const clock = () => findAll('.ligungi-home__live-game .ligungi-live-player__clock').at(-1)!;
    expect(shown()).toBe('/live0001');

    await click(button('Pause'));
    expect(document.querySelector('.ligungi-live-player__clock.is-running')).toBeNull();
    const frozen = clock().textContent;
    server.push({ t: 'tv', games: [live('live0002')] });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await settle();
    expect(shown()).toBe('/live0001');
    expect(clock().textContent).toBe(frozen);

    await click(button('Resume'));
    expect(shown()).toBe('/live0002');
    expect(document.querySelector('.ligungi-live-player__clock.is-running')).not.toBeNull();
  });

  it('opens the game creation from the menu link, and drops it from the address', async () => {
    server.get('/api/lobby', lobby([]));
    await openSite('/?create=friend', { account: ALICE });
    expect(window.location.search).toBe('');
    expect(find('[role="dialog"]').getAttribute('aria-label')).toBe('Play with a friend');
  });
});

describe('the puzzle of the day card', () => {
  const today = new Date().toISOString().slice(0, 10);
  const daily = (mine: DailyPuzzle['mine']): DailyPuzzle => ({
    id: 'abcd1234',
    day: today,
    fen: '9/9/9/9/9/9/9/9/9 w - advanced p w',
    color: 'white',
    kind: 'mate',
    moves: 1,
    rating: 1123,
    plays: 4,
    mine,
  });
  const card = () => find('.ligungi-home__daily').textContent ?? '';

  it('shows a guest what the puzzle asks and the days in a row kept in the browser', async () => {
    localStorage.setItem('ligungi.dailyPuzzleDays', JSON.stringify([previousDay(previousDay(today)), previousDay(today)]));
    server.get('/api/puzzles/daily', daily(null));
    await openSite('/');
    await settle(10);
    for (const text of ['White to play', 'Mate in 1', 'Rating 1123', '4 tries', 'Solve', '2 days in a row', 'best 2', 'New puzzle in'])
      expect(card()).toContain(text);
    expect(findAll('.ligungi-home__daily-week li.is-on')).toHaveLength(2);
  });

  it('shows a player who solved it today their rating change and the streak with today', async () => {
    server.get('/api/puzzles/daily', daily({ recent: [previousDay(today), today], streak: 5, best: 9, attempt: { rating: 1452, change: 9 } }));
    await openSite('/', { account: ALICE });
    await settle(10);
    for (const text of ['Solved', 'Your puzzle rating 1452 +9', 'See it again', '5 days in a row', 'best 9']) expect(card()).toContain(text);
    expect(card()).not.toContain('4 tries');
    expect(findAll('.ligungi-home__daily-week li.is-on.is-today')).toHaveLength(1);
  });

  it('says how many days are left for the next paper crane, only to an account and only until the last one', async () => {
    const line = () => document.querySelector('.ligungi-home__daily-level');
    let mine: DailyPuzzle['mine'] = { recent: [previousDay(today)], streak: 5, best: 5, attempt: null };
    const open = async () => {
      await resetSite();
      server.get('/api/puzzles/daily', () => daily(mine));
      await openSite('/', { account: ALICE });
      await settle(10);
    };
    await open();
    expect(line()!.textContent).toBe('2 days to your first paper crane');
    expect(line()!.getAttribute('href')).toBe('/achievements');
    mine = { ...mine, streak: 29, best: 29 };
    await open();
    expect(line()!.textContent).toBe('1 day to your second paper crane');
    mine = { ...mine, streak: 2, best: 100 };
    await open();
    expect(line()).toBeNull();
    await resetSite();
    server.get('/api/puzzles/daily', daily(null));
    await openSite('/');
    await settle(10);
    expect(card()).toContain('White to play');
    expect(line()).toBeNull();
  });

  it("asks once as the page opens, and again when the player signs out, without the account's days", async () => {
    let answer = daily({ recent: [today], streak: 5, best: 9, attempt: null });
    server.get('/api/puzzles/daily', () => answer).post('/api/logout', {});
    await openSite('/', { account: ALICE });
    await settle(10);
    expect(card()).toContain('5 days in a row');
    expect(server.callsTo('/api/puzzles/daily')).toHaveLength(1);
    answer = daily(null);
    await act(logout);
    await settle(10);
    expect(server.callsTo('/api/puzzles/daily')).toHaveLength(2);
    expect(card()).not.toContain('5 days in a row');
    expect(card()).toContain('Solve');
  });

  it('asks again when the day changes', async () => {
    let answer = daily({ recent: [today], streak: 1, best: 1, attempt: null });
    server.get('/api/puzzles/daily', () => answer);
    const tick = vi.spyOn(globalThis, 'setInterval');
    await openSite('/', { account: ALICE });
    await settle(10);
    expect(card()).toContain('See it again');
    const tomorrow = Date.now() + 86_400_000 + 60_000;
    answer = { ...answer, day: new Date(tomorrow).toISOString().slice(0, 10) };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(tomorrow);
    await act(async () => {
      for (const [update, ms] of tick.mock.calls) if (ms === 30_000) (update as () => void)();
    });
    await settle(10);
    clock.mockRestore();
    tick.mockRestore();
    expect(card()).not.toContain('See it again');
  });

  it('asks again when the player comes back to the page on another day', async () => {
    let answer = daily({ recent: [today], streak: 1, best: 1, attempt: null });
    server.get('/api/puzzles/daily', () => answer);
    await openSite('/', { account: ALICE });
    await settle(10);
    const tomorrow = Date.now() + 86_400_000 + 60_000;
    answer = { ...answer, day: new Date(tomorrow).toISOString().slice(0, 10) };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(tomorrow);
    await act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle(10);
    clock.mockRestore();
    expect(card()).not.toContain('See it again');
  });

  it('keeps every day solved in the browser, for a streak of any length', () => {
    const days = Array.from({ length: 450 }, (_, back) => new Date(Date.parse(`${today}T12:00:00Z`) - (450 - back) * 86_400_000).toISOString().slice(0, 10));
    localStorage.setItem('ligungi.dailyPuzzleDays', JSON.stringify(days));
    addLocalDailyDay(today);
    expect(localDailyDays(today)).toMatchObject({ streak: 451, best: 451 });
  });
});
