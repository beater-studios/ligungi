// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  formatTimeControl,
  nextSwissStart,
  tournamentClock,
  type ArenaList,
  type ArenaView,
  type SwissList,
  type SwissPairing,
  type SwissSheetEntry,
  type SwissStanding,
  type SwissView,
} from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle } from '../support/site.tsx';
import { failure } from '../support/server.ts';
import { ALICE, BOB, user } from '../support/fixtures.ts';

beforeEach(resetSite);

const CAROL = user('carol');
const DAVE = user('dave');
// A week from now, read from the clock: a fixed date would turn the Swiss late once it passed.
const START = Date.now() + 7 * 86_400_000;

const standing = (rank: number, account: typeof ALICE, points: number, overrides: Partial<SwissStanding> = {}): SwissStanding => ({
  rank,
  user: account,
  rating: 1600 - rank * 20,
  provisional: false,
  points,
  buchholz: 0,
  sonnebornBerger: 0,
  wins: Math.floor(points),
  withdrawn: false,
  sheet: [],
  ...overrides,
});

const swiss = (overrides: Partial<SwissView> = {}): SwissView => ({
  id: 'swiss001',
  status: 'created',
  mode: 'advanced',
  timeControl: { initial: 900, increment: 10 },
  rated: true,
  rounds: 4,
  minPlayers: 4,
  startsAt: START,
  startedAt: null,
  finishedAt: null,
  round: 0,
  nextRoundAt: null,
  standings: [],
  pairings: [],
  you: { joined: false, withdrawn: false, game: null },
  ...overrides,
});

const entry = (
  round: number,
  result: SwissSheetEntry['result'],
  game: string | null,
  opponent: typeof ALICE | null,
  color: SwissSheetEntry['color'] = 'white',
): SwissSheetEntry => ({
  round,
  result,
  game,
  opponent,
  color,
});

const board = (
  round: number,
  white: typeof ALICE,
  black: typeof ALICE | null,
  game: string | null,
  status: SwissPairing['status'],
  winner: SwissPairing['winner'] = null,
): SwissPairing => ({
  round,
  game,
  white,
  black,
  status,
  winner,
});

/** Round 1 over (alice beat bob, carol beat dave by forfeit), round 2 under way (alice against carol), dave withdrawn. */
const running = (overrides: Partial<SwissView> = {}): SwissView =>
  swiss({
    status: 'started',
    startedAt: START,
    round: 2,
    standings: [
      standing(1, ALICE, 1, { buchholz: 1, sheet: [entry(1, 'win', 'game0001', BOB), entry(2, 'playing', 'game0003', CAROL, 'black')] }),
      standing(2, CAROL, 1, { sheet: [entry(1, 'forfeitWin', 'game0002', DAVE), entry(2, 'playing', 'game0003', ALICE)] }),
      standing(3, BOB, 0.5, { wins: 0, sheet: [entry(1, 'loss', 'game0001', ALICE, 'black'), entry(2, 'bye', null, null, null)] }),
      standing(4, DAVE, 0, { wins: 0, withdrawn: true, sheet: [entry(1, 'forfeitLoss', 'game0002', CAROL, 'black'), entry(2, 'withdrawn', null, null, null)] }),
    ],
    pairings: [
      [board(1, ALICE, BOB, 'game0001', 'ended', 'white'), board(1, CAROL, DAVE, 'game0002', 'forfeit', 'white')],
      [board(2, CAROL, ALICE, 'game0003', 'playing'), board(2, BOB, null, null, 'bye')],
    ],
    you: { joined: true, withdrawn: false, game: 'game0003' },
    ...overrides,
  });

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);

