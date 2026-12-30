// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ArenaList, ArenaStanding, ArenaView } from '@ligungi/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, user } from '../support/fixtures.ts';
import { socket } from '../../src/core/socket.ts';
import { ENGLISH, playerName, refName } from '../../src/i18n/index.ts';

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
  tiebreak: null,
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
  you: { joined: false, paused: false, game: null, wait: null },
  ...overrides,
});

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);

describe('the Weekly Arena', () => {
  it('shows the next Arena, lets a player join and pause, and follows it over the socket', async () => {
    server
      .get('/api/arena', { current: arena(), recent: [] } satisfies ArenaList)
      .post('/api/arena/:id/join', arena({ standings: [standing(1, ALICE, 0)], players: 1, you: { joined: true, paused: false, game: null, wait: null } }))
      .post('/api/arena/:id/pause', arena({ standings: [], players: 0, you: { joined: false, paused: true, game: null, wait: null } }));
    await openSite('/arena', { account: ALICE });
    expect(find('.ligungi-arena__title h1').textContent).toBe('Weekly Arena');
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'arena:arena001' });
    // How it works starts with the schedule and the clocks taking turns with the Swiss.
    expect(find('.ligungi-arena__how li').textContent).toBe(
      'Every Saturday at 18:00 UTC, for 3 hours: Advanced, rated. The clock changes each week, 10+5 one Saturday and 15+10 the next, and the Sunday Swiss plays the other one.',
    );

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
      arena: arena({
        status: 'started',
        startedAt: START,
        endsAt: START + 120 * 60_000,
        players: 3,
        standings: [standing(1, BOB, 6), standing(2, ALICE, 4), standing(3, CAROL, 0)],
      }),
    });
    await settle();
    const rows = findAll('.ligungi-arena__table tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('bob');
  });

  it('shows the next Arena from the page of the one that just ended', async () => {
    const over = arena({ status: 'finished', startedAt: START, finishedAt: START + 7_200_000, players: 0 });
    server.get('/api/arena', { current: over, recent: [] } satisfies ArenaList);
    await openSite('/arena');
    const next = findAll<HTMLAnchorElement>('.ligungi-arena__actions a').find((link) => link.getAttribute('href') === '/arena');
    server.get('/api/arena', { current: arena({ id: 'arena002', players: 0 }), recent: [] } satisfies ArenaList);
    await click(next);
    expect(document.querySelector('.ligungi-arena--over')).toBeNull();
    expect(server.callsTo('/api/arena')).toHaveLength(2);
  });

  it("sends a player in a game of the Arena to it, and shows a finished Arena's podium", async () => {
    server.get(
      '/api/arena/:id',
      arena({
        status: 'started',
        startedAt: START,
        endsAt: START + 7_200_000,
        players: 2,
        standings: [standing(1, ALICE, 2, { state: 'playing' }), standing(2, BOB, 0, { state: 'playing' })],
        games: [gameSummary({ id: 'arenag01', status: 'started', outcome: null, arena: 'arena001' })],
        you: { joined: true, paused: false, game: 'arenag01', wait: null },
      }),
    );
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
        standings: [
          standing(1, ALICE, 12, { trophy: 'arenaChampion', performance: 1750 }),
          standing(2, BOB, 8, { performance: 1650 }),
          standing(3, CAROL, 4, { performance: 1500 }),
          standing(4, user('dave'), 0, { performance: 1300 }),
        ],
        you: { joined: true, paused: false, game: null, wait: null },
      }),
    });
    await settle();
    expect(find('.ligungi-arena__podium').textContent).toContain('alice');
    expect(pageText()).toContain('Finished');
  });

  it('says what broke each tie, and waits for the games still running once the time is up', async () => {
    const endsAt = Date.now() - 60_000;
    server.get(
      '/api/arena/:id',
      arena({
        status: 'started',
        startedAt: endsAt - 7_200_000,
        endsAt,
        players: 3,
        standings: [standing(1, BOB, 4, { tiebreak: 'headToHead', state: 'playing' }), standing(2, ALICE, 4, { tiebreak: 'wins' }), standing(3, CAROL, 4)],
        games: [gameSummary({ id: 'arenag02', status: 'started', outcome: null, arena: 'arena001' })],
        you: { joined: true, paused: false, game: null, wait: null },
      }),
    );
    await openSite('/arena/arena001', { account: ALICE });
    expect(findAll('.ligungi-arena__ties li').map((li) => li.textContent)).toEqual([
      'bob ahead of alice: won the games between them',
      'alice ahead of carol: more wins',
    ]);
    expect(find('.ligungi-arena__clock').textContent).toBe('Time is up1 game left');
    expect(find('.ligungi-arena__bar').textContent).toContain('The games still running count');
  });

  it('says why a free player is not paired yet, with how long the wait can last', async () => {
    const now = Date.now();
    server.get(
      '/api/arena/:id',
      arena({
        status: 'started',
        startedAt: now - 600_000,
        endsAt: now + 6_000_000,
        players: 2,
        standings: [standing(1, ALICE, 4), standing(2, BOB, 0, { state: 'playing' })],
        you: { joined: true, paused: false, game: null, wait: { reason: 'repeat', since: now - 10_000, until: now + 50_000 } },
      }),
    );
    await openSite('/arena/arena001', { account: ALICE });
    const bar = find('.ligungi-arena__bar');
    expect(bar.textContent).toContain("Waiting for another opponent, so you don't play your last one again.");
    expect(find('.ligungi-arena__wait').getAttribute('aria-hidden')).toBe('true');
    expect(find('.ligungi-arena__wait-left').textContent).toMatch(/^(49|50) s$/);

    // A wait that ran out before the next update: the player is simply waiting for a game.
    server.push({
      t: 'arena',
      arena: arena({
        status: 'started',
        startedAt: now - 600_000,
        endsAt: now + 6_000_000,
        players: 2,
        standings: [standing(1, ALICE, 4), standing(2, BOB, 0)],
        you: { joined: true, paused: false, game: null, wait: { reason: 'rest', since: now - 20_000, until: now - 12_000 } },
      }),
    });
    await settle();
    expect(find('.ligungi-arena__bar').textContent).toContain("You're waiting for a game.");
    expect(document.querySelector('.ligungi-arena__wait')).toBeNull();
  });

  it('tells a player whose connection dropped that they are not being paired, and reconnects', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      const now = Date.now();
      const running = (state: ArenaStanding['state']) =>
        arena({
          status: 'started',
          startedAt: now - 600_000,
          endsAt: now + 6_000_000,
          players: 2,
          standings: [standing(1, ALICE, 4, { state }), standing(2, BOB, 0)],
          you: { joined: true, paused: false, game: null, wait: null },
        });
      const pass = async (ms: number) => {
        vi.advanceTimersByTime(ms);
        await settle();
      };
      const bar = () => find('.ligungi-arena__bar').textContent;
      server.get('/api/arena/:id', running('waiting'));
      await openSite('/arena/arena001', { account: ALICE });
      await pass(10_000);
      expect(bar()).toContain("You're waiting for a game.");

      // The server no longer sees the player: a moment is no news, longer is.
      server.push({ t: 'arena', arena: running('away') });
      await settle();
      await pass(2000);
      expect(bar()).toContain("You're waiting for a game.");
      await pass(4000);
      expect(bar()).toContain("You're not being paired");
      expect(find('.ligungi-arena__bar').getAttribute('role')).toBe('status');

      const { connection } = socket;
      await click(button('Reconnect'));
      expect(socket.connection).toBe(connection + 1);
      server.push({ t: 'arena', arena: running('waiting') });
      await settle();
      expect(bar()).toContain("You're waiting for a game.");

      // A dropped connection leaves the last view, which still says the player is waiting.
      socket.status.set('closed');
      await settle();
      await pass(6000);
      expect(bar()).toContain("You're not being paired");
      socket.status.set('open');
      await settle();
      expect(bar()).toContain("You're waiting for a game.");
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the holiday Arenas and says what they give, on the page, the home page and the stream', async () => {
    const christmas = Date.UTC(2026, 11, 26, 18);
    server
      .get('/api/arena', { current: arena({ startsAt: christmas }), recent: [] } satisfies ArenaList)
      .get('/api/arena/:id', arena({ startsAt: christmas }))
      .get('/api/arena/:id/players', []);
    await openSite('/arena');
    expect(find('.ligungi-arena__title h1').textContent).toBe('Christmas Arena');
    expect(find('.ligungi-arena__perks').textContent).toBe('Play 3 games in it for the Wreath frame, and the winner takes the Christmas Champion title.');
    await openSite('/');
    expect(find('.ligungi-home__arena h2').textContent).toBe('Christmas Arena');
    expect(find('.ligungi-home__arena .ligungi-arena__perks').textContent).toContain('Wreath frame');
    await openSite('/arena/overlay');
    await settle();
    expect(find('.stage > header .title').textContent).toBe('Christmas Arena');

    // Once over, its page keeps the name, with the date.
    await resetSite();
    const over = arena({ id: 'newyear1', status: 'finished', startsAt: Date.UTC(2027, 0, 2, 18), finishedAt: Date.UTC(2027, 0, 2, 21) });
    server.get('/api/arena/:id', over).get('/api/arena', { current: null, recent: [{ ...over, joined: 0, winner: null }] } satisfies ArenaList);
    await openSite('/arena/newyear1');
    expect(find('.ligungi-arena__title h1').textContent).toMatch(/^New Year Arena · /);
    expect(document.querySelector('.ligungi-arena__perks')).toBeNull();
    // And so does the list of the past Arenas.
    await openSite('/arena');
    expect(find('.ligungi-arena__recent li').textContent).toMatch(/^New Year Arena · /);
  });

  it('asks a visitor to sign in to join, with a link', async () => {
    server.get('/api/arena', { current: arena({ you: null }), recent: [] } satisfies ArenaList);
    await openSite('/arena');
    const cta = find('.ligungi-arena__cta');
    expect(cta.textContent).toBe('Sign in to join.');
    expect(cta.querySelector('a')?.getAttribute('href')).toMatch(/^\/login/);
  });

  it('says why an Arena was canceled', async () => {
    const canceled = (accounts: (typeof ALICE)[]) =>
      arena({ status: 'canceled', finishedAt: START, players: accounts.length, standings: accounts.map((account, i) => standing(i + 1, account, 0)) });
    server.get('/api/arena/:id', canceled([ALICE, BOB]));
    await openSite('/arena/arena001');
    expect(find('.ligungi-arena__canceled').textContent).toBe('This Arena was canceled: fewer than 4 players joined.');
    server.get('/api/arena/:id', canceled([ALICE, BOB, CAROL, user('dave')]));
    await openSite('/arena/arena002');
    expect(find('.ligungi-arena__canceled').textContent).toBe('This Arena was canceled: the site was down at its start time.');
  });

  it('says so when the Arena does not exist', async () => {
    server.get('/api/arena', { current: null, recent: [] } satisfies ArenaList);
    await openSite('/arena', { account: ALICE });
    expect(find('.ligungi-arena .ligungi-notice').textContent).not.toBe('');
  });
});

