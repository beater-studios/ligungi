// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY_MS, SCHEDULE, type ScheduledGameView, type ScheduledList, type ServerMessage } from '@ligungi/protocol';
import { describe, expect, it, vi } from 'vitest';
import { casual, makeModerator, play, signup, startGame, useServer, type Client, type TestServer } from './helpers.ts';

const { start, client } = useServer();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A server on a clock the test moves by hand, and players signed up on it. */
const setup = async (...names: string[]) => {
  const clock = { now: Date.UTC(2026, 11, 8, 12) };
  const server = await start({ now: () => clock.now });
  const players: Client[] = [];
  for (const name of names) {
    const c = client();
    await signup(c, name);
    players.push(c);
  }
  return { clock, server, players };
};

const propose = (c: Client, startsAt: number, settings: object = casual) =>
  c.request<ScheduledGameView & { code?: string }>('POST', '/api/scheduled', { ...settings, startsAt });

const noticesOf = (server: TestServer, name: string) =>
  server.app.db.prepare('select n.kind, n.subject, n.ref from notices n join users u on u.id = n.user_id where u.username = ? order by n.id').all(name) as {
    kind: string;
    subject: string | null;
    ref: string | null;
  }[];

const statusOf = (server: TestServer, id: string) => server.app.scheduled.view(id, null)?.status;

const attendanceOf = (server: TestServer) =>
  server.app.db.prepare('select u.username as name, a.attended from scheduled_attendance a join users u on u.id = a.user_id order by u.username').all() as {
    name: string;
    attended: number;
  }[];

describe('proposing a scheduled game', () => {
  it('takes a live game with a clock, between 15 minutes and 7 days ahead, from a signed-in player', async () => {
    const { clock, players } = await setup('Gon');
    const [gon] = players as [Client];
    const at = clock.now + 2 * HOUR;

    expect((await client().request('POST', '/api/scheduled', { ...casual, startsAt: at })).status).toBe(401);
    expect((await propose(gon, at, { ...casual, timeControl: null, daysPerMove: 3 })).data.code).toBe('scheduleNeedsClock');
    expect((await propose(gon, clock.now + SCHEDULE.minAheadMs - 1)).data.code).toBe('invalidScheduleTime');
    expect((await propose(gon, clock.now + SCHEDULE.maxAheadMs + 1)).data.code).toBe('invalidScheduleTime');
    expect((await gon.request<{ code: string }>('POST', '/api/scheduled', casual)).data.code).toBe('invalidScheduleTime');

    const created = await propose(gon, at);
    expect(created.status).toBe(200);
    expect(created.data).toMatchObject({ startsAt: at, status: 'open', role: 'creator', opponent: null, gameId: null });
    expect(created.data.creator).toMatchObject({ name: 'Gon', attendance: null, here: false });

    const list = await client().request<ScheduledList>('GET', '/api/scheduled');
    expect(list.data.games.map((game) => game.id)).toEqual([created.data.id]);
    expect(list.data.standing).toBeNull();
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.standing).toEqual({
      noShows: 0,
      blockedUntil: null,
      ratedBlockedUntil: null,
      canScheduleRated: false,
    });
    expect((await client().request<ScheduledGameView[]>('GET', '/api/users/gon/scheduled')).data.map((game) => game.id)).toEqual([created.data.id]);
    expect((await client().request('GET', '/api/scheduled/nothere')).status).toBe(404);
  });

  it('allows at most three open at once', async () => {
    const { clock, players } = await setup('Gon');
    const [gon] = players as [Client];
    for (let i = 1; i <= SCHEDULE.maxOpen; i++) expect((await propose(gon, clock.now + i * HOUR)).status).toBe(200);
    expect((await propose(gon, clock.now + 5 * HOUR)).data.code).toBe('tooManyScheduled');
  });
});

