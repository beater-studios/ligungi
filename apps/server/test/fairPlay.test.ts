// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes } from 'node:crypto';
import { get } from 'node:http';
import { describe, expect, it } from 'vitest';
import { describeDevice, type EngineRest, type GameView, type ModFairPlay } from '@ligungi/protocol';
import { openDatabase, type Db } from '../src/db.ts';
import { GameSignals } from '../src/game-signals.ts';
import { DISCORD_PROXY } from '../src/http.ts';
import { KOMUGI_TRY_EVERY_MS, KomugiTries } from '../src/komugi-tries.ts';
import { networkHash } from '../src/networks.ts';
import { rankCorrelation, RHYTHM, rhythmOf, type TimedMove } from '../src/rhythm.ts';
import { Users } from '../src/users.ts';
import { casual, Client, makeModerator, play, signup, startGame, useServer } from './helpers.ts';

const { start, client } = useServer();
const KEY = randomBytes(32);
const DAY = 86_400_000;
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/** Every value stored in every table, as text, to look for an address anywhere in the database. */
const everything = (db: Db): string => {
  const tables = db.prepare("select name from sqlite_master where type = 'table'").all() as Array<{ name: string }>;
  return tables.map(({ name }) => JSON.stringify(db.prepare(`select * from "${name}"`).all())).join('\n');
};

/** A deterministic spread, so the synthetic games do not depend on chance. */
const spread = (i: number, size: number): number => (((i * 7919) % 101) / 100 - 0.5) * size;

/** A seeded pseudo-random series (mulberry32): noise unrelated to the positions, the same at every run. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 30 positions offering 5 to 84 moves, each with a random draw for the think time. */
const positions = () => {
  const next = seeded(1);
  return Array.from({ length: 30 }, () => ({ complexity: 5 + Math.floor(next() * 80), draw: next() }));
};

describe('the rhythm of the moves', () => {
  const complexity = (i: number) => 10 + ((i * 37) % 60);

  it('calls regular about the same think time on every move, whatever the position offered', () => {
    const moves: TimedMove[] = positions().map(({ complexity, draw }) => ({ thinkMs: 6_000 + (draw - 0.5) * 1_200, complexity, timeTrouble: false }));
    const rhythm = rhythmOf(moves);
    expect(rhythm).toMatchObject({ moves: 30, measured: 30, regular: true });
    expect(rhythm.medianMs).toBeGreaterThan(5_500);
    expect(rhythm.medianMs).toBeLessThan(6_500);
    expect(rhythm.variation).toBeLessThanOrEqual(RHYTHM.maxVariation);
    expect(rhythm.band).toBeGreaterThan(0.9);
    expect(Math.abs(rhythm.correlation!)).toBeLessThan(RHYTHM.maxCorrelation);
  });

  it('does not call regular a human rhythm, which spreads and follows the position', () => {
    // Think times spread like a log-normal, longer where the position offers more.
    const moves: TimedMove[] = positions().map(({ complexity, draw }) => ({
      thinkMs: Math.round(800 * Math.exp(complexity / 30 + (draw - 0.5) * 2)),
      complexity,
      timeTrouble: false,
    }));
    const rhythm = rhythmOf(moves);
    expect(rhythm.regular).toBe(false);
    expect(rhythm.variation).toBeGreaterThan(RHYTHM.maxVariation);
    expect(rhythm.correlation).toBeGreaterThan(0.5);
  });

  it('does not call regular an even rhythm that still follows the position', () => {
    const moves: TimedMove[] = Array.from({ length: 20 }, (_, i) => ({ thinkMs: 6_000 + complexity(i) * 20, complexity: complexity(i), timeTrouble: false }));
    const rhythm = rhythmOf(moves);
    expect(rhythm.variation).toBeLessThan(RHYTHM.maxVariation);
    expect(rhythm.correlation).toBe(1);
    expect(rhythm.regular).toBe(false);
  });

  it('leaves out time trouble and instant moves, and says nothing with too few moves', () => {
    const steady = (i: number): TimedMove => ({ thinkMs: 6_000 + spread(i, 600), complexity: complexity(i), timeTrouble: false });
    const noise: TimedMove[] = [
      ...Array.from({ length: 10 }, (_, i) => ({ thinkMs: 900 + i * 100, complexity: complexity(i), timeTrouble: true })),
      ...Array.from({ length: 10 }, (_, i) => ({ thinkMs: 100 + i * 30, complexity: complexity(i), timeTrouble: false })),
    ];
    const enough = rhythmOf([...Array.from({ length: RHYTHM.minMoves }, (_, i) => steady(i)), ...noise]);
    expect(enough).toMatchObject({ moves: RHYTHM.minMoves + 20, measured: RHYTHM.minMoves, regular: true });
    const few = rhythmOf([...Array.from({ length: RHYTHM.minMoves - 1 }, (_, i) => steady(i)), ...noise]);
    expect(few).toMatchObject({ measured: RHYTHM.minMoves - 1, regular: null });
    expect(rhythmOf(noise)).toEqual({ moves: 20, measured: 0, medianMs: 0, variation: 0, band: 0, correlation: null, regular: null });
    // Positions that never differ say nothing about the think time: the variation alone decides.
    const flat = rhythmOf(Array.from({ length: 20 }, (_, i) => ({ ...steady(i), complexity: 30 })));
    expect(flat).toMatchObject({ correlation: null, regular: true });
  });

  it("ranks with ties sharing their rank, as Spearman's correlation does", () => {
    expect(rankCorrelation([1, 2, 3, 4], [10, 20, 30, 40])).toBe(1);
    expect(rankCorrelation([1, 2, 3, 4], [40, 30, 20, 10])).toBe(-1);
    expect(rankCorrelation([1, 2, 2, 3], [1, 2, 2, 3])).toBeCloseTo(1);
    expect(rankCorrelation([5, 5, 5], [1, 2, 3])).toBeNull();
    expect(rankCorrelation([1], [1])).toBeNull();
  });
});

