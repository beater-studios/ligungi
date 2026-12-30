// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PUZZLES } from '@ligungi/content/puzzles';
import { DAY_MS, type AccountLook, type AchievementId, type AchievementView, type DailyPuzzle } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { Milestones } from '../src/milestones.ts';
import { PuzzleStore } from '../src/puzzles.ts';
import { Users } from '../src/users.ts';
import { signup, solutionOf, solvePuzzle, useServer, type Client, type TestServer } from './helpers.ts';

const { start, client } = useServer();
const HOUR = 3_600_000;

/** Accounts made at `created`, then the clock at `at`. */
const setUp = async (names: readonly string[], created: number, at = created + HOUR) => {
  const clock = { now: created };
  const server = await start({ now: () => clock.now });
  const players: Array<Client & { readonly name: string }> = [];
  for (const name of names) {
    const player = Object.assign(client(), { name });
    await signup(player, name);
    players.push(player);
  }
  clock.now = at;
  return { server, clock, players };
};

let next = 0;
/** A finished game straight in the database. */
const store = (server: TestServer, white: string, black: string, at: number, moves = 40): string => {
  const id = `mile${String(next++).padStart(4, '0')}`;
  const { db } = server.app;
  const user = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
  db.prepare(
    `insert into games (id, mode, rated, clock_initial, clock_increment, first_player, white_session, white_user, white_name, black_session, black_user,
       black_name, moves, status, winner, reason, created_at, ended_at, updated_at, board_moves)
     values (?, 'beginner', 0, 600, 5, 'white', 'w', ?, ?, 'b', ?, ?, '', 'ended', 'white', 'mate', ?, ?, ?, ?)`,
  ).run(id, user(white), white, user(black), black, at - HOUR, at, at, moves);
  return id;
};

/** The milestones of the player, as the site gives them when they open it. Signed in again: years go by in these tests. */
const milestones = async (c: Client & { readonly name: string }): Promise<AchievementView[]> => {
  await c.request('POST', '/api/login', { username: c.name, password: 'segredo123' });
  await c.request('GET', '/api/me');
  const { achievements } = (await c.request<AccountLook>('GET', '/api/account/look')).data;
  return achievements.filter(({ id }) => (['pioneer', 'seasonZero', 'veteran', 'ligungiBirthday', 'dayByDay'] as AchievementId[]).includes(id));
};
const levelsOf = async (c: Client & { readonly name: string }, id: AchievementId) =>
  (await milestones(c)).find((view) => view.id === id)?.levels?.map(({ level, at }) => [level, at]);

describe('Pioneer', () => {
  it('goes to accounts from 2026 with a finished game against another account, and leaves with a voided one', async () => {
    const created = Date.UTC(2026, 11, 20, 8);
    const { server, clock, players } = await setUp(['ana', 'bia'], created);
    const [ana] = players;
    expect(await milestones(ana!)).toEqual([]);
    const game = store(server, 'ana', 'bia', created + 2 * HOUR);
    clock.now = created + 3 * HOUR;
    // Opening the site counts once a day; a game counts as it ends, which this one, put straight in the database, did not.
    expect(await milestones(ana!)).toEqual([]);
    clock.now = Date.UTC(2027, 5, 1);
    expect(await milestones(ana!)).toEqual([{ id: 'pioneer', at: created + 2 * HOUR, game: null }]);
    server.app.db.prepare('update games set voided = 1 where id = ?').run(game);
    clock.now += DAY_MS;
    expect(await milestones(ana!)).toEqual([]);
  });

  it('lets its holder wear its title and its symbol', async () => {
    const created = Date.UTC(2026, 11, 20, 8);
    const { server, clock, players } = await setUp(['ana', 'bia'], created);
    const [ana] = players;
    store(server, 'ana', 'bia', created + 2 * HOUR);
    clock.now = Date.UTC(2027, 5, 1);
    expect((await milestones(ana!)).map(({ id }) => id)).toEqual(['pioneer']);
    const emblem = { symbol: 'sprout', color: 'sand', pattern: 'plain', frame: 'plain' };
    const saved = await ana!.request<AccountLook>('POST', '/api/account/look', { emblem, title: 'pioneer' });
    expect(saved.status).toBe(200);
    expect(saved.data).toMatchObject({ emblem, title: 'pioneer' });
    // Nobody wears a milestone they do not have.
    expect((await players[1]!.request('POST', '/api/account/look', { emblem: null, title: 'pioneer' })).data).toMatchObject({ code: 'lookLocked' });
  });

  it('does not go to an account from 2027', async () => {
    const { server, clock, players } = await setUp(['ana', 'bia'], Date.UTC(2027, 0, 1));
    store(server, 'ana', 'bia', Date.UTC(2027, 0, 2));
    clock.now = Date.UTC(2027, 0, 3);
    expect(await milestones(players[0]!)).toEqual([]);
  });
});