describe('signing up and leaving', () => {
  it('gives the game to the first to sign up and tells the creator', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua', 'Leorio');
    const [gon, killua, leorio] = players as [Client, Client, Client];
    const { id } = (await propose(gon, clock.now + 2 * HOUR)).data;

    expect((await gon.request<{ code: string }>('POST', `/api/scheduled/${id}/join`)).data.code).toBe('ownScheduled');
    const joined = await killua.request<ScheduledGameView>('POST', `/api/scheduled/${id}/join`);
    expect(joined.data).toMatchObject({ status: 'full', role: 'opponent', opponent: { name: 'Killua' } });
    expect((await leorio.request<{ code: string }>('POST', `/api/scheduled/${id}/join`)).data.code).toBe('scheduledUnavailable');
    expect(noticesOf(server, 'Gon')).toEqual([{ kind: 'scheduledJoined', subject: null, ref: id }]);

    // A full game leaves the open list, but its players still see it there.
    expect((await leorio.request<ScheduledList>('GET', '/api/scheduled')).data.games).toEqual([]);
    expect((await killua.request<ScheduledList>('GET', '/api/scheduled')).data.games.map((game) => game.id)).toEqual([id]);
    expect((await leorio.request<{ code: string }>('POST', `/api/scheduled/${id}/leave`)).data.code).toBe('notInScheduled');
  });

  it('keeps out a player the creator blocked', async () => {
    const { clock, players } = await setup('Gon', 'Hisoka');
    const [gon, hisoka] = players as [Client, Client];
    await gon.request('POST', '/api/users/hisoka/block');
    const { id } = (await propose(gon, clock.now + 2 * HOUR)).data;
    expect((await hisoka.request<{ code: string }>('POST', `/api/scheduled/${id}/join`)).data.code).toBe('blockedPlayer');
  });

  it('lets anyone leave freely until 30 minutes before, and counts a later withdrawal as a no-show', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    const at = clock.now + 2 * HOUR;
    const { id } = (await propose(gon, at)).data;

    await killua.request('POST', `/api/scheduled/${id}/join`);
    const left = await killua.request<ScheduledGameView>('POST', `/api/scheduled/${id}/leave`);
    expect(left.data).toMatchObject({ status: 'open', opponent: null, role: null });
    expect(noticesOf(server, 'Gon').map((n) => n.kind)).toEqual(['scheduledLeft']);

    await killua.request('POST', `/api/scheduled/${id}/join`);
    clock.now = at - SCHEDULE.freeCancelMs + MINUTE;
    expect((await gon.request<ScheduledGameView>('POST', `/api/scheduled/${id}/leave`)).data.status).toBe('canceled');
    expect(noticesOf(server, 'Gon').at(-1)).toEqual({ kind: 'scheduledNoShow', subject: 'warning', ref: id });
    expect(noticesOf(server, 'Killua')).toEqual([{ kind: 'scheduledCanceled', subject: null, ref: id }]);
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.noShows).toBe(1);
    // Withdrawing a game nobody signed up for costs nothing, however late.
    const lone = (await propose(gon, clock.now + HOUR)).data.id;
    clock.now += HOUR - MINUTE;
    await gon.request('POST', `/api/scheduled/${lone}/leave`);
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.noShows).toBe(1);
  });
});

