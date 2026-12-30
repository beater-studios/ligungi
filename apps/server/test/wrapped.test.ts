// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, type Position } from '@ligungi/engine';
import { WRAPPED, type AccountLook, type Me, type NoticeView, type StyleTrait, type WrappedView } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { pickProfile, PROFILE_RULES, type ProfileInput } from '../src/wrapped.ts';
import { makeModerator, signup, useServer, type Client, type TestServer } from './helpers.ts';

const { start, client } = useServer();
const HOUR = 3_600_000;
const OPEN = WRAPPED.from + HOUR;

const setUp = async (names: readonly string[], at = OPEN) => {
  const clock = { now: Date.UTC(2026, 10, 1) };
  const server = await start({ now: () => clock.now });
  const players: Client[] = [];
  for (const name of names) {
    const player = client();
    await signup(player, name);
    players.push(player);
  }
  clock.now = at;
  return { server, clock, players };
};

/** The first legal moves from the start, for a game whose pieces really moved. */
const someMoves = (plies: number): string[] => {
  let position: Position = initialPosition('intro', 'white');
  const out: string[] = [];
  for (let i = 0; i < plies; i++) {
    const moves = legalMoves(position);
    const move = moves.find((m) => m.kind === 'move') ?? moves[0];
    if (!move) break;
    out.push(moveToString(move));
    position = applyMove(position, move);
  }
  return out;
};

