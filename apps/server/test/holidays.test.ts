// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Game, initialPosition, legalMoves, moveToString, parseFen, type Color } from '@ligungi/engine';
import { puzzleInfo } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import {
  DAY_MS,
  HOLIDAYS,
  puzzleOpensAt,
  type AccountLook,
  type DailyPuzzle,
  type HolidayGift,
  type HolidaysView,
  type Me,
  type ModHolidays,
  type ModLogEntry,
  type NoticeView,
  type PuzzleAttemptResult,
} from '@ligungi/protocol';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { CHRISTMAS_PUZZLES } from '../src/holidays.ts';
import { makeModerator, signup, useServer, type Client, type TestServer } from './helpers.ts';

const { start, client } = useServer();
const HOUR = 3_600_000;

/** A server whose clock the test sets, with accounts from before the holidays. */
const setUp = async (names: readonly string[], at = HOLIDAYS.from + HOUR) => {
  const clock = { now: HOLIDAYS.from - 10 * DAY_MS };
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

interface Stored {
  readonly white: string;
  readonly black: string;
  readonly winner?: Color | null;
  readonly reason?: string;
  readonly rated?: boolean;
  readonly moves?: number;
  readonly at: number;
  readonly startedAt?: number;
  readonly mode?: string;
  readonly clock?: number | null;
  readonly record?: string;
}

let next = 0;
/** A finished game straight in the database. */
const store = (server: TestServer, game: Stored): string => {
  const id = `game${String(next++).padStart(4, '0')}`;
  const { db } = server.app;
  const user = (name: string) => (db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
  db.prepare(
    `insert into games (id, mode, rated, clock_initial, clock_increment, first_player, white_session, white_user, white_name, black_session, black_user,
       black_name, moves, status, winner, reason, created_at, ended_at, updated_at, board_moves)
     values (?, ?, ?, ?, 5, 'white', 'w', ?, ?, 'b', ?, ?, ?, 'ended', ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    game.mode ?? 'beginner',
    game.rated ? 1 : 0,
    game.clock === undefined ? 600 : game.clock,
    user(game.white),
    game.white,
    user(game.black),
    game.black,
    game.record ?? '',
    game.winner === undefined ? 'white' : game.winner,
    game.reason ?? 'mate',
    game.startedAt ?? game.at - HOUR,
    game.at,
    game.at,
    game.moves ?? 40,
  );
  return id;
};

const view = async (c: Client) => (await c.request<HolidaysView>('GET', '/api/holidays')).data;
const done = async (c: Client, id: HolidayGift) => (await view(c)).gifts.find((gift) => gift.id === id)!.done;
/** The solver's moves of a puzzle's line. */
const solution = (id: string) => PUZZLES.find((puzzle) => puzzle.id === id)!.line.filter((_, i) => i % 2 === 0);
const solve = (c: Client, id: string) => c.request<PuzzleAttemptResult>('POST', `/api/puzzles/${id}/attempt`, { win: true, moves: solution(id) });

describe('the games of the holidays', () => {
  it('count between accounts, long enough, within the dates and twice a day against the same player', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio'], HOLIDAYS.from + 3 * DAY_MS);
    const ana = players[0]!;
    const at = HOLIDAYS.from + HOUR;
    store(server, { white: 'ana', black: 'bia', at: HOLIDAYS.from - 1 });
    store(server, { white: 'ana', black: 'bia', at, moves: 19 });
    expect(await done(ana, 'festiveSpirit')).toBe(0);
    store(server, { white: 'ana', black: 'bia', at, moves: 20 });
    store(server, { white: 'bia', black: 'ana', at: at + 1, rated: true });
    // The third of the day against the same player, whatever the colors.
    store(server, { white: 'ana', black: 'bia', at: at + 2 });
    expect(await done(ana, 'festiveSpirit')).toBe(2);
    expect((await view(ana)).earned).toEqual([]);
    store(server, { white: 'caio', black: 'ana', at: at + 3, reason: 'resign' });
    expect((await view(ana)).earned).toEqual(['festiveSpirit']);
    await ana.connect();
    await ana.waitFor((m) => m.t === 'notices' && m.notices.some((n: NoticeView) => n.kind === 'achievement' && n.subject === 'festiveSpirit'));
    // Bia has the two that count for the pair, and no more.
    expect(await done(players[1]!, 'festiveSpirit')).toBe(2);
  });

  it('take the gift back when a voided game leaves it undone', async () => {
    const { server, clock, players } = await setUp(['ana', 'bia', 'mod'], HOLIDAYS.newYear + DAY_MS);
    makeModerator(server, 'mod');
    const id = store(server, { white: 'ana', black: 'bia', at: HOLIDAYS.newYear + HOUR, rated: true });
    expect((await view(players[0]!)).earned).toEqual(['firstSun', 'yearOfTheSheep']);
    expect((await view(players[1]!)).earned).toEqual(['yearOfTheSheep']);
    clock.now += 1;
    expect((await players[2]!.request('POST', `/api/mod/games/${id}/void`, { reason: 'Arranged' })).status).toBe(200);
    expect((await view(players[0]!)).earned).toEqual([]);
    expect((await view(players[1]!)).earned).toEqual([]);
  });

  it('build the snowman from the tower of three the winner ends with', async () => {
    // Both sides draft at random until White has a tower of three, then White wins by resignation.
    const game = new Game(initialPosition('advanced'));
    let seed = 3;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const tall = (color: Color) => game.position.board.some((tower) => tower.length === 3 && tower.at(-1)!.color === color);
    while (!tall('white') && game.position.phase === 'draft') {
      const stacking = legalMoves(game.position).filter((move) => move.kind === 'drop' && (game.moves.length < 2 || game.position.board[move.to]!.length > 0));
      const pool = stacking.length > 0 ? stacking : legalMoves(game.position).filter((move) => move.kind === 'drop');
      game.play(pool[Math.floor(random() * pool.length)]!);
    }
    expect([tall('white'), tall('black')]).toEqual([true, false]);
    const { server, players } = await setUp(['ana', 'bia'], HOLIDAYS.from + DAY_MS);
    const record = game.moves.map((move) => moveToString(move)).join(' ');
    const stored = { white: 'ana', black: 'bia', mode: 'advanced', record, reason: 'resign' };
    store(server, { ...stored, winner: 'black', at: HOLIDAYS.from + HOUR });
    expect([await done(players[0]!, 'snowman'), await done(players[1]!, 'snowman')]).toEqual([0, 0]);
    store(server, { ...stored, winner: 'white', at: HOLIDAYS.from + 2 * HOUR });
    expect([await done(players[0]!, 'snowman'), await done(players[1]!, 'snowman')]).toEqual([1, 0]);
  });

  it('are read again only once each, and what was done stays as it ended', async () => {
    const { server, clock, players } = await setUp(['ana', 'bia'], HOLIDAYS.from + 5 * HOUR);
    const asked = vi.spyOn(server.app.db, 'prepare');
    onTestFinished(() => asked.mockRestore());
    const matching = (pattern: RegExp) => asked.mock.calls.filter(([sql]) => pattern.test(sql));
    store(server, { white: 'ana', black: 'bia', mode: 'advanced', at: HOLIDAYS.from + HOUR });
    for (let i = 0; i < 3; i++) expect(await done(players[0]!, 'snowman')).toBe(0);
    expect(matching(/^select \* from games where id = \?$/)).toHaveLength(1);

    clock.now = HOLIDAYS.to + HOUR;
    await players[0]!.request('POST', '/api/login', { username: 'ana', password: 'segredo123' });
    expect(await done(players[0]!, 'festiveSpirit')).toBe(1);
    asked.mockClear();
    await view(players[0]!);
    expect(matching(/from arena_pairings|row_number/)).toEqual([]);
  });

  it('give the Arena of each holiday its own gift and its champion a title', async () => {
    const { server, players } = await setUp(['ana', 'bia'], HOLIDAYS.christmasArena + DAY_MS);
    const { db } = server.app;
    const id = (db.prepare(`select id from users where username = 'ana'`).get() as { id: string }).id;
    const arena = db.prepare(
      `insert into arenas (id, status, mode, clock_initial, clock_increment, duration, min_players, starts_at, finished_at, season, created_at)
       values (?, 'finished', 'advanced', 600, 5, 180, 4, ?, ?, 'S0', 1)`,
    );
    const pairing = db.prepare(
      `insert into arena_pairings (game_id, arena_id, white_user, white_rating, black_rating, status, counted, created_at) values (?, ?, ?, 1500, 1500, 'ended', ?, 1)`,
    );
    arena.run('arenaweek', HOLIDAYS.christmasArena - 7 * DAY_MS, 1);
    for (let i = 0; i < 3; i++) pairing.run(`week${i}`, 'arenaweek', id, 1);
    arena.run('arenaxmas', HOLIDAYS.christmasArena + 18 * HOUR, 2);
    pairing.run('xmas0', 'arenaxmas', id, 1);
    pairing.run('xmas1', 'arenaxmas', id, 1);
    pairing.run('xmas2', 'arenaxmas', id, 0);
    expect(await done(players[0]!, 'christmasArena')).toBe(2);
    pairing.run('xmas3', 'arenaxmas', id, 1);
    db.prepare(
      `insert into trophies (user_id, arena_id, kind, place, players, season, created_at) values (?, 'arenaxmas', 'arenaChampion', 1, 6, 'S0', 1)`,
    ).run(id);
    expect((await view(players[0]!)).earned).toEqual(['christmasArena', 'christmasChampion']);
    expect(await done(players[0]!, 'fireworks')).toBe(0);
  });
});

describe('the puzzles of the holidays', () => {
  it('are twelve that go from easy to hard, each known only from its day on', async () => {
    const infos = CHRISTMAS_PUZZLES.map((id) => puzzleInfo(PUZZLES.find((puzzle) => puzzle.id === id)!));
    expect(CHRISTMAS_PUZZLES).toHaveLength(HOLIDAYS.puzzles);
    expect(new Set(CHRISTMAS_PUZZLES).size).toBe(HOLIDAYS.puzzles);
    expect(infos.map(({ moves }) => moves)).toEqual([...infos.map(({ moves }) => moves)].sort());
    for (const id of CHRISTMAS_PUZZLES) expect(parseFen(PUZZLES.find((puzzle) => puzzle.id === id)!.fen).phase).toBe('play');

    const { clock } = await setUp([], puzzleOpensAt(2) - 1);
    const open = async () => (await view(client())).puzzles.filter(({ id }) => id !== null).map(({ id }) => id);
    expect(await open()).toEqual(CHRISTMAS_PUZZLES.slice(0, 2));
    clock.now++;
    expect(await open()).toEqual(CHRISTMAS_PUZZLES.slice(0, 3));
  });

  it('count once solved, also for whoever had failed them before, and give the candy frame at the twelfth', async () => {
    const { clock, players } = await setUp(['ana'], HOLIDAYS.from + HOUR);
    const ana = players[0]!;
    const [first, second] = CHRISTMAS_PUZZLES;
    await ana.request('POST', `/api/puzzles/${first}/attempt`, { win: false });
    const solved = async () => (await view(ana)).puzzles.filter((puzzle) => puzzle.solved).length;
    await solve(ana, first);
    clock.now = puzzleOpensAt(1) - 1;
    expect(await solved()).toBe(0);
    await solve(ana, first);
    await solve(ana, second);
    expect(await solved()).toBe(1);
    // Moves that do not solve it say nothing about it.
    clock.now = puzzleOpensAt(11) + HOUR;
    await ana.request('POST', `/api/puzzles/${second}/attempt`, { win: true, moves: ['a1a2'] });
    expect(await solved()).toBe(1);
    for (const id of CHRISTMAS_PUZZLES.slice(1)) await solve(ana, id);
    expect(await solved()).toBe(12);
    expect((await view(ana)).earned).toContain('twelvePuzzles');
  });

  it('keep a day of the puzzle of the day when new puzzles change which one it was', async () => {
    const { server, players } = await setUp(['ana'], HOLIDAYS.from + HOUR);
    const ana = players[0]!;
    const { id } = (await ana.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data;
    await solve(ana, id);
    const { db } = server.app;
    const other = PUZZLES.find((puzzle) => puzzle.id !== id)!.id;
    // Either record of the day is enough, whatever puzzle that day would have now.
    db.prepare('update holiday_puzzles set puzzle_id = ?').run(other);
    db.prepare('update daily_puzzle_days set puzzle_id = ?').run(other);
    expect(await done(ana, 'openedGift')).toBe(1);
    db.exec('delete from holiday_puzzles');
    expect(await done(ana, 'openedGift')).toBe(1);
    // A puzzle solved that day is not enough.
    db.exec('delete from daily_puzzle_days');
    expect(await done(ana, 'openedGift')).toBe(0);
  });

  it('count the puzzle of the day on three different days', async () => {
    const { clock, players } = await setUp(['ana'], HOLIDAYS.from + HOUR);
    const ana = players[0]!;
    for (const days of [1, 2, 3]) {
      const { id } = (await ana.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data;
      await solve(ana, id);
      await solve(ana, id);
      expect(await done(ana, 'openedGift')).toBe(days);
      clock.now += DAY_MS;
    }
    expect((await view(ana)).earned).toEqual(['openedGift']);
    const copy = (await ana.request<{ puzzles: { holidays: unknown[] } }>('GET', '/api/account/export')).data;
    expect(copy.puzzles.holidays).toHaveLength(3);
    expect(copy.puzzles.holidays[0]).toEqual({ puzzle: expect.any(String), kind: 'daily', date: expect.any(String) });
  });
});

describe('the parts of the holidays', () => {
  const look = async (c: Client) => (await c.request<AccountLook>('GET', '/api/account/look')).data;
  const save = (c: Client, emblem: object | null) => c.request<AccountLook>('POST', '/api/account/look', { emblem, title: null });
  const mine = { symbol: 'fox', color: 'teal', pattern: 'rings', frame: 'plain' };

  it('are open to everyone during them, and then give back what each player wore', async () => {
    const { clock, players } = await setUp(['ana'], HOLIDAYS.from - 1);
    const ana = players[0]!;
    const festive = { ...mine, symbol: 'deer', frame: 'frosted' };
    expect((await save(ana, festive)).data).toMatchObject({ code: 'lookLocked' });
    await save(ana, mine);
    clock.now = HOLIDAYS.from;
    expect((await save(ana, festive)).data).toMatchObject({ emblem: festive, holidays: true });
    // Trying another one does not make the first the one to go back to; parts changed meanwhile stay.
    await save(ana, { ...festive, symbol: 'kite', pattern: 'stars' });
    expect((await save(ana, { ...mine, frame: 'lights' })).data).toMatchObject({ code: 'lookLocked' });
    clock.now = HOLIDAYS.to;
    expect(await look(ana)).toMatchObject({ emblem: { ...mine, pattern: 'stars' }, holidays: false });
  });

  it('give a part open to everyone when the one from before is no longer theirs', async () => {
    const { server, clock, players } = await setUp(['ana'], HOLIDAYS.from);
    const ana = players[0]!;
    const { db } = server.app;
    const id = (db.prepare('select id from users').get() as { id: string }).id;
    db.prepare(`insert into achievements (user_id, achievement, earned_at) values (?, 'shadow', 1)`).run(id);
    await save(ana, { ...mine, color: 'night' });
    await save(ana, { ...mine, color: 'berry' });
    db.prepare('delete from achievements').run();
    clock.now = HOLIDAYS.to;
    const { emblem } = await look(ana);
    expect(emblem).toMatchObject({ symbol: 'fox', pattern: 'rings' });
    expect(['night', 'berry']).not.toContain(emblem!.color);
  });
});

describe('the switch of the holidays', () => {
  it('is on until a moderator turns it off, for everyone at once, and gifts go on being earned', async () => {
    const { server, clock, players } = await setUp(['ana', 'bia', 'mod'], HOLIDAYS.from + HOUR);
    makeModerator(server, 'mod');
    const [ana, , mod] = players;
    const allowed = async () => (await client().request<Me>('GET', '/api/me')).data.holidays;
    const turn = (who: Client, on: unknown) => who.request<ModHolidays>('POST', '/api/mod/holidays', { on });
    expect(await allowed()).toBe(true);
    expect((await turn(ana!, false)).status).toBe(403);
    expect((await turn(mod!, 'off')).data).toMatchObject({ code: 'invalidHolidays' });

    await ana!.connect();
    await ana!.waitFor((message) => message.t === 'holidays' && message.on);
    expect((await turn(mod!, false)).data).toEqual({ on: false, firstMate: null });
    await ana!.waitFor((message) => message.t === 'holidays' && !message.on);
    expect(await allowed()).toBe(false);
    store(server, { white: 'ana', black: 'bia', at: clock.now });
    expect(await done(ana!, 'festiveSpirit')).toBe(1);

    await turn(mod!, true);
    await turn(mod!, true);
    expect(await allowed()).toBe(true);
    const log = (await mod!.request<ModLogEntry[]>('GET', '/api/mod/log')).data;
    expect(log.map((entry) => entry.action).filter((action) => action.startsWith('holidays'))).toEqual(['holidaysOn', 'holidaysOff']);
  });
});

describe('the first mate of 2027', () => {
  it('is the earliest that qualifies, and a moderator gives it', async () => {
    const names = ['ana', 'bia', 'caio', 'mod'];
    const { server, clock, players } = await setUp(names, HOLIDAYS.newYear + 10 * HOUR);
    makeModerator(server, 'mod');
    const mod = players[3]!;
    const review = async () => (await mod.request<ModHolidays>('GET', '/api/mod/holidays')).data.firstMate;
    for (let i = 0; i < 5; i++) store(server, { white: 'ana', black: 'bia', rated: true, at: HOLIDAYS.newYear - DAY_MS + i, moves: 5 });
    const year = { white: 'ana', black: 'bia', rated: true, startedAt: HOLIDAYS.newYear } as const;
    store(server, { ...year, at: HOLIDAYS.newYear + HOUR, startedAt: HOLIDAYS.newYear - 1 });
    store(server, { ...year, at: HOLIDAYS.newYear + HOUR, rated: false });
    store(server, { ...year, at: HOLIDAYS.newYear + HOUR, clock: null });
    store(server, { ...year, at: HOLIDAYS.newYear + HOUR, moves: 29 });
    store(server, { ...year, at: HOLIDAYS.newYear + HOUR, reason: 'resign' });
    // Caio has not finished five rated games.
    store(server, { ...year, black: 'caio', at: HOLIDAYS.newYear + HOUR });
    expect(await review()).toBeNull();
    const second = store(server, { ...year, at: HOLIDAYS.newYear + 3 * HOUR, winner: 'black' });
    const first = store(server, { ...year, at: HOLIDAYS.newYear + 2 * HOUR, moves: 30 });
    expect(await review()).toMatchObject({ game: first, winner: { name: 'ana' }, loser: { name: 'bia' }, moves: 30, confirmed: false });
    expect((await view(client())).firstMate).toEqual({ player: null, pending: true });

    expect((await players[0]!.request('POST', '/api/mod/holidays/first-mate', { game: first })).status).toBe(403);
    expect((await mod.request('POST', '/api/mod/holidays/first-mate', { game: second })).status).toBe(404);
    expect((await mod.request('POST', '/api/mod/holidays/first-mate', { game: first })).data).toMatchObject({ confirmed: true });
    expect((await view(client())).firstMate).toMatchObject({ player: { name: 'ana' }, pending: false });
    expect((await view(players[0]!)).earned).toContain('firstMate');

    // Found out later: the next one comes up, waiting for its own look.
    clock.now++;
    await mod.request('POST', `/api/mod/games/${first}/void`, { reason: 'Arranged' });
    expect((await view(players[0]!)).earned).not.toContain('firstMate');
    expect(await review()).toMatchObject({ game: second, winner: { name: 'bia' }, confirmed: false });
  });

  it('stays with who has it when the other player deletes their account', async () => {
    const { server, players } = await setUp(['ana', 'bia', 'caio', 'mod'], HOLIDAYS.newYear + 10 * HOUR);
    makeModerator(server, 'mod');
    const mod = players[3]!;
    const confirm = async (game: string) => (await mod.request('POST', '/api/mod/holidays/first-mate', { game })).status;
    for (let i = 0; i < 5; i++) {
      store(server, { white: 'ana', black: 'bia', rated: true, at: HOLIDAYS.newYear - DAY_MS + i });
      store(server, { white: 'ana', black: 'caio', rated: true, at: HOLIDAYS.newYear - DAY_MS + i });
    }
    const year = { white: 'ana', rated: true, startedAt: HOLIDAYS.newYear } as const;
    const first = store(server, { ...year, black: 'bia', at: HOLIDAYS.newYear + HOUR });
    const second = store(server, { ...year, black: 'caio', at: HOLIDAYS.newYear + 2 * HOUR, winner: 'black' });
    expect(await confirm(first)).toBe(200);
    expect((await players[1]!.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);

    expect((await view(client())).firstMate).toMatchObject({ player: { name: 'ana' }, pending: false });
    const review = (await mod.request<ModHolidays>('GET', '/api/mod/holidays')).data.firstMate;
    expect(review).toMatchObject({ game: first, winner: { name: 'ana' }, loser: { deleted: true }, confirmed: true });
    expect(await confirm(second)).toBe(404);
    expect((await view(players[2]!)).earned).not.toContain('firstMate');
  });
});