describe('the time of the game', () => {
  it('reminds both an hour and ten minutes before, opens "I\'m here" ten minutes before and starts the game when both are there', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    const at = clock.now + 3 * HOUR;
    const { id } = (await propose(gon, at)).data;
    await killua.request('POST', `/api/scheduled/${id}/join`);

    clock.now = at - HOUR;
    server.app.scheduled.tick();
    server.app.scheduled.tick();
    expect(noticesOf(server, 'Killua')).toEqual([{ kind: 'scheduledSoon', subject: 'hour', ref: id }]);

    expect((await gon.request<{ code: string }>('POST', `/api/scheduled/${id}/here`)).data.code).toBe('checkInClosed');
    clock.now = at - SCHEDULE.checkInMs;
    server.app.scheduled.tick();
    expect(
      noticesOf(server, 'Gon')
        .filter((n) => n.kind === 'scheduledSoon')
        .map((n) => n.subject),
    ).toEqual(['hour', 'soon']);

    for (const c of [gon, killua]) {
      await c.connect();
      c.send({ t: 'sub', topic: `scheduled:${id}` });
      await c.waitFor((m) => m.t === 'scheduledGame');
    }
    const here = await gon.request<ScheduledGameView>('POST', `/api/scheduled/${id}/here`);
    expect(here.data.creator.here).toBe(true);
    await killua.waitFor((m) => m.t === 'scheduledGame' && m.game.creator.here);
    await killua.request('POST', `/api/scheduled/${id}/here`);
    // Both are there, but the game waits for its time.
    expect(statusOf(server, id)).toBe('full');

    clock.now = at;
    server.app.scheduled.tick();
    const view = server.app.scheduled.view(id, null)!;
    expect(view.status).toBe('started');
    const redirects = await Promise.all([gon, killua].map((c) => c.waitFor((m): m is Extract<ServerMessage, { t: 'redirect' }> => m.t === 'redirect')));
    expect(redirects.map((m) => m.path)).toEqual([`/${view.gameId}`, `/${view.gameId}`]);
    const game = server.app.games.get(view.gameId!)!;
    expect(game.rated).toBe(false);
    expect(game.seats.white.name).toBe('Gon');
    expect(game.seats.black.name).toBe('Killua');
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.games).toEqual([]);
    expect(server.app.scheduled.attendance((await gon.request<{ user: { id: string } }>('GET', '/api/me')).data.user.id)).toEqual({ attended: 1, total: 1 });
  });

  it('skips the hour reminder for someone who signs up within the hour, and never keeps an earlier opponent confirmation', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua', 'Leorio');
    const [gon, killua, leorio] = players as [Client, Client, Client];
    const at = clock.now + 3 * HOUR;
    const { id } = (await propose(gon, at)).data;
    await killua.request('POST', `/api/scheduled/${id}/join`);
    clock.now = at - SCHEDULE.checkInMs;
    await killua.request('POST', `/api/scheduled/${id}/here`);
    // Killua leaves after confirming (a no-show, this late) and Leorio takes the seat.
    await killua.request('POST', `/api/scheduled/${id}/leave`);
    await leorio.request('POST', `/api/scheduled/${id}/join`);
    expect(server.app.scheduled.view(id, null)?.opponent).toMatchObject({ name: 'Leorio', here: false });
    server.app.scheduled.tick();
    expect(noticesOf(server, 'Leorio')).toEqual([{ kind: 'scheduledSoon', subject: 'soon', ref: id }]);
    await gon.request('POST', `/api/scheduled/${id}/here`);
    clock.now = at;
    server.app.scheduled.tick();
    expect(statusOf(server, id)).toBe('full');
  });

  it('calls the game off when nobody signed up by its time', async () => {
    const { clock, server, players } = await setup('Gon');
    const [gon] = players as [Client];
    const at = clock.now + HOUR;
    const { id } = (await propose(gon, at)).data;
    clock.now = at;
    server.app.scheduled.tick();
    expect(statusOf(server, id)).toBe('canceled');
    expect(noticesOf(server, 'Gon')).toEqual([]);
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.noShows).toBe(0);
  });

  it('marks whoever did not confirm five minutes after the time as a no-show, and blocks them as no-shows add up', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];

    const miss = async () => {
      const at = clock.now + HOUR;
      const { id } = (await propose(gon, at)).data;
      await killua.request('POST', `/api/scheduled/${id}/join`);
      clock.now = at - MINUTE;
      await gon.request('POST', `/api/scheduled/${id}/here`);
      clock.now = at + SCHEDULE.graceMs - 1;
      server.app.scheduled.tick();
      expect(statusOf(server, id)).toBe('full');
      clock.now = at + SCHEDULE.graceMs;
      server.app.scheduled.tick();
      expect(statusOf(server, id)).toBe('missed');
      return id;
    };

    const first = await miss();
    expect(noticesOf(server, 'Gon').at(-1)).toEqual({ kind: 'scheduledMissed', subject: null, ref: first });
    expect(noticesOf(server, 'Killua').at(-1)).toEqual({ kind: 'scheduledNoShow', subject: 'warning', ref: first });

    await miss();
    expect(noticesOf(server, 'Killua').at(-1)?.subject).toBe('day');
    const standing = (await killua.request<ScheduledList>('GET', '/api/scheduled')).data.standing!;
    expect(standing).toMatchObject({ noShows: 2, blockedUntil: clock.now + DAY_MS, ratedBlockedUntil: null });
    expect((await propose(killua, clock.now + HOUR)).data.code).toBe('scheduleBlocked');
    const other = (await propose(gon, clock.now + HOUR)).data.id;
    expect((await killua.request<{ code: string }>('POST', `/api/scheduled/${other}/join`)).data.code).toBe('scheduleBlocked');
    // A casual no-show leaves rated games alone.
    expect((await killua.request('POST', '/api/challenges', { ...casual, rated: true })).status).toBe(200);

    // The block ends after a day, and the no-shows stop counting after 30 days.
    clock.now += DAY_MS;
    expect((await killua.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.blockedUntil).toBeNull();
    clock.now += SCHEDULE.noShowDays * DAY_MS;
    expect((await killua.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.noShows).toBe(0);

    const exported = (
      await killua.request<{ scheduledGames: { games: unknown[]; attendance: { attended: boolean; strikes: number }[] } }>('GET', '/api/account/export')
    ).data;
    expect(exported.scheduledGames.games).toHaveLength(2);
    expect(exported.scheduledGames.attendance).toMatchObject([
      { attended: false, strikes: 1 },
      { attended: false, strikes: 1 },
    ]);
  });

  it('marks both as no-shows when neither came', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    const at = clock.now + HOUR;
    const { id } = (await propose(gon, at)).data;
    await killua.request('POST', `/api/scheduled/${id}/join`);
    clock.now = at + SCHEDULE.graceMs;
    server.app.scheduled.tick();
    expect(noticesOf(server, 'Gon').at(-1)?.kind).toBe('scheduledNoShow');
    expect(noticesOf(server, 'Killua').at(-1)?.kind).toBe('scheduledNoShow');
    expect((await gon.request<{ code: string }>('POST', `/api/scheduled/${id}/here`)).data.code).toBe('scheduledUnavailable');
  });
});