describe('a deleted account', () => {
  const gone = { id: 'deleted:k3y', name: 'Deleted account', deleted: true } as const;

  it('stays in the standings and on the podium, without a link to a profile', async () => {
    const finished = arena({ status: 'finished', startedAt: START, finishedAt: START + 7_200_000, players: 3, you: null });
    const standings = [standing(1, gone, 12, { trophy: null, state: null }), standing(2, BOB, 8, { state: null }), standing(3, CAROL, 4, { state: null })];
    server
      .get('/api/arena', { current: null, recent: [{ ...finished, joined: 3, winner: gone }] } satisfies ArenaList)
      .get('/api/arena/:id', { ...finished, standings });
    await openSite('/arena/arena001');
    const names = findAll('.ligungi-arena__step-name').map((name) => [name.tagName, name.textContent]);
    expect(names).toContainEqual(['SPAN', 'Deleted account']);
    expect(names).toContainEqual(['A', 'bob']);
    expect(document.querySelector('a[href="/@/Deleted account"]')).toBeNull();
  });

  it('is told apart from a player without an account, in each language', () => {
    expect(playerName(ENGLISH, { name: 'Deleted account', user: null })).toBe('Deleted account');
    expect(playerName(ENGLISH, { name: 'Anonymous', user: null })).toBe('Anonymous');
    expect(refName(ENGLISH, gone)).toBe('Deleted account');
  });
});

