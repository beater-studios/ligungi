// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, type Color, type Position } from '@ligungi/engine';
import { puzzleInfo } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import { WRAPPED } from '@ligungi/protocol';
import { describe, expect, it, vi } from 'vitest';
import { openDatabase, type Db } from '../src/db.ts';
import { DraftExplorer } from '../src/explorer.ts';
import { PuzzleStore } from '../src/puzzles.ts';
import { inSlices } from '../src/slices.ts';
import { Users } from '../src/users.ts';
import { Wrapped } from '../src/wrapped.ts';

/** Every statement the database is asked for from now on. */
const statementsOf = (db: Db): string[] => {
  const seen: string[] = [];
  const prepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    seen.push(sql);
    return prepare(sql);
  });
  return seen;
};

describe('work in slices', () => {
  it('lets the rest of the server run in between, and stops when told', async () => {
    const order: string[] = [];
    setImmediate(() => order.push('other work'));
    const slow = (item: number) => {
      const until = performance.now() + 10;
      while (performance.now() < until);
      order.push(`item ${item}`);
    };
    expect(await inSlices([1, 2, 3], slow, () => false)).toBe(true);
    expect(order).toEqual(['item 1', 'other work', 'item 2', 'item 3']);
    let done = 0;
    expect(
      await inSlices(
        [1, 2, 3],
        () => done++,
        () => done === 2,
      ),
    ).toBe(false);
    expect(done).toBe(2);
  });
});

describe('draft explorer', () => {
  const setup = () => {
    const db = openDatabase(':memory:');
    const clock = { now: 1000 };
    const insert = db.prepare(
      `insert into games (id, mode, rated, first_player, white_session, white_name, black_session, black_name, moves, status, winner, reason,
         white_rating, black_rating, created_at, updated_at)
       values (?, 'advanced', 1, 'white', 'w', 'White', 'b', 'Black', ?, 'ended', 'white', 'resign', ?, ?, 0, 0)`,
    );
    const add = (id: string, moves: string, rating = 1500) => insert.run(id, moves, rating, rating);
    return { db, clock, add, explorer: new DraftExplorer(db, () => clock.now) };
  };

  it('reads the stored games once, and each one that ends or is voided later on its own', async () => {
    const { db, clock, add, explorer } = setup();
    add('g1', 'M*e1 M*e9 done');
    add('g2', 'M*e1 M*e9 done', 1800);
    const total = async (band: 'all' | 'below1400' | '1400to1700' | 'from1700' = 'all') => (await explorer.query('advanced', band, false, null)).total.games;
    expect(await total()).toBe(2);

    const statements = statementsOf(db);
    clock.now += 60 * 60_000;
    expect(await total()).toBe(2);
    expect([await total('below1400'), await total('1400to1700'), await total('from1700')]).toEqual([0, 1, 1]);
    expect(statements).toEqual([]);

    add('g3', 'M*e2 M*e9 done', 1300);
    explorer.gameEnded('g3');
    explorer.gameVoided('g1');
    const view = await explorer.query('advanced', 'all', false, null);
    expect(view.moves.map(({ move, games }) => [move, games])).toEqual([
      ['M*e1', 1],
      ['M*e2', 1],
    ]);
    expect(view.updatedAt).toBe(clock.now);
  });

  it('leaves out a game it cannot read, without losing the others', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, add, explorer } = setup();
    add('g1', 'M*e1 M*e9 done');
    add('g2', 'M*e1 M*e1 M*e1 done');
    const [total] = [(await explorer.query('advanced', 'all', false, null)).total.games];
    expect(total).toBeGreaterThanOrEqual(1);
    logged.mockRestore();
    db.close();
  });
});