type SignalRow = {
  color: string;
  move_times: string;
  moves: number | null;
  measured: number | null;
  regular: number | null;
  leaves: number;
  away_ms: number;
  untrusted: number;
  screen_reader: number;
  typed: number;
  ended_at: number | null;
};

describe('the signals of a rated live game, for the moderators', () => {
  const rowsOf = (db: Db, game: string): Record<string, SignalRow> =>
    Object.fromEntries((db.prepare('select * from game_signals where game_id = ?').all(game) as SignalRow[]).map((row) => [row.color, row]));
  /** Waits until the server has handled everything `c` sent before. */
  const settle = async (c: Client) => {
    c.send({ t: 'ping' });
    await c.waitFor((m) => m.t === 'pong');
  };

  it("keeps each player's think times and what their page reported on their own turn, and measures the rhythm at the end", async () => {
    let now = Date.UTC(2026, 11, 20, 12);
    const server = await start({ now: () => now });
    const db = server.app.db;
    const [mod, a, b, watcher] = [client(), client(), client(), client()];
    await signup(mod, 'Netero');
    makeModerator(server, 'netero');
    await signup(a, 'Gon');
    await signup(b, 'Killua');
    let { id, view } = await startGame(a, b, { ...casual, rated: true });
    await watcher.connect();
    watcher.send({ t: 'sub', topic: `game:${id}` });
    await watcher.waitGame(id);

    // White's turn: White's page reports; a second report within a second, Black's and a spectator's are ignored.
    now += 5_000;
    a.send({ t: 'signals', game: id, leaves: 2, awayMs: 3_000, untrusted: 1 });
    a.send({ t: 'signals', game: id, leaves: 5, awayMs: 3_000, untrusted: 1 });
    b.send({ t: 'signals', game: id, leaves: 4, awayMs: 1_000, untrusted: 0 });
    watcher.send({ t: 'signals', game: id, leaves: 9, awayMs: 9_000, untrusted: 9 });
    await Promise.all([settle(a), settle(b), settle(watcher)]);
    expect(watcher.messages.filter((m) => m.t === 'error')).toEqual([]);
    expect(rowsOf(db, id)).toEqual({});
    server.app.games.save(id);
    expect(rowsOf(db, id).white).toMatchObject({ leaves: 2, away_ms: 3_000, untrusted: 1, move_times: '[]', ended_at: null });
    expect(rowsOf(db, id).black).toMatchObject({ leaves: 0 });

    now += 4_000;
    view = await play(a, b, view);
    // Black's turn: Black says the screen reader mode is on, which leaves them out for the game.
    b.send({ t: 'signals', game: id, exempt: 'screenReader' });
    now += 1_500;
    b.send({ t: 'signals', game: id, leaves: 3, awayMs: 2_000, untrusted: 0 });
    a.send({ t: 'signals', game: id, leaves: 8, awayMs: 3_000, untrusted: 1 });
    await Promise.all([settle(a), settle(b)]);
    now += 5_500;
    view = await play(b, a, view);
    for (const think of [3_000, 8_000, 2_500, 9_000]) {
      now += 1_500;
      // Totals only grow, within what the game lasted; anything else keeps what was kept.
      a.send({ t: 'signals', game: id, leaves: 1, awayMs: 10 ** 12, untrusted: -1 });
      now += think - 1_500;
      view = await play(a, b, view);
      now += 6_000;
      view = await play(b, a, view);
    }
    now += 2_000;
    a.send({ t: 'signals', game: id, leaves: 'many' as unknown as number, awayMs: 1, untrusted: 2.5 });
    await settle(a);
    const playing = rowsOf(db, id);
    expect(playing.white).toMatchObject({ leaves: 2, untrusted: 1, screen_reader: 0, typed: 0 });
    expect(playing.white!.away_ms).toBeGreaterThan(3_000);
    expect(playing.white!.away_ms).toBeLessThanOrEqual(now - view.createdAt);
    expect(playing.black).toMatchObject({ leaves: 0, away_ms: 0, untrusted: 0, screen_reader: 1 });

    a.send({ t: 'resign', game: id });
    await b.waitGame(id, (g) => g.status === 'ended');
    // After the end nothing more is taken.
    a.send({ t: 'signals', game: id, exempt: 'typed' });
    await settle(a);
    const ended = rowsOf(db, id);
    // With how many moves there were to choose from, counted as each was played.
    expect(JSON.parse(ended.white!.move_times).every((time: number[]) => time.length === 4 && time[3]! > 50)).toBe(true);
    expect(JSON.parse(ended.white!.move_times).map((time: number[]) => time.slice(0, 3))).toEqual([
      [0, 9_000, 0],
      [2, 3_000, 0],
      [4, 8_000, 0],
      [6, 2_500, 0],
      [8, 9_000, 0],
    ]);
    expect(JSON.parse(ended.black!.move_times).map(([ply, ms]: [number, number]) => [ply, ms])).toEqual([
      [1, 7_000],
      [3, 6_000],
      [5, 6_000],
      [7, 6_000],
      [9, 6_000],
    ]);
    expect(ended.white).toMatchObject({ moves: 5, measured: 5, regular: null, typed: 0, ended_at: now });
    expect(ended.black).toMatchObject({ moves: 5, measured: 5, regular: null, screen_reader: 1 });

    // The moderators see them on the player's card; nobody else does.
    const fairPlay = (await mod.request<ModFairPlay>('GET', '/api/mod/users/gon/fair-play')).data;
    expect(fairPlay.games).toEqual([
      expect.objectContaining({
        id,
        endedAt: now,
        mode: 'intro',
        color: 'white',
        opponent: 'Killua',
        leaves: 2,
        untrusted: 1,
        exempt: [],
        rhythm: expect.objectContaining({ moves: 5, measured: 5, medianMs: 8_000, regular: null }),
      }),
    ]);
    expect(fairPlay.games[0]!.trouble).toEqual([]);
    expect((await mod.request<ModFairPlay>('GET', '/api/mod/users/killua/fair-play')).data.games[0]).toMatchObject({ exempt: ['screenReader'], leaves: 0 });
    // The moves either player made in time trouble, for the comparison with Komugi, which leaves them out.
    const timesOf = (color: string): Array<[number, number, number]> => JSON.parse(rowsOf(db, id)[color]!.move_times);
    const setTimes = db.prepare('update game_signals set move_times = ? where game_id = ? and color = ?');
    setTimes.run(JSON.stringify(timesOf('white').map(([ply, ms]) => [ply, ms, ply === 8 ? 1 : 0])), id, 'white');
    setTimes.run(JSON.stringify(timesOf('black').map(([ply, ms]) => [ply, ms, ply >= 7 ? 1 : 0])), id, 'black');
    expect((await mod.request<ModFairPlay>('GET', '/api/mod/users/gon/fair-play')).data.games[0]!.trouble).toEqual([7, 8, 9]);
    expect((await a.request('GET', '/api/mod/users/killua/fair-play')).data).toMatchObject({ code: 'notModerator' });
    expect((await client().request('GET', '/api/mod/users/killua/fair-play')).status).toBe(401);

    // A casual game keeps nothing.
    const casualGame = await startGame(a, b);
    a.send({ t: 'signals', game: casualGame.id, leaves: 3, awayMs: 1_000, untrusted: 0 });
    await settle(a);
    await play(a, b, casualGame.view);
    expect(rowsOf(db, casualGame.id)).toEqual({});

    // In the data download of each player, their own; with the account, theirs go and the opponent's stay.
    type Exported = { games: Array<{ id: string; fairPlay: unknown }> };
    const exported = (await a.request<Exported>('GET', '/api/account/export')).data.games;
    expect(exported.find((game) => game.id === id)?.fairPlay).toMatchObject({
      moveTimes: expect.arrayContaining([{ ply: 0, thinkMs: 9_000, timeTrouble: false }]),
      rhythm: { moves: 5, measured: 5 },
      pageLeaves: 2,
      untrustedPresses: 1,
      exempt: [],
    });
    expect(exported.find((game) => game.id === casualGame.id)?.fairPlay).toBeNull();
    const theirs = (await b.request<Exported>('GET', '/api/account/export')).data.games;
    expect(theirs.find((game) => game.id === id)?.fairPlay).toMatchObject({ exempt: ['screenReader'], pageLeaves: 0 });
    b.send({ t: 'resign', game: casualGame.id });
    await a.waitGame(casualGame.id, (g) => g.status !== 'started');
    expect((await a.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(Object.keys(rowsOf(db, id))).toEqual(['black']);

    // 90 days after the game ended its signals go, and the game stays.
    now += 90 * DAY;
    new GameSignals(db, () => now).sweep();
    expect(Object.keys(rowsOf(db, id))).toEqual(['black']);
    now += 1;
    new GameSignals(db, () => now).sweep();
    expect(rowsOf(db, id)).toEqual({});
    expect((await b.request<GameView>('GET', `/api/games/${id}`)).status).toBe(200);
  });

  it('marks a player who typed a move, drops an aborted game and leaves correspondence games alone', async () => {
    const server = await start();
    const db = server.app.db;
    const [a, b] = [client(), client()];
    await signup(a, 'Biscuit');
    await signup(b, 'Wing');
    const { id, view } = await startGame(a, b, { ...casual, rated: true });
    a.send({ t: 'signals', game: id, leaves: 1, awayMs: 500, untrusted: 0 });
    a.send({ t: 'signals', game: id, exempt: 'typed' });
    a.send({ t: 'signals', game: id, exempt: 'other' as 'typed' });
    await play(a, b, view);
    expect(rowsOf(db, id).white).toMatchObject({ leaves: 0, away_ms: 0, typed: 1, screen_reader: 0 });
    b.send({ t: 'abort', game: id });
    await a.waitGame(id, (g) => g.status === 'aborted');
    expect(rowsOf(db, id)).toEqual({});

    const correspondence = await startGame(a, b, { ...casual, rated: true, timeControl: null, daysPerMove: 3 });
    a.send({ t: 'signals', game: correspondence.id, leaves: 1, awayMs: 500, untrusted: 0 });
    await play(a, b, correspondence.view);
    expect(rowsOf(db, correspondence.id)).toEqual({});
  });
});

describe('tries to load Komugi while the engines rest for a tournament', () => {
  type TryRow = { at: number; tournament_kind: string; tournament_id: string; network: string | null; browser: string | null; user_id: string | null };
  const tries = (db: Db): TryRow[] => db.prepare('select * from komugi_tries order by at, rowid').all() as TryRow[];
  const from = (c: Client, ip: string, agent = CHROME_ANDROID): Client => {
    c.headers = { 'cf-connecting-ip': ip, 'user-agent': agent };
    return c;
  };

  it('keeps one per network, account and tournament every few minutes, with a coarse browser family and never the address', async () => {
    let now = Date.UTC(2026, 11, 19, 17);
    const server = await start({ trustProxy: 'cloudflare', ipHashKey: KEY, now: () => now });
    const db = server.app.db;
    const startsAt = now + 60 * 60_000;
    const arena = server.app.arenas.create(startsAt);
    const mod = from(client(), '192.0.2.1');
    await signup(mod, 'Netero');
    makeModerator(server, 'netero');
    const gon = from(client(), '203.0.113.7');
    await signup(gon, 'Gon');
    expect((await gon.request('POST', `/api/arena/${arena}/join`)).status).toBe(200);
    const killua = from(client(), '198.51.100.20');
    await signup(killua, 'Killua');

    // Before the rest, the file is simply looked for.
    expect((await gon.request('GET', '/komugi/models.json')).status).toBe(404);
    const rest: EngineRest = { stage: 'on', kind: 'arena', id: arena, startsAt };
    server.app.arenas.engineRest = () => rest;

    expect((await gon.request('GET', '/komugi/models.json')).status).toBe(503);
    now += 60_000;
    expect((await gon.request('GET', '/komugi/ort-assets.json')).status).toBe(503);
    expect(tries(db)).toEqual([
      {
        at: now - 60_000,
        tournament_kind: 'arena',
        tournament_id: arena,
        network: networkHash(KEY, '203.0.113.7'),
        browser: 'Chrome · Android',
        user_id: expect.any(String),
      },
    ]);
    now += KOMUGI_TRY_EVERY_MS;
    await gon.request('GET', '/komugi/models.json');
    // Signed out on Gon's network, on another network, through Discord's proxy, and Killua elsewhere.
    await from(client(), '203.0.113.7', 'curl/8.7.1').request('GET', '/komugi/models.json');
    await from(client(), '192.0.2.99').request('GET', '/komugi/models.json');
    const activity = client();
    activity.headers = { 'cf-connecting-ip': DISCORD_PROXY, 'cf-worker': 'discordsays.com' };
    await activity.request('GET', '/komugi/models.json');
    await killua.request('GET', '/komugi/models.json');
    const kept = tries(db);
    expect(kept).toHaveLength(5);
    expect(kept.map((row) => row.browser)).toEqual(['Chrome · Android', 'Chrome · Android', null, 'Chrome · Android', 'Chrome · Android']);
    expect(kept[2]).toMatchObject({ network: networkHash(KEY, '203.0.113.7'), user_id: null });
    const stored = everything(db);
    for (const address of ['203.0.113.7', '198.51.100.20', '192.0.2.99']) expect(stored).not.toContain(address);
    // Only the family of the browser: never the rest of what it says about itself.
    for (const text of ['curl', 'Pixel 8', 'Mozilla', '131.0']) expect(JSON.stringify(kept)).not.toContain(text);

    // The moderators see Gon's own tries, and the one signed out from his network during his Arena; never a fingerprint.
    const view = (await mod.request<ModFairPlay>('GET', '/api/mod/users/gon/fair-play')).data;
    expect(view.networks).toBe(true);
    expect(view.tries.map(({ match, user, browser }) => ({ match, user: user?.name ?? null, browser }))).toEqual([
      { match: 'account', user: 'Gon', browser: 'Chrome · Android' },
      { match: 'network', user: null, browser: null },
      { match: 'account', user: 'Gon', browser: 'Chrome · Android' },
    ]);
    expect(view.tries[0]).toMatchObject({ at: now, tournament: { kind: 'arena', id: arena } });
    const text = JSON.stringify(view);
    for (const row of kept) if (row.network) expect(text).not.toContain(row.network);
    // Killua did not join the Arena: only his own try counts for him.
    expect((await mod.request<ModFairPlay>('GET', '/api/mod/users/killua/fair-play')).data.tries).toHaveLength(1);

    // Gon's own tries are in his data download, with the fingerprint, and go with his account.
    const exported = (await gon.request<{ komugiTries: unknown[] }>('GET', '/api/account/export')).data.komugiTries;
    expect(exported).toEqual([
      {
        date: new Date(now - KOMUGI_TRY_EVERY_MS - 60_000).toISOString(),
        tournament: { kind: 'arena', id: arena },
        fingerprint: networkHash(KEY, '203.0.113.7'),
        browser: 'Chrome · Android',
      },
      {
        date: new Date(now).toISOString(),
        tournament: { kind: 'arena', id: arena },
        fingerprint: networkHash(KEY, '203.0.113.7'),
        browser: 'Chrome · Android',
      },
    ]);
    expect((await gon.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect(tries(db)).toHaveLength(3);

    // Kept 30 days.
    now += 30 * DAY;
    new KomugiTries(db, KEY, () => now).sweep();
    expect(tries(db)).toHaveLength(3);
    now += 1;
    new KomugiTries(db, KEY, () => now).sweep();
    expect(tries(db)).toEqual([]);
  });

  it('keeps nothing of a link followed or of a file another site points at', async () => {
    const server = await start({ trustProxy: 'cloudflare', ipHashKey: KEY });
    const arena = server.app.arenas.create(Date.now() + 60_000);
    server.app.arenas.engineRest = () => ({ stage: 'on', kind: 'arena', id: arena, startsAt: Date.now() });
    const gon = from(client(), '203.0.113.7');
    await signup(gon, 'Gon');
    // Over node:http, since fetch sets these headers itself.
    const ask = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        get(`${server.base}/komugi/models.json`, { headers: { cookie: gon.cookie, 'cf-connecting-ip': '203.0.113.7', ...headers } }, (res) => {
          res.resume();
          resolve(res.statusCode!);
        }).on('error', reject);
      });
    expect(await ask({ 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' })).toBe(503);
    expect(await ask({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' })).toBe(503);
    expect(await ask({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image' })).toBe(503);
    expect(tries(server.app.db)).toEqual([]);
    expect(await ask({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' })).toBe(503);
    expect(tries(server.app.db)).toHaveLength(1);
    server.app.db.exec('delete from komugi_tries');
    // A tool sends no such headers.
    const killua = from(client(), '203.0.113.8');
    await signup(killua, 'Killua');
    expect(await ask({ cookie: killua.cookie, 'cf-connecting-ip': '203.0.113.8' })).toBe(503);
    expect(tries(server.app.db)).toHaveLength(1);
  });

  it('keeps only the account without the key, and nothing for a guest', async () => {
    const server = await start({ trustProxy: 'cloudflare' });
    const arena = server.app.arenas.create(Date.now() + 60_000);
    server.app.arenas.engineRest = () => ({ stage: 'on', kind: 'arena', id: arena, startsAt: Date.now() });
    const gon = from(client(), '203.0.113.7');
    await signup(gon, 'Gon');
    await gon.request('GET', '/komugi/models.json');
    await from(client(), '203.0.113.8').request('GET', '/komugi/models.json');
    expect(tries(server.app.db)).toEqual([expect.objectContaining({ network: null, user_id: expect.any(String) })]);
  });

  it('forgets the throttle with the sweep, and records nothing for a rest worked out without a connection', () => {
    let now = Date.UTC(2026, 11, 19, 18);
    const db = openDatabase(':memory:');
    const gon = new Users(db, () => now).create('Gon', 'x')!;
    const store = new KomugiTries(db, KEY, () => now);
    store.record({ stage: 'on', kind: 'swiss', id: null, startsAt: now }, '203.0.113.7', CHROME_ANDROID, gon.id);
    expect(tries(db)).toEqual([]);
    const rest: EngineRest = { stage: 'on', kind: 'swiss', id: 'swiss001', startsAt: now };
    store.record(rest, '203.0.113.7', CHROME_ANDROID, gon.id);
    now += KOMUGI_TRY_EVERY_MS - 1;
    store.record(rest, '203.0.113.7', undefined, gon.id);
    store.sweep();
    store.record(rest, '203.0.113.7', undefined, gon.id);
    now += 1;
    store.sweep();
    store.record(rest, '203.0.113.7', undefined, gon.id);
    expect(tries(db).map((row) => [row.tournament_kind, row.browser])).toEqual([
      ['swiss', 'Chrome · Android'],
      ['swiss', null],
    ]);
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15')).toBe(
      'Safari · macOS',
    );
    expect(describeDevice('curl/8.7.1')).toBeNull();
  });
});