describe('rated scheduled games', () => {
  /** Plays `count` casual scheduled games between the two, both showing up. */
  const attend = async (server: TestServer, clock: { now: number }, a: Client, b: Client, count: number) => {
    for (let i = 0; i < count; i++) {
      const at = clock.now + HOUR;
      const { id } = (await propose(a, at)).data;
      await b.request('POST', `/api/scheduled/${id}/join`);
      clock.now = at - MINUTE;
      await a.request('POST', `/api/scheduled/${id}/here`);
      await b.request('POST', `/api/scheduled/${id}/here`);
      clock.now = at;
      server.app.scheduled.tick();
      expect(statusOf(server, id)).toBe('started');
    }
  };

  it('are open to accounts a week old that showed up for 80% of at least 3 scheduled games', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    const rated = { ...casual, rated: true };
    expect((await propose(gon, clock.now + HOUR, rated)).data.code).toBe('ratedScheduleNotAllowed');

    clock.now += SCHEDULE.rated.minAccountDays * DAY_MS;
    expect((await propose(gon, clock.now + HOUR, rated)).data.code).toBe('ratedScheduleNotAllowed');
    await attend(server, clock, gon, killua, SCHEDULE.rated.minGames);
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.canScheduleRated).toBe(true);
    expect((await propose(gon, clock.now + HOUR, rated)).status).toBe(200);
  });

  it('count a no-show twice and keep the player out of every rated game while blocked', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    clock.now += SCHEDULE.rated.minAccountDays * DAY_MS;
    await attend(server, clock, gon, killua, SCHEDULE.rated.minGames);
    // A rated game already under way when the block comes.
    const earlier = await startGame(gon, killua, { ...casual, rated: true });
    await play(killua, gon, await play(gon, killua, earlier.view));

    const at = clock.now + HOUR;
    const { id } = (await propose(gon, at, { ...casual, rated: true })).data;
    await killua.request('POST', `/api/scheduled/${id}/join`);
    clock.now = at - MINUTE;
    await gon.request('POST', `/api/scheduled/${id}/here`);
    clock.now = at + SCHEDULE.graceMs;
    server.app.scheduled.tick();

    expect(noticesOf(server, 'Killua').at(-1)).toEqual({ kind: 'scheduledNoShow', subject: 'day', ref: id });
    const standing = (await killua.request<ScheduledList>('GET', '/api/scheduled')).data.standing!;
    expect(standing.ratedBlockedUntil).toBe(clock.now + DAY_MS);
    expect((await killua.request<{ code: string }>('POST', '/api/challenges', { ...casual, rated: true })).data.code).toBe('ratedBlocked');
    expect((await killua.request<{ code: string }>('POST', '/api/seeks', { ...casual, rated: true })).data.code).toBe('ratedBlocked');
    const offered = await gon.request<{ id: string }>('POST', '/api/challenges', { ...casual, rated: true });
    expect((await killua.request<{ code: string }>('POST', `/api/challenges/${offered.data.id}/accept`)).data.code).toBe('ratedBlocked');
    // Nor does a rematch of the rated game they were playing.
    killua.send({ t: 'resign', game: earlier.id });
    await gon.waitGame(earlier.id, (g) => g.status === 'ended');
    killua.send({ t: 'rematch', game: earlier.id, action: 'offer' });
    expect(await killua.waitFor((m) => m.t === 'error' && m.code === 'ratedBlocked')).toBeTruthy();
    // Casual games stay open.
    expect((await killua.request('POST', '/api/challenges', casual)).status).toBe(200);

    clock.now += DAY_MS;
    expect((await killua.request('POST', '/api/challenges', { ...casual, rated: true })).status).toBe(200);
  });

  it('close rated games only for the block a rated no-show brought, never for a later casual one', async () => {
    const { clock, server, players } = await setup('Killua');
    const [killua] = players as [Client];
    const userId = (await killua.request<{ user: { id: string } }>('GET', '/api/me')).data.user.id;
    const miss = (scheduledId: string, weight: number, at: number) =>
      server.app.db
        .prepare('insert into scheduled_attendance (user_id, scheduled_id, attended, weight, at) values (?, ?, 0, ?, ?)')
        .run(userId, scheduledId, weight, at);

    // A rated no-show 20 days ago, its block long over, then a casual one now: a week without scheduled games, rated ones open.
    miss('rated001', 2, clock.now - 20 * DAY_MS);
    miss('casual01', 1, clock.now);
    expect(server.app.scheduled.standing(userId)).toMatchObject({ blockedUntil: clock.now + 7 * DAY_MS, ratedBlockedUntil: null });
    expect((await killua.request('POST', '/api/challenges', { ...casual, rated: true })).status).toBe(200);

    // A rated no-show, then a casual one an hour later: rated games stay closed for the rated one's day, not the week.
    clock.now += 31 * DAY_MS;
    miss('rated002', 2, clock.now - HOUR);
    miss('casual02', 1, clock.now);
    expect(server.app.scheduled.standing(userId)).toMatchObject({ blockedUntil: clock.now + 7 * DAY_MS, ratedBlockedUntil: clock.now - HOUR + DAY_MS });
  });
});

