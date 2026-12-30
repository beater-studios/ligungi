// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  ActivityView,
  ArenaList,
  FeedItem,
  FriendView,
  InsightsView,
  PlayerArenas,
  PlayersView,
  PuzzleRankingView,
  RankingRow,
  RankingView,
  StudyList,
} from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, perMode, user, userProfile, NO_LOOK } from '../support/fixtures.ts';

beforeEach(resetSite);

const CAROL = user('carol');
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5, 12);

describe('the ranking', () => {
  const row = (rank: number, account: typeof ALICE, rating: number): RankingRow => ({
    rank,
    user: account,
    country: null,
    rating,
    games: 40,
    record: { wins: 25, draws: 3, losses: 12 },
    online: rank === 1,
    followed: false,
    trend: rank === 1 ? 12 : -5,
  });

  it("lists a mode's players by rating, and shows the viewer's own place", async () => {
    server.get('/api/ranking/:mode', {
      mode: 'advanced',
      rows: [row(1, BOB, 1820), row(2, CAROL, 1750), row(3, ALICE, 1700)],
      total: 3,
      page: 1,
      pageSize: 50,
      modes: { ...perMode({ players: 0, you: null }), advanced: { players: 3, you: { rating: 1700, provisional: false, games: 40, rank: 3 } } },
      you: { rank: 3, page: 1 },
    } satisfies RankingView);
    await openSite('/ranking/advanced', { account: ALICE });
    expect(server.calls.some((call) => call.path === '/api/ranking/advanced')).toBe(true);
    const text = pageText();
    expect(text.indexOf('bob')).toBeLessThan(text.indexOf('carol'));
    expect(text).toContain('1820');
    expect(findAll('a[href="/@/carol"]').length).toBeGreaterThan(0);
  });

  it('asks once for each mode, going from one to another', async () => {
    server.get('/api/ranking/:mode', (_, { mode }) => ({
      mode,
      rows: [],
      total: 0,
      page: 1,
      pageSize: 50,
      modes: perMode({ players: 0, you: null }),
      you: null,
    }));
    await openSite('/ranking/advanced?page=2');
    await click(findAll('a[href="/ranking/beginner"]').at(-1));
    expect(server.callsTo('/api/ranking/beginner')).toHaveLength(1);
    expect(server.callsTo('/api/ranking/beginner')[0]!.query.get('page')).not.toBe('2');
  });
});

describe('the puzzle ranking', () => {
  const tally = (rank: number, user: typeof ALICE, solved: number, tries: number) => ({ rank, user, country: null, solved, tries });
  const view = (you: PuzzleRankingView['you']): PuzzleRankingView => ({
    byRating: [
      { ...tally(1, BOB, 90, 100), rating: 1890 },
      { ...tally(2, CAROL, 30, 60), rating: 1600 },
    ],
    bySolved: [tally(1, CAROL, 20, 40)],
    you,
  });

  it('shows both tables, and lets the viewer join after seeing their own place', async () => {
    const you = { joined: false, rating: 1700, provisional: false, place: 2, solved: 5, solvedPlace: 2 };
    let joined = false;
    server.get('/api/ranking/puzzles', () => view({ ...you, joined }));
    server.post('/api/account/settings', (call) => {
      joined = (call.body as { puzzleRanking: boolean }).puzzleRanking;
      return { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, puzzleRanking: joined };
    });
    await openSite('/ranking/puzzles', { account: ALICE });
    const rows = findAll('.ligungi-ranking-row:not(.ligungi-ranking-row--head)');
    expect(rows.map((row) => row.querySelector('.user-link')!.textContent?.trim())).toEqual(['bob', 'carol', 'carol']);
    expect(rows.map((row) => row.querySelector('.ligungi-ranking-row__rating')!.textContent)).toEqual(['1890', '1600', '20']);
    expect(rows[0]!.querySelector('.ligungi-ranking-row__record')!.textContent).toBe('90%');
    expect(find('a.ligungi-ranking-mode.active').getAttribute('href')).toBe('/ranking/puzzles');
    const yours = () => find('.ligungi-puzzle-ranking__yours');
    expect(yours().textContent).toContain('You would be #2 by rating, with 1700.');
    await click(yours().querySelector('button'));
    expect(server.callsTo('/api/account/settings', 'POST')[0]?.body).toEqual({ puzzleRanking: true });
    expect(yours().textContent).toContain('You are #2 by rating, with 1700.');
    expect(yours().querySelector('button')!.textContent).toBe('Leave the ranking');
  });

  it('says why there is no place yet, and asks a visitor to sign in', async () => {
    server.get('/api/ranking/puzzles', view({ joined: false, rating: 1480, provisional: true, place: null, solved: 0, solvedPlace: null }));
    await openSite('/ranking/puzzles', { account: ALICE });
    expect(find('.ligungi-puzzle-ranking__yours').textContent).toContain('Your puzzle rating (1480?) is still provisional.');
    await resetSite();
    server.get('/api/ranking/puzzles', { byRating: [], bySolved: [], you: null });
    await openSite('/ranking/puzzles');
    expect(document.querySelector('.ligungi-puzzle-ranking__yours')).toBeNull();
    expect(pageText()).toContain('Sign in to see your place.');
    expect(pageText()).toContain('Nobody is here yet. Be the first.');
  });
});

