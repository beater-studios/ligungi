// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ARENA, DAY_MS, SWISS } from '@ligungi/protocol';
import { describe, expect, it, vi } from 'vitest';
import { arenaMessage } from '../src/arena-announce.ts';
import { Arenas, type ArenasOptions } from '../src/arenas.ts';
import { openDatabase } from '../src/db.ts';
import { Games } from '../src/games.ts';
import { PERMANENT_SUSPENSION } from '../src/moderation.ts';
import { swissMessage } from '../src/swiss-announce.ts';
import { SwissTournaments, type SwissOptions } from '../src/swiss.ts';
import { Users } from '../src/users.ts';

const MINUTE = 60_000;

const setup = (start: number) => {
  const clock = { now: start };
  const now = () => clock.now;
  const db = openDatabase(':memory:');
  const users = new Users(db, now);
  const games = new Games(db, users, { now, abortAfterMs: 60 * MINUTE, claimAfterMs: MINUTE, broadcast: () => {} });
  const told = { changed: () => {}, gameStarted: () => {}, notice: () => {}, push: () => {}, engineRestChanged: () => {} };
  const arenas = (overrides: Partial<ArenasOptions> = {}) =>
    new Arenas(db, games, users, {
      now,
      random: () => 0.5,
      schedule: false,
      presence: (_arena, userId) => `session-${userId}`,
      busy: () => false,
      announce: () => {},
      ...told,
      ...overrides,
    });
  const swiss = (overrides: Partial<SwissOptions> = {}) =>
    new SwissTournaments(db, games, users, { now, schedule: false, session: (userId) => `session-${userId}`, announce: () => {}, ...told, ...overrides });
  const ids = (count: number, prefix = 'Player') => Array.from({ length: count }, (_, i) => users.create(`${prefix}${i + 1}`, 'x')!.id);
  /** A finished Arena of a season with the score of each player, in the order they placed. */
  const finished = (id: string, startsAt: number, scores: Array<[string, number]>, season = 'S0', status = 'finished') => {
    db.prepare(
      `insert into arenas (id, status, mode, clock_initial, clock_increment, duration, min_players, starts_at, started_at, finished_at, season, created_at)
       values (?, ?, 'advanced', 600, 5, 180, 4, ?, ?, ?, ?, ?)`,
    ).run(id, status, startsAt, startsAt, startsAt, season, startsAt);
    scores.forEach(([userId, score], i) =>
      db
        .prepare('insert into arena_players (arena_id, user_id, rating, score, games, rank, scored_at, joined_at) values (?, ?, 1500, ?, 4, ?, ?, ?)')
        .run(id, userId, score, i + 1, startsAt, startsAt),
    );
  };
  return { clock, db, users, games, arenas, swiss, ids, finished };
};

describe('a tournament the server was down for', () => {
  const at = Date.UTC(2027, 0, 9, 18);

  it('is canceled when it comes back too late, whoever joined, and the next one is created', () => {
    const base = setup(at - 60 * MINUTE);
    const announce = vi.fn();
    const arenas = base.arenas({ schedule: true, announce });
    arenas.tick();
    const id = arenas.list(null).current!.id;
    for (const userId of base.ids(5)) arenas.join(id, userId);
    base.clock.now = at + 12 * 60 * MINUTE;
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('canceled');
    expect(base.games.ongoing()).toHaveLength(0);
    expect(arenas.list(null).current).toMatchObject({ status: 'created', startsAt: at + 7 * DAY_MS });
    const canceled = announce.mock.calls.map(([event]) => event).find((event) => event.kind === 'canceled');
    expect(canceled).toMatchObject({ joined: 5, needed: ARENA.minPlayers });
    expect(arenaMessage(canceled, 'https://ligungi.org', null, () => null).content).toContain('the site was down at its time');
  });

  it('still starts after a short restart', () => {
    const base = setup(at - MINUTE);
    const arenas = base.arenas();
    const id = arenas.create(at);
    for (const userId of base.ids(4)) arenas.join(id, userId);
    base.clock.now = at + (ARENA.startGraceMinutes - 1) * MINUTE;
    arenas.tick();
    expect(arenas.view(id, null)!.status).toBe('started');
    base.games.close();
  });

  it('is canceled in a Swiss too, instead of losing every game by forfeit', () => {
    const sunday = at + DAY_MS;
    const base = setup(sunday - 60 * MINUTE);
    const announce = vi.fn();
    const swiss = base.swiss({ announce });
    const id = swiss.create(sunday);
    for (const userId of base.ids(8)) swiss.join(id, userId);
    base.clock.now = sunday + 90 * MINUTE;
    swiss.tick();
    expect(swiss.view(id, null)!.status).toBe('canceled');
    expect(base.games.ongoing()).toHaveLength(0);
    const canceled = announce.mock.calls.map(([event]) => event).find((event) => event.kind === 'canceled');
    expect(swissMessage(canceled, 'https://ligungi.org', null, () => null).content).toContain('the site was down at its time');
  });
});