describe('the scheduled games socket', () => {
  it('sends the list and one game, and refuses a game that does not exist', async () => {
    const { clock, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    await killua.connect();
    killua.send({ t: 'sub', topic: 'scheduled' });
    const first = await killua.waitFor((m): m is Extract<ServerMessage, { t: 'scheduled' }> => m.t === 'scheduled');
    expect(first.list.games).toEqual([]);

    const { id } = (await propose(gon, clock.now + HOUR)).data;
    const next = await killua.waitFor((m): m is Extract<ServerMessage, { t: 'scheduled' }> => m.t === 'scheduled' && m.list.games.length === 1);
    expect(next.list.games[0]?.id).toBe(id);

    killua.send({ t: 'sub', topic: `scheduled:${id}` });
    const game = await killua.waitFor((m): m is Extract<ServerMessage, { t: 'scheduledGame' }> => m.t === 'scheduledGame');
    expect(game.game).toMatchObject({ id, role: null });
    killua.send({ t: 'sub', topic: 'scheduled:nothere' });
    await killua.waitFor((m) => m.t === 'error' && m.code === 'scheduledNotFound');
  });
});

describe('what happens to a scheduled game besides its players leaving', () => {
  it('never counts against a creator whose opponent signed up in the last minutes', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    const at = clock.now + 2 * HOUR;
    const { id } = (await propose(gon, at)).data;
    // Nobody came, and Gon left the site.
    clock.now = at - MINUTE;
    expect((await killua.request('POST', `/api/scheduled/${id}/join`)).status).toBe(200);
    clock.now = at + SCHEDULE.graceMs;
    server.app.scheduled.tick();
    expect(statusOf(server, id)).toBe('missed');
    expect(attendanceOf(server)).toEqual([{ name: 'Killua', attended: 0 }]);

    // Nor does withdrawing it then.
    const late = (await propose(gon, clock.now + HOUR)).data.id;
    clock.now += HOUR - MINUTE;
    await killua.request('POST', `/api/scheduled/${late}/join`);
    await gon.request('POST', `/api/scheduled/${late}/leave`);
    expect((await gon.request<ScheduledList>('GET', '/api/scheduled')).data.standing?.noShows).toBe(0);
  });

  it('is called off, with no no-show, when the server was down while the players could confirm', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-'));
    try {
      const databasePath = join(dir, 'games.db');
      const clock = { now: Date.UTC(2026, 11, 8, 12) };
      let server = await start({ now: () => clock.now, databasePath });
      const gon = client();
      const killua = client();
      await signup(gon, 'Gon');
      await signup(killua, 'Killua');
      const at = clock.now + 2 * HOUR;
      const { id } = (await propose(gon, at)).data;
      await killua.request('POST', `/api/scheduled/${id}/join`);
      await server.close();
      clock.now = at + SCHEDULE.graceMs + MINUTE;
      server = await start({ now: () => clock.now, databasePath });
      expect(statusOf(server, id)).toBe('canceled');
      expect(attendanceOf(server)).toEqual([]);
      for (const name of ['Gon', 'Killua']) expect(noticesOf(server, name).at(-1)).toEqual({ kind: 'scheduledCanceled', subject: 'outage', ref: id });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('loses its opponent when either blocks the other, with no no-show, and leaves their lists', async () => {
    const { clock, server, players } = await setup('Gon', 'Hisoka');
    const [gon, hisoka] = players as [Client, Client];
    const at = clock.now + 2 * HOUR;
    const mine = (await propose(gon, at)).data.id;
    const theirs = (await propose(hisoka, at + HOUR)).data.id;
    await hisoka.request('POST', `/api/scheduled/${mine}/join`);
    await gon.request('POST', `/api/scheduled/${theirs}/join`);
    clock.now = at - 20 * MINUTE;
    await gon.request('POST', '/api/users/hisoka/block');
    expect([statusOf(server, mine), statusOf(server, theirs)]).toEqual(['open', 'open']);
    expect(noticesOf(server, 'Hisoka').slice(-2)).toEqual([
      { kind: 'scheduledCanceled', subject: null, ref: mine },
      { kind: 'scheduledLeft', subject: null, ref: theirs },
    ]);
    expect(attendanceOf(server)).toEqual([]);
    const listOf = async (c: Client) => (await c.request<ScheduledList>('GET', '/api/scheduled')).data.games.map((game) => game.id);
    expect([await listOf(gon), await listOf(hisoka), await listOf(client())]).toEqual([[mine], [theirs], [mine, theirs]]);
  });

  it('loses a player suspended past its time, and keeps one back by then', async () => {
    const { clock, server, players } = await setup('Gon', 'Hisoka', 'Zeno');
    const [gon, hisoka, zeno] = players as [Client, Client, Client];
    makeModerator(server, 'Zeno');
    const soon = (await propose(gon, clock.now + 2 * HOUR)).data.id;
    const own = (await propose(hisoka, clock.now + 3 * HOUR)).data.id;
    const later = (await propose(gon, clock.now + 5 * DAY_MS)).data.id;
    for (const id of [soon, later]) await hisoka.request('POST', `/api/scheduled/${id}/join`);
    await gon.request('POST', `/api/scheduled/${own}/join`);
    expect((await zeno.request('POST', '/api/mod/users/hisoka/suspend', { days: 1, reason: 'teste' })).status).toBe(200);
    expect([soon, own, later].map((id) => statusOf(server, id))).toEqual(['open', 'canceled', 'full']);
    expect(noticesOf(server, 'Gon').slice(-2)).toEqual([
      { kind: 'scheduledLeft', subject: null, ref: soon },
      { kind: 'scheduledCanceled', subject: null, ref: own },
    ]);
    expect(attendanceOf(server)).toEqual([]);
  });

  it('opens again, or is canceled, when a player deletes their account, and the other is told', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua', 'Leorio');
    const [gon, killua, leorio] = players as [Client, Client, Client];
    const joined = (await propose(gon, clock.now + 2 * HOUR)).data.id;
    const proposed = (await propose(killua, clock.now + 3 * HOUR)).data.id;
    await killua.request('POST', `/api/scheduled/${joined}/join`);
    await leorio.request('POST', `/api/scheduled/${proposed}/join`);
    await gon.connect();
    gon.send({ t: 'sub', topic: `scheduled:${joined}` });
    await gon.waitFor((m) => m.t === 'scheduledGame' && m.game.status === 'full');
    expect((await killua.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    await gon.waitFor((m) => m.t === 'scheduledGame' && m.game.status === 'open');
    expect(noticesOf(server, 'Gon').at(-1)).toEqual({ kind: 'scheduledLeft', subject: null, ref: joined });
    expect(noticesOf(server, 'Leorio').at(-1)).toEqual({ kind: 'scheduledCanceled', subject: null, ref: proposed });
  });

  it('draws the colors and who starts from the same source as the lobby', async () => {
    const { clock, server, players } = await setup('Gon', 'Killua');
    const [gon, killua] = players as [Client, Client];
    const playOnce = async () => {
      const at = clock.now + HOUR;
      const { id } = (await propose(gon, at, { ...casual, color: 'random', randomFirst: true })).data;
      await killua.request('POST', `/api/scheduled/${id}/join`);
      clock.now = at - MINUTE;
      for (const c of [gon, killua]) await c.request('POST', `/api/scheduled/${id}/here`);
      clock.now = at;
      server.app.scheduled.tick();
      const room = server.app.games.get(server.app.scheduled.view(id, null)!.gameId!)!;
      return [room.seats.white.name, room.firstPlayer];
    };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    try {
      expect(await playOnce()).toEqual(['Killua', 'black']);
      random.mockReturnValue(0.1);
      expect(await playOnce()).toEqual(['Gon', 'white']);
    } finally {
      random.mockRestore();
    }
  });
});