describe('puzzle ranking and runs', () => {
  const setup = () => {
    const db = openDatabase(':memory:');
    const clock = { now: Date.UTC(2026, 11, 10) };
    const users = new Users(db, () => clock.now);
    const store = new PuzzleStore(db, () => clock.now);
    const player = (name: string, rating: number, joined = true): string => {
      const id = users.create(name, 'x')!.id;
      db.prepare('insert into puzzle_ratings (user_id, rating, deviation, volatility, games) values (?, ?, 60, 0.06, 5)').run(id, rating);
      db.prepare('insert into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at) values (?, ?, 1, ?, 0, ?)').run(
        id,
        PUZZLES[0]!.id,
        rating,
        clock.now,
      );
      if (joined) store.setOnRanking(id, true);
      return id;
    };
    return { db, clock, store, player };
  };

  it('adds up the tries of every player once a minute, and those of who asks at once', () => {
    const { db, clock, store, player } = setup();
    const [ging, cheadle] = [player('Ging', 1700), player('Cheadle', 1600)];
    const undecided = player('Netero', 1900, false);
    expect(store.ranking(null).byRating.map((row) => row.user.name)).toEqual(['Ging', 'Cheadle']);

    const statements = statementsOf(db);
    store.ranking(null);
    store.ranking(null);
    expect(statements.filter((sql) => sql.includes('puzzle_attempts'))).toEqual([]);

    // Cheadle's rating shows at once to Cheadle, and to the others within the minute.
    db.prepare('update puzzle_ratings set rating = 1800 where user_id = ?').run(cheadle);
    expect(store.ranking(cheadle).you).toMatchObject({ rating: 1800, place: 1 });
    expect(store.ranking(cheadle).byRating.map((row) => row.user.name)).toEqual(['Cheadle', 'Ging']);
    expect(store.ranking(undecided).you).toMatchObject({ joined: false, place: 1 });
    expect(store.ranking(ging).you).toMatchObject({ place: 1 });
    clock.now += 60_000;
    expect(store.ranking(ging).you).toMatchObject({ place: 2 });

    // Leaving, or being banned or renamed, shows at once.
    store.setOnRanking(cheadle, false);
    expect(store.ranking(null).byRating.map((row) => row.user.name)).toEqual(['Ging']);
    db.prepare("update users set username = 'Gin' where id = ?").run(ging);
    store.rankingChanged();
    expect(store.ranking(null).byRating.map((row) => row.user.name)).toEqual(['Gin']);
  });

  it('draws each puzzle of a run among the closest to its curve, never twice', () => {
    const db = openDatabase(':memory:');
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const store = new PuzzleStore(db, Date.now, random);
    const ratings = new Map(PUZZLES.map((puzzle) => [puzzle.id, puzzleInfo(puzzle).startRating]));
    const curves = { streak: [20, PUZZLES.length], storm: [10, 150], racer: [12, 80] } as const;
    for (const [kind, [step, count]] of Object.entries(curves) as Array<[keyof typeof curves, readonly [number, number]]>) {
      const ids = store.sequence(kind);
      expect(ids).toHaveLength(count);
      expect(new Set(ids).size).toBe(count);
      const left = new Map(ratings);
      ids.forEach((id, i) => {
        const distance = (rating: number) => Math.abs(rating - (1000 + i * step));
        // No more than five of those left are strictly closer.
        const closer = [...left.values()].filter((rating) => distance(rating) < distance(ratings.get(id)!)).length;
        expect(closer).toBeLessThan(6);
        left.delete(id);
      });
    }
  });
});