describe("a finished Arena's image for social media", () => {
  /** What a 2D context was asked to draw: the texts, and the size of the canvas it drew on. */
  const drawn = { texts: [] as string[], sizes: [] as string[] };
  const context = new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === 'fillText') return (text: string) => void drawn.texts.push(String(text));
        if (name === 'measureText') return (text: string) => ({ width: String(text).length * 10 });
        if (name === 'createRadialGradient' || name === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
        return () => undefined;
      },
      set: () => true,
    },
  );

  beforeEach(() => {
    drawn.texts.length = 0;
    drawn.sizes.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      drawn.sizes.push(`${this.width}x${this.height}`);
      return context as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback: BlobCallback) => callback(new Blob(['png'], { type: 'image/png' })));
    Object.assign(URL, { createObjectURL: () => 'blob:podium', revokeObjectURL: () => undefined });
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws the podium in the size of each network and saves it with the date', async () => {
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (this.download) saved.push(this.download);
    });
    server.get(
      '/api/arena/:id',
      arena({
        status: 'finished',
        startedAt: START,
        endsAt: START + 7_200_000,
        finishedAt: START + 7_200_000,
        players: 4,
        standings: [standing(1, ALICE, 12, { trophy: 'arenaChampion' }), standing(2, BOB, 8), standing(3, CAROL, 4), standing(4, user('dave'), 0)],
      }),
    );
    await openSite('/arena/arena001', { account: ALICE });
    const save = async (option: number) => {
      await click(find('.ligungi-share-image > button'));
      await click(findAll('.ligungi-share-image__menu button')[option]);
    };
    await save(0);
    // Saving closes the menu, as a choice does.
    expect(document.querySelector('.ligungi-share-image__menu')).toBeNull();
    await save(1);
    const day = new Date(START).toISOString().slice(0, 10);
    expect(saved).toEqual([`ligungi-arena-${day}-instagram.png`, `ligungi-arena-${day}-x.png`]);
    expect(drawn.sizes).toEqual(['1080x1350', '1200x675']);
    expect(drawn.texts).toEqual(expect.arrayContaining(['alice', 'bob', 'carol', '12', 'Weekly Arena']));
    // Only the podium is drawn: the fourth player is not on it.
    expect(drawn.texts).not.toContain('dave');
  });
});
