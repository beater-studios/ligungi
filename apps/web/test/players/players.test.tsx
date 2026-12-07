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
  RankingRow,
  RankingView,
  StudyList,
} from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { find, findAll, openSite, pageText, resetSite, server } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, perMode, user, userProfile } from '../support/fixtures.ts';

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
});

describe('the players page', () => {
  it('lists who is online with their rating, and the numbers of the site', async () => {
    server.get('/api/players', {
      online: [
        {
          user: BOB,
          country: 'br',
          ratings: { advanced: { rating: 1620, provisional: false, games: 30, rank: 4 } },
          playing: null,
          followed: false,
          canChallenge: true,
        },
        { user: CAROL, country: null, ratings: {}, playing: 'live0001', followed: true, canChallenge: false },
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