describe('Season 0', () => {
  it('goes to whoever played a counted game in an Arena of Season 0', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio'], Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 13));
    const { db } = server.app;
    const user = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
    db.prepare(
      `insert into arenas (id, status, mode, clock_initial, clock_increment, duration, min_players, starts_at, finished_at, season, created_at)
       values ('arena0', 'finished', 'advanced', 600, 5, 180, 4, ?, ?, 'S0', ?)`,
    ).run(Date.UTC(2026, 11, 12, 18), Date.UTC(2026, 11, 12, 21), Date.UTC(2026, 11, 5));
    const pairing = db.prepare(
      `insert into arena_pairings (game_id, arena_id, white_user, black_user, white_rating, black_rating, status, winner, counted, created_at, ended_at)
       values (?, 'arena0', ?, ?, 1500, 1500, 'ended', 'white', ?, ?, ?)`,
    );
    const at = Date.UTC(2026, 11, 12, 19);
    pairing.run(store(server, 'ana', 'bia', at), user('ana'), user('bia'), 1, at, at);
    pairing.run(store(server, 'caio', 'bia', at), user('caio'), user('bia'), 0, at, at);
    expect((await milestones(players[0]!)).map(({ id }) => id)).toContain('seasonZero');
    expect((await milestones(players[2]!)).map(({ id }) => id)).not.toContain('seasonZero');
  });
});

describe('Veteran', () => {
  it('goes up a level on each anniversary of a year in which the player finished a game', async () => {
    const created = Date.UTC(2027, 2, 10);
    const { server, clock, players } = await setUp(['ana', 'bia'], created);
    const [ana] = players;
    store(server, 'ana', 'bia', created + 30 * DAY_MS);
    // No game in the second year: it does not count.
    store(server, 'ana', 'bia', Date.UTC(2029, 5, 1));
    clock.now = Date.UTC(2028, 2, 10) - 1;
    expect(await levelsOf(ana!, 'veteran')).toBeUndefined();
    clock.now = Date.UTC(2030, 2, 11);
    expect(await levelsOf(ana!, 'veteran')).toEqual([
      [1, Date.UTC(2028, 2, 10)],
      [2, Date.UTC(2030, 2, 10)],
    ]);
    const notices = server.app.db.prepare(`select subject from notices where kind = 'achievement' order by id`).all() as Array<{ subject: string }>;
    expect(notices.map(({ subject }) => subject)).toEqual(['veteran', 'veteran/2']);
  });
});

describe("ligungi's Birthday", () => {
  it('counts the birthday weeks played in, with an account a month old and a game long enough', async () => {
    // Created less than a month before the first birthday: that one does not count.
    const { server, clock, players } = await setUp(['ana', 'bia'], Date.UTC(2027, 9, 20));
    const [ana] = players;
    store(server, 'ana', 'bia', Date.UTC(2027, 10, 13));
    store(server, 'ana', 'bia', Date.UTC(2028, 10, 15), 19);
    clock.now = Date.UTC(2028, 10, 16);
    expect(await levelsOf(ana!, 'ligungiBirthday')).toBeUndefined();
    store(server, 'ana', 'bia', Date.UTC(2028, 10, 18, 23));
    // Outside the week.
    store(server, 'ana', 'bia', Date.UTC(2029, 10, 19, 1));
    store(server, 'ana', 'bia', Date.UTC(2030, 10, 12, 2));
    clock.now = Date.UTC(2030, 11, 1);
    expect(await levelsOf(ana!, 'ligungiBirthday')).toEqual([
      [1, Date.UTC(2028, 10, 18, 23)],
      [2, Date.UTC(2030, 10, 12, 2)],
    ]);
  });
});