describe('the pass over the year', () => {
  const HOUR = 3_600_000;

  /** Moves from the start of a game whose pieces are on the board already, the same every time. */
  const movesOf = (plies: number, skip: number): string[] => {
    let position: Position = initialPosition('intro', 'white');
    const out: string[] = [];
    for (let i = 0; i < plies; i++) {
      const moves = legalMoves(position).filter((move) => move.kind === 'move');
      const move = moves[(i * skip) % moves.length];
      if (!move) break;
      out.push(moveToString(move));
      position = applyMove(position, move);
    }
    return out;
  };

  const setup = () => {
    const db = openDatabase(':memory:');
    const clock = { now: WRAPPED.yearEnd + HOUR };
    const users = new Users(db, () => clock.now);
    const make = () => new Wrapped(db, users, { now: () => clock.now, ready: () => {}, dailyDays: () => [] });
    const ids = ['Ana', 'Bia', 'Caio'].map((name) => users.create(name, 'x')!.id) as [string, string, string];
    db.exec("update users set country = 'br'");
    let next = 0;
    const store = (white: string, black: string, winner: Color, reason: string, moves: readonly string[], length = moves.length): string => {
      const id = `game${next++}`;
      const at = WRAPPED.yearEnd - 100 * HOUR + next * HOUR;
      db.prepare(
        `insert into games (id, mode, rated, clock_initial, clock_increment, first_player, white_session, white_user, white_name, black_session,
           black_user, black_name, moves, status, winner, reason, created_at, ended_at, updated_at, board_moves)
         values (?, 'intro', 1, 600, 0, 'white', 'w', ?, 'W', 'b', ?, 'B', ?, 'ended', ?, ?, ?, ?, ?, ?)`,
      ).run(id, white, black, moves.join(' '), winner, reason, at - HOUR, at, at, length);
      return id;
    };
    const [ana, bia, caio] = ids;
    for (let i = 1; i <= 6; i++) store(ana, bia, 'white', 'resign', movesOf(30, i));
    // Its last move is White's, who mates.
    const mate = store(ana, caio, 'white', 'mate', movesOf(31, 5), 90);
    store(bia, ana, 'black', 'mate', movesOf(20, 3), 40);
    return { db, clock, make, ids, mate, users };
  };

  /** The figures of a pass made from the games as they are now. */
  const fresh = async (db: Db, make: () => Wrapped, userId: string) => {
    db.exec('delete from wrapped_years; delete from wrapped_snapshots');
    return make().view(userId, 'UTC');
  };

  it('is kept once the year is over, so another start replays no game', async () => {
    const { db, make, ids } = setup();
    const first = await make().view(ids[0], 'UTC');
    expect(first.community).toMatchObject({ games: 8, checkmates: 2, countries: ['br'] });
    expect(first.community.longest).toMatchObject({ id: 'game6', moves: 90, white: { name: 'Ana' }, black: { name: 'Caio' } });
    const statements = statementsOf(db);
    const again = await make().view(ids[0], 'UTC');
    expect(again).toEqual(first);
    expect(statements.filter((sql) => sql.startsWith('select id from games') || sql.startsWith('select * from games'))).toEqual([]);
  });

  it('takes a voided game out without going over the others', async () => {
    const { db, make, ids, mate } = setup();
    const wrapped = make();
    await wrapped.view(ids[0], 'UTC');
    db.prepare('update games set voided = 1 where id = ?').run(mate);
    const statements = statementsOf(db);
    wrapped.gameVoided(mate);
    const after = await wrapped.view(ids[0], 'UTC');
    expect(statements.filter((sql) => sql.startsWith('select id from games') && !sql.includes('limit 1'))).toEqual([]);
    expect(after.community).toMatchObject({ games: 7, checkmates: 1, longest: { id: 'game7' } });
    // Caio's only game is gone, and with it Caio's part.
    expect((await wrapped.view(ids[2], 'UTC')).short).toEqual({ games: 0 });
    // The same as counting the games that are left, now and after a restart.
    const restarted = await make().view(ids[0], 'UTC');
    expect(restarted).toEqual(after);
    expect(await fresh(db, make, ids[0])).toEqual(after);
  });

  it('starts again when a game is voided while the games are being counted', async () => {
    const { db, make, ids, mate } = setup();
    const wrapped = make();
    const pending = wrapped.view(ids[0], 'UTC');
    db.prepare('update games set voided = 1 where id = ?').run(mate);
    wrapped.gameVoided(mate);
    expect((await pending).community.games).toBe(7);
  });

  it('keeps nothing of an account deleted since', async () => {
    const { db, make, ids, users } = setup();
    await make().view(null, null);
    const kept = () => (db.prepare('select count(*) as n from wrapped_players').get() as { n: number }).n;
    expect(kept()).toBe(3);
    // Caio lost the one game, and the data copy says what it added up to.
    expect(make().totalsFor(ids[2])).toMatchObject([{ year: WRAPPED.year, totals: { games: 1, length: 90 } }]);
    users.delete(ids[2]);
    expect(make().totalsFor(ids[2])).toEqual([]);
    expect(kept()).toBe(2);
    expect(JSON.stringify(db.prepare('select data from wrapped_years').get())).not.toContain(ids[2]);
  });
});