describe('the Swiss tournament', () => {
  it('shows the next Swiss, lets a player join and leave, and follows it over the socket', async () => {
    server
      .get('/api/swiss', { current: swiss(), recent: [] } satisfies SwissList)
      .post('/api/swiss/:id/join', swiss({ standings: [standing(1, ALICE, 0)], you: { joined: true, withdrawn: false, game: null } }))
      .post('/api/swiss/:id/withdraw', swiss({ standings: [], you: { joined: false, withdrawn: false, game: null } }));
    await openSite('/swiss', { account: ALICE });
    expect(find('.ligungi-arena__info h1').textContent).toBe('Swiss tournament');
    expect(find('.ligungi-arena__info .ligungi-arena__meta').textContent).toBe('Advanced · 15+10 · Rated · 4 rounds');
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'swiss:swiss001' });
    expect(pageText()).toContain('At least 4 players are needed to start: nobody has joined yet.');

    await click(button('Join'));
    expect(server.callsTo('/api/swiss/swiss001/join', 'POST')).toHaveLength(1);
    expect(pageText()).toContain("You're in. You'll get a reminder 10 minutes before");
    expect(find('.ligungi-arena__joined').textContent).toContain('alice');
    await click(button('Leave the Swiss'));
    expect(server.callsTo('/api/swiss/swiss001/withdraw', 'POST')).toHaveLength(1);
    expect(button('Join')).toBeDefined();

    // The server pushes the Swiss as its second round is played.
    server.push({ t: 'swiss', swiss: running() });
    await settle();
    expect(find('.ligungi-arena__clock').textContent).toBe('RoundsRound 2 of 4');
    expect(find('.ligungi-arena__bar').textContent).toContain('Your game of this round is on.');
    expect(find('.ligungi-arena__bar a').getAttribute('href')).toBe('/game0003');
    const rows = findAll('.ligungi-swiss__table tbody tr');
    expect(rows.map((row) => row.querySelector('td:nth-child(2) a')?.textContent)).toEqual(['alice', 'carol', 'bob', 'dave']);
    // Each round's result is a mark, with the result in words for screen readers and a link to the game.
    const alice = rows[0]!.querySelectorAll('.ligungi-swiss__cell');
    expect(alice[0]!.querySelector('a')?.getAttribute('href')).toBe('/game0001');
    expect(alice[0]!.querySelector('.ligungi-sr-only')?.textContent).toBe('Win against bob');
    expect(rows[1]!.querySelector('.ligungi-swiss__cell .ligungi-sr-only')?.textContent).toBe('Win by forfeit against dave');
    expect(rows[2]!.querySelectorAll('.ligungi-swiss__cell')[1]!.textContent).toBe('BBye');
    // Half points in the reader's language, and the withdrawn player said in words.
    expect(rows[2]!.textContent).toContain('0.5');
    expect(rows[3]!.textContent).toContain('(withdrawn)');
    expect(rows[3]!.querySelectorAll('.ligungi-swiss__cell')[1]!.textContent).toBe('WWithdrawn');
    // The pairings, the latest round first, each result in words.
    const rounds = findAll('.ligungi-swiss__round');
    expect(rounds.map((round) => round.querySelector('h3')?.textContent)).toEqual(['Round 2', 'Round 1']);
    expect(findAll('.ligungi-swiss__round li').map((li) => li.textContent)).toEqual([
      'carol vs. aliceIn progress',
      'bob: byeBye',
      'alice vs. bobWhite won',
      'carol vs. daveWhite won by forfeit',
    ]);
  });

  it('counts down the break between rounds, says when a player has the bye, and lets them withdraw', async () => {
    const nextRoundAt = Date.now() + 90_000;
    server
      .get('/api/swiss/:id', running({ nextRoundAt, you: { joined: true, withdrawn: false, game: null } }))
      .post('/api/swiss/:id/withdraw', running({ nextRoundAt, you: { joined: true, withdrawn: true, game: null } }));
    await openSite('/swiss/swiss001', { account: BOB });
    expect(find('.ligungi-arena__clock').textContent).toMatch(/^Round 3 starts in1:(29|30)$/);
    expect(find('.ligungi-arena__bar').textContent).toContain('You have the bye this round');

    await click(button('Withdraw'));
    expect(find('.ligungi-arena__bar').textContent).toContain("Withdraw from this Swiss? Your results so far stay, and you won't be paired again.");
    await click(button('Stay in'));
    expect(server.callsTo('/api/swiss/swiss001/withdraw', 'POST')).toHaveLength(0);
    await click(button('Withdraw'));
    await click(button('Yes, withdraw'));
    expect(server.callsTo('/api/swiss/swiss001/withdraw', 'POST')).toHaveLength(1);
    expect(find('.ligungi-arena__bar').textContent).toContain('You withdrew');
    expect(button('Withdraw')).toBeUndefined();
  });

  it('shows the final standings with the tiebreaks once finished, and the canceled ones', async () => {
    const finished = running({
      status: 'finished',
      finishedAt: START + 4 * 3_600_000,
      round: 2,
      standings: [
        standing(1, ALICE, 2, { buchholz: 2.5, sonnebornBerger: 1.5 }),
        standing(2, CAROL, 2, { buchholz: 1.5, sonnebornBerger: 1 }),
        standing(3, BOB, 1),
        standing(4, DAVE, 0, { withdrawn: true }),
      ],
      you: null,
    });
    server.get('/api/swiss/:id', finished).get('/api/swiss', {
      current: swiss({ id: 'swiss002' }),
      recent: [
        { id: 'swiss001', status: 'finished', startsAt: START, startedAt: START, finishedAt: START + 1, players: 4, winner: ALICE },
        { id: 'swiss000', status: 'canceled', startsAt: START - 1, startedAt: null, finishedAt: START, players: 0, winner: null },
      ],
    } satisfies SwissList);
    await openSite('/swiss/swiss001');
    expect(find('.ligungi-arena__head h1').textContent).toMatch(/^Swiss tournament · /);
    expect(find('.ligungi-arena__meta').textContent).toContain('Finished · 4 players');
    expect(find('.ligungi-swiss__table caption').textContent).toBe('Final standings');
    expect(find('.ligungi-swiss__table tbody tr').textContent).toContain('2.5');
    expect(findAll('.ligungi-swiss__table thead abbr').map((abbr) => abbr.getAttribute('title'))).toEqual([
      'Round 1',
      'Round 2',
      'Buchholz',
      'Sonneborn-Berger',
    ]);
    expect(find('.ligungi-arena__actions a').getAttribute('href')).toBe('/swiss');

    await openSite('/swiss');
    expect(findAll('.ligungi-arena__recent li').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/4 playersWinner: alice$/),
      expect.stringMatching(/Canceled$/),
    ]);

    server.get('/api/swiss/:id', swiss({ status: 'canceled', finishedAt: START + 600_000 }));
    await openSite('/swiss/swiss000');
    expect(find('.ligungi-arena__canceled').textContent).toBe('This Swiss was canceled: fewer than 4 players joined.');

    // With enough players, what stopped it was the site being down.
    const standings = [ALICE, BOB, CAROL, DAVE].map((account, i) => standing(i + 1, account, 0));
    server.get('/api/swiss/:id', swiss({ status: 'canceled', finishedAt: START + 900_000, standings }));
    await openSite('/swiss/swiss001');
    expect(find('.ligungi-arena__canceled').textContent).toBe('This Swiss was canceled: the site was down at its start time.');

    // Canceled on time with four names: one of them could not play, a suspended account for example.
    server.get('/api/swiss/:id', swiss({ status: 'canceled', finishedAt: START + 601_000, standings }));
    await openSite('/swiss/swiss002');
    expect(find('.ligungi-arena__canceled').textContent).toBe('This Swiss was canceled: fewer than 4 players joined.');
  });

  it('shows the next Swiss from the page of the one that just ended', async () => {
    server.get('/api/swiss', { current: running({ status: 'finished', finishedAt: START }), recent: [] } satisfies SwissList);
    await openSite('/swiss');
    const next = findAll<HTMLAnchorElement>('.ligungi-arena__actions a').find((link) => link.getAttribute('href') === '/swiss');
    server.get('/api/swiss', failure(503, 'internal'));
    await click(next);
    // The one that ended stays, with why the next did not come.
    expect(document.querySelector('.ligungi-arena--over')).not.toBeNull();
    server.get('/api/swiss', { current: swiss({ id: 'swiss002' }), recent: [] } satisfies SwissList);
    await click(find('.ligungi-load-error button'));
    expect(document.querySelector('.ligungi-arena--over')).toBeNull();
  });

  it('says why joining failed, and asks a visitor to sign in', async () => {
    server.get('/api/swiss', { current: swiss(), recent: [] } satisfies SwissList).post('/api/swiss/:id/join', failure(409, 'ratedBlocked', 'blocked'));
    await openSite('/swiss', { account: ALICE });
    await click(button('Join'));
    expect(find('.ligungi-swiss .error').textContent).not.toBe('');

    server.get('/api/swiss', { current: swiss({ you: null }), recent: [] } satisfies SwissList);
    await openSite('/swiss');
    expect(find('.ligungi-arena__cta').textContent).toBe('Sign in to join.');
  });

  it('says so when the Swiss does not exist, and when none is scheduled names the next date', async () => {
    await openSite('/swiss/nothere1');
    expect(find('.ligungi-swiss .ligungi-notice').textContent).toBe('Swiss tournament not found.');
    server.get('/api/swiss', { current: null, recent: [] } satisfies SwissList);
    await openSite('/swiss');
    expect(find('.ligungi-swiss .ligungi-notice').textContent).toMatch(/^Next Swiss tournament: .* · (10\+5|15\+10)$/);
    expect(find('.ligungi-arena__how li').textContent).toMatch(
      /^Every Sunday at 18:00 UTC: Advanced, rated, in 4 rounds\. The clock takes turns with the Arena's/,
    );
  });

  it('is in the Play menu, and on the home page under the Arena', async () => {
    await openSite('/learn');
    expect(findAll('#topnav a').some((link) => link.getAttribute('href') === '/swiss')).toBe(true);
    const arena: ArenaView = {
      id: 'arena001',
      status: 'created',
      mode: 'advanced',
      timeControl: { initial: 600, increment: 5 },
      rated: true,
      durationMinutes: 180,
      minPlayers: 4,
      startsAt: START,
      startedAt: null,
      endsAt: null,
      finishedAt: null,
      season: 'S0',
      players: 0,
      standings: [],
      games: [],
      you: null,
    };
    server.get('/api/arena', { current: arena, recent: [] } satisfies ArenaList);
    await openSite('/');
    await settle();
    expect(find('.ligungi-home__swiss a').getAttribute('href')).toBe('/swiss');
    // Sunday at 18:00 UTC (in the reader's time zone), with the clock of that weekend's Swiss.
    const next = nextSwissStart(Date.now());
    expect(new Date(next).getUTCDay()).toBe(0);
    const day = new Date(next).toLocaleString('en', { weekday: 'long' });
    const text = find('.ligungi-home__swiss').textContent!;
    expect(text.startsWith(`Next Swiss tournament: ${day}, `)).toBe(true);
    expect(text.endsWith(` · ${formatTimeControl(tournamentClock('swiss', next))}`)).toBe(true);
  });
});
