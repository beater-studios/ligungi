// @vitest-environment jsdom
import type { ArenaList, ArenaStanding, ArenaView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, user } from '../support/fixtures.ts';

beforeEach(resetSite);

const CAROL = user('carol');
// A week from now, read from the clock: a fixed date would turn the Arena late once it passed.
const START = Date.now() + 7 * 86_400_000;

const standing = (rank: number, account: typeof ALICE, score: number, overrides: Partial<ArenaStanding> = {}): ArenaStanding => ({
  rank,
  user: account,
  rating: 1600 - rank * 20,
  provisional: false,
  score,
  games: 4,
  wins: Math.floor(score / 2),
  performance: null,
  fire: rank === 1,
  sheet: [
    { points: 2, doubled: false, berserk: false },
    { points: 4, doubled: true, berserk: false },
  ],
  state: 'waiting',
  trophy: null,
  ...overrides,
});

const arena = (overrides: Partial<ArenaView> = {}): ArenaView => ({
  id: 'arena001',
  status: 'created',
  mode: 'advanced',
  timeControl: { initial: 600, increment: 5 },
  rated: true,
  durationMinutes: 120,
  minPlayers: 4,
  startsAt: START,
  startedAt: null,
  endsAt: null,
  finishedAt: null,
  season: 'S0',
  players: 0,
  standings: [],
  games: [],
  you: { joined: false, paused: false, game: null },
  ...overrides,
});

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);

describe('the Weekly Arena', () => {
  it('shows the next Arena, lets a player join and pause, and follows it over the socket', async () => {
    server
      .get('/api/arena', { current: arena(), recent: [] } satisfies ArenaList)
      .post('/api/arena/:id/join', arena({ standings: [standing(1, ALICE, 0)], players: 1, you: { joined: true, paused: false, game: null } }))
      .post('/api/arena/:id/pause', arena({ standings: [], players: 0, you: { joined: false, paused: true, game: null } }));
    await openSite('/arena', { account: ALICE });
    expect(find('.ligungi-arena__title h1').textContent).toBe('Weekly Arena');
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'arena:arena001' });

    await click(button('Join'));
    expect(server.callsTo('/api/arena/arena001/join', 'POST')).toHaveLength(1);
    expect(pageText()).toContain("You're in. You'll get a reminder 10 minutes before.");
    // Before the start, leaving is pausing: the player is not paired, and can join again.
    await click(button('Leave the Arena'));
    expect(server.callsTo('/api/arena/arena001/pause', 'POST')).toHaveLength(1);
    expect(button('Join')).toBeDefined();

    // The server pushes the Arena as it starts: the standings show, best score first.
    server.push({
      t: 'arena',
      arena: arena({ status: 'started', startedAt: START, endsAt: START + 120 * 60_000, players: 3, standings: [standing(1, BOB, 6), standing(2, ALICE, 4), standing(3, CAROL, 0)] }),
    });
    await settle();
    const rows = findAll('.ligungi-arena__table tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('bob');
  });

  it("sends a player in a game of the Arena to it, and shows a finished Arena's podium", async () => {
    server.get('/api/arena/:id', arena({ status: 'started', startedAt: START, endsAt: START + 7_200_000, players: 2, standings: [standing(1, ALICE, 2, { state: 'playing' }), standing(2, BOB, 0, { state: 'playing' })], games: [gameSummary({ id: 'arenag01', status: 'started', outcome: null, arena: 'arena001' })], you: { joined: true, paused: false, game: 'arenag01' } }));
    await openSite('/arena/arena001', { account: ALICE });
    expect(findAll('a[href="/arenag01"]').length).toBeGreaterThan(0);

    server.push({
      t: 'arena',
      arena: arena({
        status: 'finished',
        startedAt: START,
        endsAt: START + 7_200_000,
        finishedAt: START + 7_200_000,
        players: 4,
        standings: [standing(1, ALICE, 12, { trophy: 'arenaChampion', performance: 1750 }), standing(2, BOB, 8, { performance: 1650 }), standing(3, CAROL, 4, { performance: 1500 }), standing(4, user('dave'), 0, { performance: 1300 })],
        you: { joined: true, paused: false, game: null },
      }),
    });
    await settle();
    expect(find('.ligungi-arena__podium').textContent).toContain('alice');
    expect(pageText()).toContain('Finished');
  });

  it('asks a visitor to sign in to join, with a link', async () => {
    server.get('/api/arena', { current: arena({ you: null }), recent: [] } satisfies ArenaList);
    await openSite('/arena');
    const cta = find('.ligungi-arena__cta');
    expect(cta.textContent).toBe('Sign in to join.');
    expect(cta.querySelector('a')?.getAttribute('href')).toMatch(/^\/login/);
  });

  it('says so when the Arena does not exist', async () => {
    server.get('/api/arena', { current: null, recent: [] } satisfies ArenaList);
    await openSite('/arena', { account: ALICE });
    expect(find('.ligungi-arena .ligungi-notice').textContent).not.toBe('');
  });
});