describe('the players page', () => {
  it('lists who is online with their rating, and the numbers of the site', async () => {
    server.get('/api/players', {
      online: [
        {
          user: BOB,
          country: 'br',
          look: { emblem: null, title: 'shadow' },
          ratings: { advanced: { rating: 1620, provisional: false, games: 30, rank: 4 } },
          playing: null,
          followed: false,
          canChallenge: true,
        },
        { user: CAROL, country: null, look: NO_LOOK, ratings: {}, playing: 'live0001', followed: true, canChallenge: false },
      ],
      counts: { online: 5, signedIn: 2, free: 1, playing: 2, gamesLastDay: 12, gamesTotal: 340, players: 57 },
      distribution: perMode([]),
      you: null,
      recent: { games: [gameSummary()], players: [{ user: CAROL, country: null, joinedAt: NOW - DAY }] },
    } satisfies PlayersView);
    await openSite('/players', { account: ALICE });
    expect(findAll('a[href="/@/bob"]').length).toBeGreaterThan(0);
    expect(findAll('a[href="/live0001"]').length).toBeGreaterThan(0);
    expect(pageText()).toContain('340');
  });
});

describe('friends', () => {
  it('lists the players followed, the ones online first, and what they did lately', async () => {
    server
      .get('/api/following', [
        { user: CAROL, online: false, playing: null, ratings: perMode({ rating: 1500, deviation: 350, games: 0, provisional: true }), canChallenge: true },
        {
          user: BOB,
          online: true,
          playing: 'live0001',
          ratings: {
            ...perMode({ rating: 1500, deviation: 350, games: 0, provisional: true }),
            advanced: { rating: 1620, deviation: 80, games: 30, provisional: false },
          },
          canChallenge: true,
        },
      ] satisfies FriendView[])
      .get('/api/feed', [{ user: BOB, event: { kind: 'study', at: NOW - DAY, study: { id: 'study001', title: 'Tower openings' } } }] satisfies FeedItem[]);
    await openSite('/friends', { account: ALICE });
    const text = pageText();
    expect(text.indexOf('bob')).toBeLessThan(text.indexOf('carol'));
    expect(find('a[href="/live0001"]')).toBeTruthy();
    expect(text).toContain('Tower openings');
  });
});

