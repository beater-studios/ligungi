// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, type AccountLook, type AchievementId, type AchievementView } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { signup, useServer, type Client, type TestServer } from './helpers.ts';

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
  return achievements.filter(({ id }) => (['pioneer', 'seasonZero', 'veteran', 'ligungiBirthday'] as AchievementId[]).includes(id));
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
