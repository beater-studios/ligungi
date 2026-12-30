// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { legalMoves, moveToString } from '@ligungi/engine';
import { ARENA, SCHEDULE, SWISS } from '@ligungi/protocol';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { Arenas, type ArenasOptions } from '../src/arenas.ts';
import { openDatabase, transaction, type Db } from '../src/db.ts';
import { Games, type NewGame } from '../src/games.ts';
import type { GameRoom } from '../src/room.ts';
import { ScheduledGames } from '../src/scheduled.ts';
import { Studies } from '../src/studies.ts';
import { SwissTournaments, type SwissOptions } from '../src/swiss.ts';
import { Users } from '../src/users.ts';

const MINUTE = 60_000;

let logged: MockInstance<typeof console.error>;
beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const setup = (start = Date.UTC(2026, 11, 10)) => {
  const clock = { now: start };
  const now = () => clock.now;
  const db = openDatabase(':memory:');
  const users = new Users(db, now);
  const ratingsChanged = vi.fn();
  const broadcast = vi.fn();
  const games: Games = new Games(db, users, { now, abortAfterMs: 60 * MINUTE, claimAfterMs: MINUTE, broadcast, ratingsChanged });
  const ids = (count: number) => Array.from({ length: count }, (_, i) => users.create(`Player${i + 1}`, 'x')!.id);
  return { clock, now, db, users, games, ratingsChanged, broadcast, ids };
};

const count = (db: Db, sql: string) => (db.prepare(`select count(*) as n from ${sql}`).get() as { n: number }).n;
const failOn = (db: Db, event: string, table: string, when = '1') =>
  db.exec(`create trigger broken before ${event} on ${table} when ${when} begin select raise(abort, 'broken'); end`);
const repair = (db: Db) => db.exec('drop trigger broken');

const rated = (white: string, black: string): NewGame => ({
  mode: 'intro',
  rated: true,
  timeControl: { initial: 600, increment: 5 },
  daysPerMove: null,
  freeDraft: false,
  players: { white: { sessionId: 'w', userId: white, name: 'White' }, black: { sessionId: 'b', userId: black, name: 'Black' } },
});
const playOne = (room: GameRoom) => {
  const color = room.game.position.turn;
  expect(room.move(color, moveToString(legalMoves(room.game.position)[0]!), room.plies)).toBeNull();
};