describe('a Swiss with a suspended player', () => {
  it('neither counts nor pairs who cannot play now', () => {
    const at = Date.UTC(2027, 0, 10, 18);
    const base = setup(at - MINUTE);
    const players = base.ids(5);
    const swiss = base.swiss({ sidelined: (userId) => userId === players[0] });
    const id = swiss.create(at);
    for (const userId of players) swiss.join(id, userId);
    base.clock.now = at;
    swiss.tick();
    const [round] = swiss.view(id, null)!.pairings;
    expect(round).toHaveLength(2);
    expect(round!.flatMap(({ white, black }) => [white.id, black?.id])).not.toContain(players[0]);
    base.games.close();

    const few = setup(at);
    const four = few.ids(SWISS.minPlayers);
    const waiting = few.swiss({ sidelined: (userId) => userId === four[0] });
    const short = waiting.create(at);
    for (const userId of four) waiting.join(short, userId);
    waiting.tick();
    expect(waiting.view(short, null)!.status).toBe('created');
  });
});

describe('a season', () => {
  const week = (n: number) => Date.UTC(2026, 11, 5 + 7 * n, 18);

  it('breaks a full tie by who reached the points first, never by the name', () => {
    const base = setup(week(3));
    const [anna, zoe, bruno, yuri] = ['Anna', 'Zoe', 'Bruno', 'Yuri'].map((name) => base.users.create(name, 'x')!.id) as [string, string, string, string];
    // Zoe and Anna: the same points, Arenas and best result, Zoe a week earlier. Bruno and Yuri: all in the same Arenas.
    base.finished('one', week(0), [
      [zoe, 10],
      [yuri, 6],
      [bruno, 6],
      [anna, 2],
    ]);
    base.finished('two', week(1), [
      [anna, 10],
      [zoe, 2],
    ]);
    const standings = base.arenas().season('S0')!.standings;
    expect(standings.map((s) => [s.user.name, s.points, s.rank])).toEqual([
      ['Zoe', 10, 1],
      ['Anna', 10, 2],
      ['Yuri', 6, 3],
      ['Bruno', 6, 4],
    ]);
  });

  it('has no champion while one of its Arenas is not over', () => {
    const base = setup(Date.UTC(2027, 0, 1, 1));
    const players = base.ids(4);
    base.finished(
      'one',
      week(0),
      players.map((id, i) => [id, 10 - i]),
    );
    base.finished('two', week(3), [], 'S0', 'created');
    const arenas = base.arenas();
    arenas.tick();
    // Canceled at the first tick, since its time is long gone: from the next one the season is complete.
    expect(base.db.prepare('select count(*) as n from arena_seasons').get()).toEqual({ n: 0 });
    arenas.tick();
    expect(base.db.prepare('select champion_id from arena_seasons').all()).toEqual([{ champion_id: players[0] }]);
  });

  it('is worked out once for the profiles, until another Arena ends', () => {
    const base = setup(week(1));
    const players = base.ids(3);
    base.finished(
      'one',
      week(0),
      players.map((id, i) => [id, 10 - i]),
    );
    const arenas = base.arenas();
    const season = vi.spyOn(arenas, 'season');
    expect(players.map((id) => arenas.playerArenas(id).seasons)).toMatchObject([[{ rank: 1, players: 3 }], [{ rank: 2 }], [{ rank: 3 }]]);
    expect(season).toHaveBeenCalledTimes(1);
    base.clock.now += MINUTE;
    arenas.playerArenas(players[0]!);
    expect(season).toHaveBeenCalledTimes(2);
  });
});

describe('the Arenas on a profile', () => {
  it('are gone for an account suspended for good', () => {
    const base = setup(Date.UTC(2026, 11, 6));
    const [gon] = base.ids(1) as [string];
    base.finished('one', Date.UTC(2026, 11, 5, 18), [[gon, 10]]);
    base.db
      .prepare(`insert into trophies (user_id, kind, arena_id, place, players, season, created_at) values (?, 'arenaChampion', 'one', 1, 8, 'S0', 0)`)
      .run(gon);
    const arenas = base.arenas();
    expect(arenas.playerArenas(gon)).toMatchObject({ counts: { champion: 1, arenas: 1 }, trophies: [{ kind: 'arenaChampion' }], history: [{ arena: 'one' }] });
    const suspend = base.db.prepare('update users set suspended_until = ? where id = ?');
    suspend.run(PERMANENT_SUSPENSION, gon);
    expect(arenas.playerArenas(gon)).toEqual({
      counts: { champion: 0, podium: 0, top: 0, arenas: 0, seasons: 0 },
      seasons: [],
      trophies: [],
      history: [],
    });
    // For a few days only, everything stays.
    suspend.run(base.clock.now + 7 * DAY_MS, gon);
    expect(arenas.playerArenas(gon).counts.champion).toBe(1);
  });
});

describe('the games of one player in the Arenas', () => {
  it('are found without reading every pairing and every game', () => {
    const { db } = setup(0);
    const plan = db
      .prepare(
        `explain query plan select count(*) from arena_pairings where counted = 1 and (white_user = ?1 or black_user = ?1)
         and game_id not in (select id from games where voided = 1)`,
      )
      .all('x') as Array<{ detail: string }>;
    const steps = plan.map((row) => row.detail).join('\n');
    expect(steps).toMatch(/arena_pairings_white/);
    expect(steps).toMatch(/games_voided/);
    expect(steps).not.toMatch(/SCAN (arena_pairings|games)$/m);
  });
});