describe('Day by Day', () => {
  const start = Date.UTC(2027, 2, 1, 12);
  const notices = (server: TestServer) =>
    (server.app.db.prepare(`select subject from notices where kind = 'achievement' order by id`).all() as Array<{ subject: string }>).map(
      ({ subject }) => subject,
    );
  /** Days solved straight in the database, from `from` on. */
  const solveDays = (server: TestServer, from: number, count: number) => {
    const { db } = server.app;
    const { id } = db.prepare('select id from users').get() as { id: string };
    const insert = db.prepare('insert into daily_puzzle_days (user_id, day, puzzle_id, solved_at) values (?, ?, ?, ?)');
    for (let at = from; at < from + count * DAY_MS; at += DAY_MS) insert.run(id, new Date(at).toISOString().slice(0, 10), PUZZLES[0]!.id, at);
  };
  const today = async (player: Client) => {
    const { id } = (await player.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data;
    return PUZZLES.find((puzzle) => puzzle.id === id)!;
  };
  const crane = { emblem: { symbol: 'paperCrane', color: 'indigo', pattern: 'plain', frame: 'plain' }, title: 'dayByDay' };

  it('comes as the seventh day in a row is solved, at the first try or after others, and is told once', async () => {
    const { server, clock, players } = await setUp(['ana'], start, start + 6 * DAY_MS);
    const ana = players[0]!;
    solveDays(server, start, 6);
    expect((await ana.request('POST', '/api/account/look', crane)).data).toMatchObject({ code: 'lookLocked' });
    const puzzle = await today(ana);
    // A wrong first try does not count, the solution after it does.
    await ana.request('POST', `/api/puzzles/${puzzle.id}/attempt`, { win: false });
    expect(notices(server)).toEqual([]);
    expect((await ana.request('POST', '/api/puzzles/daily/solved', { id: puzzle.id, moves: solutionOf(puzzle) })).status).toBe(200);
    expect(notices(server)).toEqual(['dayByDay']);
    expect((await ana.request<AccountLook>('POST', '/api/account/look', crane)).data).toMatchObject(crane);
    clock.now += DAY_MS;
    await solvePuzzle(ana, clock, await today(ana));
    expect(notices(server)).toEqual(['dayByDay']);
  });

  it('goes up at 30 and 100 days, on the day of each, and stays when the streak ends', async () => {
    const { server, clock, players } = await setUp(['ana'], start, start + 29 * DAY_MS);
    const ana = players[0]!;
    solveDays(server, start, 29);
    await solvePuzzle(ana, clock, await today(ana));
    const thirtieth = clock.now;
    expect(notices(server)).toEqual(['dayByDay', 'dayByDay/2']);
    solveDays(server, start + 30 * DAY_MS, 70);
    clock.now = start + 200 * DAY_MS;
    expect(await levelsOf(ana, 'dayByDay')).toEqual([
      [1, start + 6 * DAY_MS],
      [2, thirtieth],
      [3, start + 99 * DAY_MS],
    ]);
    expect(notices(server)).toEqual(['dayByDay', 'dayByDay/2', 'dayByDay/3']);
  });
});

describe('the start of the server', () => {
  it('looks at everyone once, and then only at whoever had an anniversary since', async () => {
    const created = Date.UTC(2027, 2, 10);
    const { server, clock } = await setUp(['ana', 'bia'], created);
    const { db } = server.app;
    const users = new Users(db, () => clock.now);
    db.prepare("update users set created_at = ? where username = 'bia'").run(created + 90 * DAY_MS);
    store(server, 'ana', 'bia', created + 100 * DAY_MS);
    const looked: string[] = [];
    const start = () => {
      looked.length = 0;
      const milestones = new Milestones(db, users, new PuzzleStore(db, () => clock.now), { now: () => clock.now, earned: () => undefined });
      const update = milestones.update.bind(milestones);
      milestones.update = (userId, quiet) => {
        looked.push(users.findById(userId)!.name);
        update(userId, quiet);
      };
      milestones.catchUp();
      return [...looked].sort();
    };
    db.exec("delete from site_settings where key = 'milestones'");
    expect(start()).toEqual(['ana', 'bia']);
    expect(start()).toEqual([]);
    clock.now = Date.UTC(2028, 2, 10) + 1;
    expect(start()).toEqual(['ana']);
    expect(users.looks.achievements(users.findByName('ana')!.id).map(({ id }) => id)).toContain('veteran');
    clock.now += 90 * DAY_MS;
    expect(start()).toEqual(['bia']);
    expect(start()).toEqual([]);
  });
});