describe('insights', () => {
  it("shows a player's results in a mode", async () => {
    server.get('/api/users/bob', userProfile()).get('/api/users/bob/insights/:mode', {
      mode: 'advanced',
      games: 30,
      byOpponent: [
        { wins: 1, draws: 0, losses: 3 },
        { wins: 5, draws: 1, losses: 2 },
        { wins: 6, draws: 1, losses: 3 },
        { wins: 4, draws: 0, losses: 1 },
        { wins: 2, draws: 0, losses: 1 },
      ],
      endings: { win: { mate: 12, resign: 6 }, draw: { agreement: 2 }, loss: { timeout: 4, mate: 6 } },
      byPace: { clock: { wins: 15, draws: 2, losses: 8 }, none: { wins: 1, draws: 0, losses: 1 }, correspondence: { wins: 2, draws: 0, losses: 1 } },
      length: { win: 48, draw: 90, loss: 52 },
      opponents: [{ user: CAROL, record: { wins: 4, draws: 1, losses: 2 } }],
      draft: {
        placed: { soldier: 3, lancer: 2 },
        byHeld: [
          { wins: 5, draws: 0, losses: 2 },
          { wins: 8, draws: 1, losses: 5 },
          { wins: 5, draws: 1, losses: 3 },
        ],
      },
    } satisfies InsightsView);
    await openSite('/@/bob/insights?mode=advanced', { account: ALICE });
    expect(server.callsTo('/api/users/bob/insights/advanced')).toHaveLength(1);
    expect(findAll('a[href="/@/carol"]').length).toBeGreaterThan(0);
    expect(pageText()).toMatch(/30/);
  });
});

describe("the profile's sections", () => {
  const bob = () =>
    server
      .get('/api/users/bob', userProfile())
      .get('/api/users/bob/games', [])
      .get('/api/users/bob/stats/:mode', {
        mode: 'advanced',
        history: [],
        peak: null,
        lowest: null,
        byColor: { white: { wins: 0, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 } },
        byLength: [],
      });

  it('lists what the player did lately, day by day', async () => {
    bob()
      .get('/api/users/bob/arenas', {
        counts: { champion: 0, podium: 0, top: 0, arenas: 0, seasons: 0 },
        seasons: [],
        trophies: [],
        history: [],
      } satisfies PlayerArenas)
      .get('/api/studies', { studies: [], more: false } satisfies StudyList)
      .get('/api/users/bob/activity', {
        mine: false,
        events: [
          {
            kind: 'game',
            at: NOW - DAY,
            game: {
              id: 'game0001',
              mode: 'advanced',
              rated: true,
              color: 'white',
              result: 'win',
              reason: 'mate',
              ratingDiff: 9,
              opponent: { name: 'carol', user: CAROL },
            },
          },
          { kind: 'study', at: NOW - 2 * DAY, study: { id: 'study001', title: 'Tower openings' } },
          { kind: 'joined', at: NOW - 20 * DAY },
        ],
      } satisfies ActivityView);
    await openSite('/@/bob', { account: ALICE });
    expect(server.callsTo('/api/users/bob/activity')).toHaveLength(1);
    expect(pageText()).toContain('Tower openings');
  });

  it("lists the player's public studies and their Arena results", async () => {
    bob()
      .get('/api/studies', (call) =>
        call.query.get('author') === 'bob'
          ? ({
              studies: [
                {
                  id: 'study001',
                  title: 'Tower openings',
                  description: '',
                  owner: BOB,
                  visibility: 'public',
                  hidden: false,
                  chapters: 3,
                  likes: 2,
                  updatedAt: NOW - DAY,
                  topics: ['draft'],
                  modes: ['advanced'],
                  listedFrom: null,
                },
              ],
              more: false,
            } satisfies StudyList)
          : ({ studies: [], more: false } satisfies StudyList),
      )
      .get('/api/users/bob/arenas', {
        counts: { champion: 1, podium: 2, top: 2, arenas: 4, seasons: 1 },
        seasons: [],
        trophies: [{ kind: 'arenaChampion', arena: 'arena001', place: 1, players: 9, season: 'S0', at: NOW - 3 * DAY }],
        history: [{ arena: 'arena001', at: NOW - 3 * DAY, rank: 1, players: 9, games: 6, score: 14 }],
      } satisfies PlayerArenas)
      .get('/api/arena', { current: null, recent: [] } satisfies ArenaList);
    await openSite('/@/bob', { account: ALICE });
    expect(find('a[href="/study/study001"]').textContent).toContain('Tower openings');
    expect(findAll('a[href="/arena/arena001"]').length).toBeGreaterThan(0);
  });
});