describe('transaction', () => {
  it('keeps everything or nothing, and a nested one belongs to the outer one', () => {
    const db = openDatabase(':memory:');
    db.exec('create table t (n integer)');
    expect(transaction(db, () => db.prepare('insert into t values (1)').run().changes)).toBe(1);
    expect(() =>
      transaction(db, () => {
        db.exec('insert into t values (2)');
        transaction(db, () => db.exec('insert into t values (3)'));
        throw new Error('broken');
      }),
    ).toThrow('broken');
    expect(db.isTransaction).toBe(false);
    expect(count(db, 't')).toBe(1);
  });

  it('is left closed when moving a chapter fails', () => {
    const { db, users, now } = setup();
    const studies = new Studies(db, now);
    const owner = users.create('Wing', 'x')!.id;
    const chapter = { name: 'One', fen: 'x', orientation: 'white' as const, root: { children: [] } as never };
    const id = studies.create(owner, 'Study', '', 'public', [], chapter);
    const second = studies.addChapter(id, { ...chapter, name: 'Two' });
    failOn(db, 'update', 'study_chapters');
    expect(() => studies.moveChapter(id, second.id, 0)).toThrow('broken');
    expect(db.isTransaction).toBe(false);
    repair(db);
    studies.moveChapter(id, second.id, 0);
    expect(studies.chapters(id).map(({ name }) => name)).toEqual(['Two', 'One']);
  });

  it('waits for nobody else: a command writing to the same file fails it whole', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-'));
    const db = openDatabase(join(dir, 'test.db'));
    db.exec('pragma busy_timeout = 0');
    const other = openDatabase(join(dir, 'test.db'));
    other.exec('begin immediate');
    expect(() => transaction(db, () => undefined)).toThrow(/locked/);
    expect(db.isTransaction).toBe(false);
    other.exec('rollback');
    db.close();
    other.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('the end of a rated game', () => {
  it('changes no rating until the game itself can be saved, then rates it once and shows it', () => {
    vi.useFakeTimers();
    const { db, users, games, ratingsChanged, broadcast, ids } = setup();
    const [white, black] = ids(2) as [string, string];
    const room = games.create(rated(white, black));
    playOne(room);
    playOne(room);
    failOn(db, 'update', 'games');
    expect(room.resign('white')).toBeNull();
    expect(room.status).toBe('ended');
    expect(users.rating(white, 'intro').games).toBe(0);
    expect(room.seats.white.ratingDiff).toBeNull();
    expect(ratingsChanged).not.toHaveBeenCalled();
    expect(db.prepare('select status from games').get()).toEqual({ status: 'started' });

    vi.advanceTimersByTime(6_000);
    expect(users.rating(white, 'intro').games).toBe(0);
    repair(db);
    broadcast.mockClear();
    vi.advanceTimersByTime(12_000);
    expect(users.rating(white, 'intro').games).toBe(1);
    expect(users.rating(black, 'intro').rating).toBeGreaterThan(1500);
    expect(room.seats.white.ratingDiff).toBeLessThan(0);
    expect(db.prepare('select status, white_diff from games').get()).toEqual({ status: 'ended', white_diff: room.seats.white.ratingDiff });
    expect(ratingsChanged).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it('voids a game whole or not at all', () => {
    const { db, users, games, ids } = setup();
    const [white, black] = ids(2) as [string, string];
    const room = games.create(rated(white, black));
    playOne(room);
    playOne(room);
    room.resign('white');
    const before = users.rating(black, 'intro').rating;
    failOn(db, 'update of voided', 'games');
    expect(() => games.voidGame(room.id)).toThrow('broken');
    expect(room.voided).toBe(false);
    expect(users.rating(black, 'intro').rating).toBe(before);
    repair(db);
    expect(games.voidGame(room.id)).toBe(room);
    expect(users.rating(black, 'intro').rating).toBeLessThan(before);
  });

  it('forgets a game that could not be created', () => {
    const { db, games, ids } = setup();
    const [white, black] = ids(2) as [string, string];
    failOn(db, 'insert', 'games');
    expect(() => games.create(rated(white, black))).toThrow('broken');
    expect(games.ongoing()).toEqual([]);
  });
});

describe('tournaments', () => {
  const arenaOf = (base: ReturnType<typeof setup>, overrides: Partial<ArenasOptions> = {}) =>
    new Arenas(base.db, base.games, base.users, {
      now: base.now,
      random: () => 0.5,
      schedule: false,
      presence: (_arena, userId) => `session-${userId}`,
      busy: () => false,
      changed: () => {},
      gameStarted: () => {},
      notice: () => {},
      push: () => {},
      announce: () => {},
      engineRestChanged: () => {},
      ...overrides,
    });
  const swissOf = (base: ReturnType<typeof setup>, overrides: Partial<SwissOptions> = {}) =>
    new SwissTournaments(base.db, base.games, base.users, {
      now: base.now,
      schedule: false,
      session: (userId) => `session-${userId}`,
      changed: () => {},
      gameStarted: () => {},
      notice: () => {},
      push: () => {},
      announce: () => {},
      engineRestChanged: () => {},
      ...overrides,
    });

  /** An Arena with four players and three games each, at its end. */
  const endedArena = (overrides: Partial<ArenasOptions> = {}) => {
    const base = setup();
    const arenas = arenaOf(base, overrides);
    const players = base.ids(ARENA.minPlayers);
    const id = arenas.create(base.clock.now + MINUTE);
    for (const player of players) arenas.join(id, player);
    base.clock.now += MINUTE;
    arenas.tick();
    // The games left aside: what matters here is how the Arena closes.
    for (const room of base.games.ongoing()) room.abort('white');
    base.db.prepare('update arena_pairings set status = ?').run('aborted');
    players.forEach((player, i) => base.db.prepare('update arena_players set games = 3, score = ? where user_id = ?').run(10 - i, player));
    base.clock.now += (ARENA.durationMinutes + ARENA.overtimeMinutes + 1) * MINUTE;
    return { ...base, arenas, players, id };
  };
  const statusOf = (db: Db) => (db.prepare('select status from arenas').get() as { status: string }).status;

  it('gives every place and trophy of an Arena even when telling a player fails', () => {
    const told: string[] = [];
    const announce = vi.fn();
    const { db, arenas, players } = endedArena({
      notice: (userId, kind) => {
        if (kind !== 'arenaResult') return;
        told.push(userId);
        if (told.length === 2) throw new Error('broken');
      },
      announce,
    });
    arenas.tick();
    expect(statusOf(db)).toBe('finished');
    expect(told).toEqual(players);
    expect(count(db, 'arena_players where rank is not null')).toBe(4);
    expect(db.prepare('select user_id from trophies').all()).toEqual([{ user_id: players[0] }]);
    expect(announce).toHaveBeenCalledWith(expect.objectContaining({ kind: 'finished' }));
    expect(logged).toHaveBeenCalledWith('arena notice failed', expect.any(Error));
  });

  it('closes an Arena again from the start when its prizes could not be stored', () => {
    const notice = vi.fn();
    const { db, arenas } = endedArena({ notice });
    notice.mockClear();
    failOn(db, 'insert', 'trophies');
    expect(() => arenas.tick()).toThrow('broken');
    expect(statusOf(db)).toBe('started');
    expect(count(db, 'arena_players where rank is not null')).toBe(0);
    expect(notice).not.toHaveBeenCalled();
    repair(db);
    arenas.tick();
    expect(statusOf(db)).toBe('finished');
    expect(count(db, 'trophies')).toBe(1);
  });

  it('names the champion of a season together with the trophy', () => {
    const { db, arenas, clock, players } = endedArena();
    arenas.tick();
    clock.now = Date.UTC(2027, 0, 2);
    failOn(db, 'insert', 'trophies');
    expect(() => arenas.tick()).toThrow('broken');
    expect(count(db, 'arena_seasons')).toBe(0);
    repair(db);
    arenas.tick();
    expect(db.prepare('select champion_id from arena_seasons').get()).toEqual({ champion_id: players[0] });
    expect(count(db, "trophies where kind = 'seasonChampion'")).toBe(1);
  });

  it('scores an Arena game whose result could not be stored when it ended', () => {
    const base = setup();
    const arenas = arenaOf(base);
    const players = base.ids(ARENA.minPlayers);
    const id = arenas.create(base.clock.now + MINUTE);
    for (const player of players) arenas.join(id, player);
    base.clock.now += MINUTE;
    arenas.tick();
    const [room] = base.games.ongoing() as [GameRoom];
    playOne(room);
    playOne(room);
    room.resign('white');
    const pairing = () => base.db.prepare('select status, winner from arena_pairings where game_id = ?').get(room.id);
    expect(pairing()).toEqual({ status: 'started', winner: null });
    base.clock.now += 1_000;
    arenas.tick();
    expect(pairing()).toEqual({ status: 'ended', winner: 'black' });
  });

  it('pairs a Swiss round for everyone even when telling a player fails', () => {
    const base = setup();
    let notices = 0;
    const started = vi.fn();
    const swiss = swissOf(base, {
      notice: () => {
        if (++notices === 3) throw new Error('broken');
      },
      gameStarted: started,
    });
    const id = swiss.create(base.clock.now + MINUTE);
    for (const player of base.ids(6)) swiss.join(id, player);
    base.clock.now += MINUTE;
    swiss.tick();
    expect(count(base.db, 'swiss_pairings')).toBe(3);
    expect(base.games.ongoing()).toHaveLength(3);
    expect(started).toHaveBeenCalledTimes(3);
  });

  it('pairs a Swiss round again whole when a board could not be stored', () => {
    const base = setup();
    const swiss = swissOf(base);
    const id = swiss.create(base.clock.now + MINUTE);
    for (const player of base.ids(Math.max(7, SWISS.minPlayers))) swiss.join(id, player);
    base.clock.now += MINUTE;
    failOn(base.db, 'insert', 'swiss_pairings', '(select count(*) from swiss_pairings) = 2');
    expect(() => swiss.tick()).toThrow('broken');
    expect(base.db.prepare('select status, round, started_at from swiss').get()).toEqual({ status: 'created', round: 0, started_at: null });
    expect(count(base.db, 'swiss_pairings')).toBe(0);
    expect(count(base.db, 'games')).toBe(0);
    expect(base.games.ongoing()).toEqual([]);
    repair(base.db);
    swiss.tick();
    expect(base.db.prepare('select status, round, started_at from swiss').get()).toEqual({ status: 'started', round: 1, started_at: base.clock.now });
    // Three boards and a bye.
    expect(count(base.db, 'swiss_pairings')).toBe(4);
    expect(base.games.ongoing()).toHaveLength(3);
  });

  it('starts a scheduled game once, and one that fails does not hold the others', () => {
    const base = setup();
    const [a, b, c, d] = base.ids(4) as [string, string, string, string];
    const scheduled = new ScheduledGames(base.db, base.games, base.users, {
      now: base.now,
      random: Math.random,
      notice: () => {},
      push: () => {},
      changed: () => {},
      listChanged: () => {},
      gameStarted: () => {},
    });
    const settings = { ...rated(a, b), rated: false, color: 'white', randomFirst: false } as never;
    const at = base.clock.now + 60 * MINUTE;
    const pairs = [
      [a, b],
      [c, d],
    ] as const;
    const ids = pairs.map(([creator, opponent]) => {
      const { id } = scheduled.create(creator, settings, at) as { id: string };
      expect(scheduled.join(id, opponent)).toBeNull();
      return id;
    });
    base.clock.now = at - SCHEDULE.checkInMs;
    pairs.forEach((pair, i) => {
      for (const userId of pair) expect(scheduled.checkIn(ids[i]!, { sessionId: `s-${userId}`, userId, name: 'x' })).toBeNull();
    });
    base.clock.now = at;
    failOn(base.db, 'insert', 'scheduled_attendance', `new.user_id = '${b}'`);
    scheduled.tick();
    scheduled.tick();
    expect(ids.map((id) => scheduled.view(id, null)!.status)).toEqual(['full', 'started']);
    expect(count(base.db, 'games')).toBe(1);
    repair(base.db);
    scheduled.tick();
    expect(scheduled.view(ids[0]!, null)!.status).toBe('started');
    expect(count(base.db, 'games')).toBe(2);
  });
});