let next = 0;
interface Stored {
  readonly winner?: 'white' | 'black' | null;
  readonly rated?: boolean;
  readonly blackRating?: number;
  readonly moves?: readonly string[];
  readonly clock?: number | null;
}
/** A finished game straight in the database. */
const store = (
  server: TestServer,
  white: string,
  black: string,
  at: number,
  { winner = 'white', rated = false, blackRating, moves = [], clock = 600 }: Stored = {},
) => {
  const id = `wrap${String(next++).padStart(4, '0')}`;
  const { db } = server.app;
  const user = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
  db.prepare(
    `insert into games (id, mode, rated, clock_initial, clock_increment, first_player, white_session, white_user, white_name, black_session, black_user,
       black_name, black_rating, moves, status, winner, reason, created_at, ended_at, updated_at, board_moves)
     values (?, 'intro', ?, ?, 0, 'white', 'w', ?, ?, 'b', ?, ?, ?, ?, 'ended', ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    rated ? 1 : 0,
    clock,
    user(white),
    white,
    user(black),
    black,
    blackRating ?? null,
    moves.join(' '),
    winner,
    winner ? 'resign' : 'agreement',
    at - HOUR,
    at,
    at,
    40,
  );
  return id;
};

const snapshots = (server: TestServer) =>
  server.app.db
    .prepare('select username, time_zone from wrapped_snapshots join users on users.id = user_id order by username')
    .all()
    .map((row) => ({ ...row }));

const wrappedOf = async (c: Client, tz = 'UTC') => c.request<WrappedView>('GET', `/api/wrapped?tz=${encodeURIComponent(tz)}`);

describe('GET /api/wrapped', () => {
  it('opens on its day, except for the moderators', async () => {
    const { server, clock, players } = await setUp(['ana', 'bia'], WRAPPED.from - HOUR);
    const [ana, bia] = players;
    const closed = await wrappedOf(ana!);
    expect(closed.status).toBe(404);
    expect((closed.data as unknown as { code: string }).code).toBe('wrappedClosed');
    makeModerator(server, 'bia');
    expect((await wrappedOf(bia!)).status).toBe(200);
    clock.now = OPEN;
    expect((await wrappedOf(ana!)).status).toBe(200);
  });

  it('gives a visitor the community, and a player with few games how many they have', async () => {
    const { server, players } = await setUp(['ana', 'bia']);
    const day = Date.UTC(2026, 11, 10, 12);
    for (let i = 0; i < 3; i++) store(server, 'ana', 'bia', day + i * HOUR);
    server.app.db.prepare(`update games set reason = 'mate' where created_at = ?`).run(day - HOUR);
    // Last year and a voided game do not count.
    store(server, 'ana', 'bia', Date.UTC(2025, 11, 31, 12));
    const voided = store(server, 'ana', 'bia', day + 5 * HOUR);
    server.app.db.prepare('update games set voided = 1 where id = ?').run(voided);
    const visitor = (await wrappedOf(client())).data;
    expect(visitor.player).toBeNull();
    expect(visitor.short).toBeNull();
    expect(visitor.community.games).toBe(3);
    expect(visitor.community.moves).toBe(120);
    expect(visitor.community.accounts).toBe(2);
    expect(visitor.community.checkmates).toBe(1);
    const view = (await wrappedOf(players[0]!)).data;
    expect(view.player).toBeNull();
    expect(view.short).toEqual({ games: 3 });
  });

  it('tells a player their year', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio']);
    const day = Date.UTC(2026, 11, 10, 12);
    store(server, 'ana', 'bia', day, { moves: someMoves(60) });
    store(server, 'ana', 'bia', day + HOUR, { rated: true, blackRating: 1600 });
    store(server, 'ana', 'caio', day + 2 * HOUR, { rated: true, blackRating: 1800 });
    store(server, 'ana', 'bia', day + 3 * HOUR, { winner: null });
    store(server, 'bia', 'ana', day + 24 * HOUR);
    store(server, 'ana', 'bia', day + 25 * HOUR);
    const { player } = (await wrappedOf(players[0]!)).data;
    expect(player).not.toBeNull();
    expect(player!.person.user.name).toBe('ana');
    expect(player!.games).toEqual({ total: 6, rated: 2, casual: 4, wins: 4, draws: 1, losses: 1 });
    expect(player!.days).toEqual([
      ['2026-12-10', 4],
      ['2026-12-11', 2],
    ]);
    expect(player!.bestStreak).toBe(3);
    expect(player!.endings).toEqual([
      { reason: 'resign', games: 5, won: 4, lost: 1 },
      { reason: 'agreement', games: 1, won: 0, lost: 0 },
    ]);
    expect(player!.bestWin).toMatchObject({ rating: 1800, color: 'white', reason: 'resign' });
    expect(player!.bestWin!.opponent.user.name).toBe('caio');
    expect(player!.rival).toMatchObject({ games: 5, wins: 3, draws: 1, losses: 1 });
    expect(player!.rival!.person.user.name).toBe('bia');
    expect(player!.opponents.count).toBe(2);
    expect(player!.pieces.length).toBeGreaterThan(0);
    expect(player!.pieces.some(({ role }) => role === 'marshal')).toBe(false);
    expect(player!.style.traits.night).toEqual({ mine: 0, average: null });
  });

  it('leaves out of the milestones of the year the streak of the puzzle of the day, which any year can give', async () => {
    const { server, players } = await setUp(['ana', 'bia']);
    const day = Date.UTC(2026, 11, 1, 12);
    for (let i = 0; i < 6; i++) store(server, 'ana', 'bia', day + i * HOUR);
    const { db } = server.app;
    const { id } = db.prepare(`select id from users where username = 'ana'`).get() as { id: string };
    const solved = db.prepare('insert into daily_puzzle_days (user_id, day, puzzle_id, solved_at) values (?, ?, ?, ?)');
    for (let i = 0; i < 7; i++) solved.run(id, `2026-12-0${i + 1}`, 'seeded', day + i * 24 * HOUR);
    await players[0]!.request('GET', '/api/me');
    expect((await players[0]!.request<AccountLook>('GET', '/api/account/look')).data.achievements.map((one) => one.id).sort()).toEqual(['dayByDay', 'pioneer']);
    const { player } = (await wrappedOf(players[0]!)).data;
    expect(player!.milestones).toEqual(['pioneer']);
    expect(player!.training.dailyDays).toEqual(Array.from({ length: 7 }, (_, i) => `2026-12-0${i + 1}`));
    expect(player!.achievements).toEqual([]);
  });

  it('counts the time at the board, how far the pieces moved, where the games came from, the opponents met most and the puzzles', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio']);
    const day = Date.UTC(2026, 11, 10, 12);
    store(server, 'ana', 'bia', day, { moves: someMoves(60) });
    store(server, 'ana', 'bia', day + HOUR);
    store(server, 'ana', 'bia', day + 2 * HOUR);
    store(server, 'ana', 'caio', day + 3 * HOUR, { clock: null });
    const arena = store(server, 'ana', 'caio', day + 4 * HOUR);
    const { db } = server.app;
    db.prepare('update games set arena_id = ? where id = ?').run('arena1', arena);
    db.prepare('update games set days_per_move = 3 where clock_initial is null').run();
    const user = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
    const attempt = db.prepare('insert into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at) values (?, ?, ?, 1500, 0, ?)');
    attempt.run(user('ana'), 'p1', 1, day);
    attempt.run(user('ana'), 'p2', 0, day);
    attempt.run(user('ana'), 'p3', 1, Date.UTC(2025, 5, 1));
    db.prepare('insert into puzzle_votes (user_id, puzzle_id, liked, voted_at) values (?, ?, 1, ?)').run(user('ana'), 'p1', day);
    const run = db.prepare('insert into puzzle_runs (user_id, kind, score, created_at) values (?, ?, ?, ?)');
    run.run(user('ana'), 'storm', 12, day);
    run.run(user('ana'), 'storm', 21, day + HOUR);
    run.run(user('ana'), 'storm', 30, WRAPPED.yearEnd);
    run.run(user('ana'), 'streak', 0, day);
    const { player } = (await wrappedOf(players[0]!)).data;
    // Each stored game lasted an hour; the correspondence one has no clock.
    expect(player!.time).toBe(4 * HOUR);
    expect(player!.squares).toBeGreaterThan(0);
    expect(player!.sources).toEqual({ arena: 1, scheduled: 0, correspondence: 1, other: 3 });
    expect(player!.opponents.top.map(({ person, games }) => [person.user.name, games])).toEqual([
      ['bia', 3],
      ['caio', 2],
    ]);
    expect(player!.training).toMatchObject({ tried: 2, puzzles: 1, votes: 1, dailyDays: [], records: { storm: 21, streak: null } });
  });

  it('reads days and hours in the player’s time zone', async () => {
    // Before it opens, for a moderator, it is made again at every request.
    const { server, clock, players } = await setUp(['ana', 'bia'], WRAPPED.from - HOUR);
    makeModerator(server, 'ana');
    // 23:30 in São Paulo is 2:30 UTC the next day.
    for (let i = 0; i < 5; i++) store(server, 'ana', 'bia', Date.UTC(2026, 11, 11, 2, 30) + i * 24 * HOUR);
    const utc = (await wrappedOf(players[0]!)).data.player!;
    expect(utc.days[0]![0]).toBe('2026-12-11');
    expect(utc.style.traits.night.mine).toBe(1);
    const there = (await wrappedOf(players[0]!, 'America/Sao_Paulo')).data.player!;
    expect(there.days[0]![0]).toBe('2026-12-10');
    expect(there.style.traits.night.mine).toBe(1);
    // An unknown zone is read as UTC.
    expect((await wrappedOf(players[0]!, 'Nowhere/Land')).data.player!.days[0]![0]).toBe('2026-12-11');
    expect(snapshots(server)).toEqual([]);
    // Once the year is over, the first time it is opened is kept, in that time zone.
    clock.now = OPEN;
    expect((await wrappedOf(players[0]!, 'America/Sao_Paulo')).data.player!.days[0]![0]).toBe('2026-12-10');
    expect((await wrappedOf(players[0]!, '')).data.player!.days[0]![0]).toBe('2026-12-10');
    expect((await wrappedOf(players[0]!, 'Nowhere/Land')).data.player!.days[0]![0]).toBe('2026-12-10');
    expect(snapshots(server)).toEqual([{ username: 'ana', time_zone: 'America/Sao_Paulo' }]);
  });

  it('does not keep a year read without a known time zone, and moves a kept one to where it is opened', async () => {
    const { server, players } = await setUp(['ana', 'bia']);
    // 23:30 in São Paulo, 2:30 in UTC and 11:30 in Tokyo.
    for (let i = 0; i < 10; i++) store(server, 'ana', 'bia', Date.UTC(2026, 11, 11, 2, 30) + i * 24 * HOUR);
    const ana = players[0]!;
    for (const tz of ['', 'Nowhere/Land']) expect((await wrappedOf(ana, tz)).data.player!.days[0]![0]).toBe('2026-12-11');
    expect(snapshots(server)).toEqual([]);

    const home = (await wrappedOf(ana, 'America/Sao_Paulo')).data.player!;
    expect(home.days[0]![0]).toBe('2026-12-10');
    expect(home.style.traits.night.mine).toBe(1);
    const away = (await wrappedOf(ana, 'Asia/Tokyo')).data.player!;
    expect(away.days[0]![0]).toBe('2026-12-11');
    expect(away.style.traits.night.mine).toBe(0);
    expect([away.profile.archetype, ...away.profile.also]).not.toContain('owl');
    expect(snapshots(server)).toEqual([{ username: 'ana', time_zone: 'Asia/Tokyo' }]);

    // Moved, it is the same as one made there.
    server.app.db.prepare('delete from wrapped_snapshots').run();
    expect((await wrappedOf(ana, 'Asia/Tokyo')).data.player).toEqual(away);
    expect((await wrappedOf(ana, 'America/Sao_Paulo')).data.player).toEqual(home);
  });

  it('shows the other players as they are now: renamed, or deleted', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio']);
    const day = Date.UTC(2026, 11, 10, 12);
    for (let i = 0; i < 3; i++) store(server, 'ana', 'bia', day + i * HOUR);
    store(server, 'ana', 'caio', day + 3 * HOUR, { rated: true, blackRating: 1700 });
    store(server, 'ana', 'caio', day + 4 * HOUR);
    const first = (await wrappedOf(players[0]!)).data.player!;
    expect(first.rival!.person.user.name).toBe('bia');
    expect(first.bestWin!.opponent.user.name).toBe('caio');
    const { db } = server.app;
    db.prepare(`update users set username = 'bianca' where username = 'bia'`).run();
    expect((await players[2]!.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    const after = (await wrappedOf(players[0]!)).data;
    expect(after.player!.rival!.person.user.name).toBe('bianca');
    expect(after.player!.bestWin!.opponent.user).toMatchObject({ name: 'Deleted account', deleted: true });
    expect(after.player!.opponents.some.map(({ user }) => user.deleted ?? user.name)).toEqual(['bianca', true]);
    expect(after.player!.games.total).toBe(5);
    // The games against a deleted account still count for the one who played them.
    db.prepare('delete from wrapped_snapshots').run();
    const again = (await wrappedOf(players[0]!)).data;
    expect(again.player!.games.total).toBe(5);
    expect(again.player!.bestWin!.opponent.user.deleted).toBe(true);
    expect(again.community.games).toBe(5);
  });

  it('makes the year in review of both players again when a game of theirs is voided', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio', 'mod']);
    makeModerator(server, 'mod');
    const day = Date.UTC(2026, 11, 10, 12);
    for (let i = 0; i < 5; i++) store(server, 'ana', 'bia', day + i * HOUR);
    for (let i = 0; i < 5; i++) store(server, 'caio', 'bia', day + i * HOUR);
    const cheat = store(server, 'ana', 'bia', day + 6 * HOUR, { rated: true, blackRating: 1500 });
    for (const player of players.slice(0, 3)) await wrappedOf(player);
    expect(snapshots(server).map(({ username }) => username)).toEqual(['ana', 'bia', 'caio']);
    expect((await players[3]!.request('POST', `/api/mod/games/${cheat}/void`, { reason: 'Motor' })).status).toBe(200);
    expect(snapshots(server).map(({ username }) => username)).toEqual(['caio']);
    expect((await wrappedOf(players[0]!)).data.player!.games.total).toBe(5);
    // The player's own goes with their account, and is in their data copy until then.
    const copy = (await players[0]!.request<{ wrapped: Array<{ year: number }> }>('GET', '/api/account/export')).data;
    expect(copy.wrapped.map(({ year }) => year)).toEqual([WRAPPED.year]);
    expect((await players[0]!.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(snapshots(server).map(({ username }) => username)).toEqual(['caio']);
  });

  it('keeps someone met only twice from being a rival', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio', 'davi']);
    const day = Date.UTC(2026, 11, 10, 12);
    store(server, 'ana', 'bia', day);
    store(server, 'ana', 'bia', day + HOUR);
    store(server, 'ana', 'caio', day + 2 * HOUR);
    store(server, 'ana', 'caio', day + 3 * HOUR);
    store(server, 'ana', 'davi', day + 4 * HOUR);
    const { player } = (await wrappedOf(players[0]!)).data;
    expect(player!.rival).toBeNull();
    expect(player!.opponents.count).toBe(3);
    expect(player!.opponents.some.map(({ user }) => user.name)).toEqual(['caio', 'bia', 'davi']);
  });
});

const flat = (overrides: Partial<Record<StyleTrait, number>> = {}): Record<StyleTrait, number> => ({
  towers: 5,
  captures: 15,
  drops: 25,
  betrayals: 0.2,
  length: 50,
  fast: 0.1,
  night: 0.1,
  ...overrides,
});
const { night: _night, ...averages } = flat();
const others = (count: number) => Array.from({ length: count }, () => averages);
const input = (mine: Record<StyleTrait, number>, counts: Partial<ProfileInput['counts']> = {}, crowd = 10): ProfileInput => ({
  mine,
  counts: { plays: 500, betrayals: 0, fast: 0, night: 0, ...counts },
  others: [...others(crowd), mine],
  averages,
});

describe('pickProfile', () => {
  it('makes the balanced one when nothing stands out', () => {
    expect(pickProfile(input(flat()))).toEqual({ archetype: 'balanced', also: [] });
    // A little above the average is not enough.
    expect(pickProfile(input(flat({ captures: 15 * (PROFILE_RULES.ratio - 0.05) }))).archetype).toBe('balanced');
  });

  it('takes the trait furthest above the others, with the next ones as "also"', () => {
    const mine = flat({ towers: 9, captures: 22, length: 80 });
    const { archetype, also } = pickProfile(input(mine));
    expect(['builder', 'hunter']).toContain(archetype);
    expect(also).toContain('marathoner');
  });

  it('weighs how one plays above how long and how fast the games were', () => {
    expect(pickProfile(input(flat({ captures: 22, fast: 0.9 }), { fast: 20 })).archetype).toBe('hunter');
    expect(pickProfile(input(flat({ fast: 0.9 }), { fast: 20 })).archetype).toBe('lightning');
  });

  it('makes the owl only when no way of playing stands out', () => {
    expect(pickProfile(input(flat({ night: 0.8 }), { night: 10 }))).toEqual({ archetype: 'owl', also: [] });
    expect(pickProfile(input(flat({ night: 0.8, drops: 40 }), { night: 10 }))).toEqual({ archetype: 'paratrooper', also: ['owl'] });
    // Two games at night are too few.
    expect(pickProfile(input(flat({ night: 1 }), { night: 2 })).archetype).toBe('balanced');
  });

  it('asks for a few betrayals, a few fast games and enough moves', () => {
    expect(pickProfile(input(flat({ betrayals: 2 }), { betrayals: 2 })).archetype).toBe('balanced');
    expect(pickProfile(input(flat({ betrayals: 2 }), { betrayals: 3 })).archetype).toBe('traitor');
    expect(pickProfile(input(flat({ fast: 0.9 }), { fast: 2 })).archetype).toBe('balanced');
    expect(pickProfile(input(flat({ captures: 30 }), { plays: 40 })).archetype).toBe('balanced');
  });

  it('wants the trait above most of the others once there are enough of them', () => {
    const crowd = [...others(3), flat({ captures: 40 }), flat({ captures: 40 }), flat({ captures: 40 }), flat({ captures: 40 })];
    const mine = flat({ captures: 22 });
    expect(pickProfile({ mine, counts: { plays: 500, betrayals: 0, fast: 0, night: 0 }, others: [...crowd, mine], averages }).archetype).toBe('balanced');
  });
});

describe('the invitation to the year in review', () => {
  const visit = async (c: Client) => (await c.request<Me>('GET', '/api/me')).data.wrapped;
  const told = (server: TestServer, name: string) =>
    server.app.db.prepare(`select subject from notices join users on users.id = user_id where username = ? and kind = 'wrapped'`).all(name) as unknown as Pick<
      NoticeView,
      'subject'
    >[];

  it('comes in January, and tells once those who have a year of their own', async () => {
    const { server, clock, players } = await setUp(['Ana', 'Bia', 'Caio'], WRAPPED.from - HOUR);
    const [ana, , caio] = players;
    for (let i = 0; i < 5; i++) store(server, 'Ana', 'Bia', Date.UTC(2026, 11, 1 + i));
    for (let i = 0; i < 4; i++) store(server, 'Caio', 'Bia', Date.UTC(2026, 11, 10 + i));
    store(server, 'Caio', 'Bia', WRAPPED.yearEnd + 1);
    expect(await visit(ana!)).toBeNull();
    expect(told(server, 'Ana')).toEqual([]);

    clock.now = OPEN;
    expect(await visit(ana!)).toEqual({ own: true, look: { emblem: null, title: null } });
    await visit(ana!);
    expect(told(server, 'Ana')).toEqual([{ subject: '2026' }]);
    expect(await visit(caio!)).toMatchObject({ own: false });
    expect(told(server, 'Caio')).toEqual([]);
    expect(await visit(client())).toBeNull();

    clock.now = WRAPPED.until;
    expect(await visit(ana!)).toBeNull();
  });
});
