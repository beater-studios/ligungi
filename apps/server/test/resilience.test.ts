// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legalMoves, moveToString } from '@ligungi/engine';
import type { GameView } from '@ligungi/protocol';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { openDatabase } from '../src/db.ts';
import { Games } from '../src/games.ts';
import { DISCORD_PROXY } from '../src/http.ts';
import { Hub, type Client as HubClient } from '../src/hub.ts';
import { SOCKET_BUFFER_MAX, SOCKETS_PER_SESSION, socketsPerNetwork } from '../src/limits.ts';
import { GameRoom, REMATCH_GRACE_MS, type Seat } from '../src/room.ts';
import { Users } from '../src/users.ts';
import { type Client, firstMove, play, startGame, useServer } from './helpers.ts';

const { start, client } = useServer();

let dir: string;
let logged: MockInstance<typeof console.error>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ligungi-'));
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** Makes every `event` on `table` fail, as a full disk or a locked database would. */
const breaking = (event: 'update' | 'delete', table: string) =>
  `create trigger broken_${table} before ${event} on ${table} begin select raise(abort, 'broken'); end`;

const seat = (sessionId: string): Seat => ({ sessionId, userId: null, name: sessionId, rating: null, provisional: false, ratingDiff: null });

describe('a stored game that cannot be replayed', () => {
  it('counts as not found and leaves the server and the other games running', async () => {
    const databasePath = join(dir, 'test.db');
    let server = await start({ databasePath });
    const [a, b, c, d] = [client(), client(), client(), client()];
    const broken = await startGame(a, b);
    const other = await startGame(c, d);
    await play(a, b, broken.view);
    for (const player of [a, b, c, d]) player.disconnect();
    await server.close();

    const db = openDatabase(databasePath);
    db.prepare("update games set moves = 'P*e5 nonsense' where id = ?").run(broken.id);
    db.close();

    server = await start({ databasePath });
    expect(server.app.games.ongoing().map((room) => room.id)).toEqual([other.id]);
    const visitor = client();
    expect((await visitor.request('GET', `/api/games/${broken.id}`)).status).toBe(404);
    expect((await visitor.request<GameView>('GET', `/api/games/${other.id}`)).data.status).toBe('started');
    await visitor.connect();
    visitor.send({ t: 'sub', topic: `game:${broken.id}` });
    await visitor.waitFor((m) => m.t === 'error' && m.code === 'gameNotFound');

    // Kept as it was, for a corrected server to load, and logged once however often it is asked for.
    expect(server.app.db.prepare('select status from games where id = ?').get(broken.id)).toEqual({ status: 'started' });
    expect(logged.mock.calls.filter(([what]) => String(what).includes(broken.id))).toHaveLength(1);
  });
});

describe('failures outside a request', () => {
  it('runs the other sweeps when one fails', async () => {
    const databasePath = join(dir, 'test.db');
    const db = openDatabase(databasePath);
    db.exec("insert into sessions (id, user_id, created_at, seen_at) values ('old', null, 0, 0)");
    db.exec("insert into mail_sends (at, flow, mailbox) values (0, 'verify', 'x')");
    db.exec(breaking('delete', 'sessions'));
    db.close();

    const { app } = await start({ databasePath });
    expect(app.db.prepare('select count(*) as n from sessions').get()).toEqual({ n: 1 });
    expect(app.db.prepare('select count(*) as n from mail_sends').get()).toEqual({ n: 0 });
    expect(logged).toHaveBeenCalledWith('session sweep failed', expect.any(Error));
  });

  it('keeps running when a sweep fails on its timer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { app } = await start();
    vi.spyOn(app.lobby, 'sweep').mockImplementation(() => {
      throw new Error('broken');
    });
    vi.advanceTimersByTime(60_000);
    expect(logged).toHaveBeenCalledWith('challenge sweep failed', expect.any(Error));
  });

  it('answers a message it fails to handle with an error', async () => {
    const { app } = await start();
    const [a, b] = [client(), client()];
    const { id, view } = await startGame(a, b);
    const move = vi.spyOn(app.games.get(id)!, 'move').mockImplementation(() => {
      throw new Error('broken');
    });
    a.send({ t: 'move', game: id, move: firstMove(view), ply: 0 });
    await a.waitFor((m) => m.t === 'error' && m.code === 'internal');
    move.mockRestore();
    await play(a, b, view);
  });

  it('shows both players a move that could not be saved, and saves it when the server stops', async () => {
    const databasePath = join(dir, 'test.db');
    const server = await start({ databasePath });
    const [a, b] = [client(), client()];
    const { id, view } = await startGame(a, b);
    server.app.db.exec(breaking('update', 'games'));
    await play(a, b, view);
    expect(server.app.db.prepare('select moves from games where id = ?').get(id)).toEqual({ moves: '' });
    server.app.db.exec('drop trigger broken_games');
    await server.close();

    const { app } = await start({ databasePath });
    expect(app.games.get(id)!.plies).toBe(1);
  });

  it('ends a game whose end could not be saved or rated, and saves it a little later', () => {
    vi.useFakeTimers();
    const db = openDatabase(':memory:');
    const users = new Users(db, Date.now);
    const finished = vi.fn();
    const games = new Games(db, users, { now: Date.now, abortAfterMs: 60_000, claimAfterMs: 60_000, broadcast: () => {}, finished });
    const room = games.create({
      mode: 'intro',
      rated: false,
      timeControl: { initial: 600, increment: 5 },
      daysPerMove: null,
      freeDraft: false,
      players: { white: { sessionId: 'a', userId: null, name: 'a' }, black: { sessionId: 'b', userId: null, name: 'b' } },
    });
    const status = () => (db.prepare('select status from games where id = ?').get(room.id) as { status: string }).status;
    vi.spyOn(games.signals, 'finish').mockImplementation(() => {
      throw new Error('broken');
    });
    for (const color of ['white', 'black'] as const) expect(room.move(color, moveToString(legalMoves(room.game.position)[0]!), room.plies)).toBeNull();
    db.exec(breaking('update', 'games'));
    expect(room.resign('white')).toBeNull();
    expect(room.status).toBe('ended');
    expect(finished).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6_000);
    expect(status()).toBe('started');
    db.exec('drop trigger broken_games');
    vi.advanceTimersByTime(6_000);
    expect(status()).toBe('ended');
    games.close();
    db.close();
  });

  it('keeps running when a player leaves a game whose presence cannot be updated', async () => {
    const { app } = await start();
    const [a, b] = [client(), client()];
    const { id } = await startGame(a, b);
    vi.spyOn(app.games.get(id)!, 'setPresence').mockImplementation(() => {
      throw new Error('broken');
    });
    a.disconnect();
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(`leaving game:${id} failed`, expect.any(Error)));
    expect((await b.request('GET', '/api/lobby')).status).toBe(200);
  });

  it('withdraws the rematch offer of a player who left the finished game, unless they come right back', () => {
    vi.useFakeTimers();
    const room = new GameRoom(
      {
        id: 'game',
        mode: 'intro',
        rated: false,
        timeControl: null,
        firstPlayer: 'white',
        freeDraft: false,
        seats: { white: seat('a'), black: seat('b') },
        createdAt: Date.now(),
        status: 'ended',
      },
      {
        now: Date.now,
        abortAfterMs: 1_000,
        claimAfterMs: 1_000,
        look: () => ({}) as never,
        onChange: () => {},
        onPresence: () => {},
        onQueue: () => {},
        onEnd: () => {},
        onRematch: () => 'next',
      },
    );
    room.setPresence('white', true);
    room.setPresence('black', true);
    expect(room.rematch('white', 'offer')).toBeNull();
    // A reload: gone for a moment, during which nobody can start the game without them.
    room.setPresence('white', false);
    expect(room.rematch('black', 'accept')).toBe('noRematchOffer');
    vi.advanceTimersByTime(REMATCH_GRACE_MS - 1_000);
    room.setPresence('white', true);
    vi.advanceTimersByTime(REMATCH_GRACE_MS);
    expect(room.rematchOffer).toBe('white');
    room.setPresence('white', false);
    // The opponent coming and going changes nothing.
    room.setPresence('black', false);
    room.setPresence('black', true);
    vi.advanceTimersByTime(REMATCH_GRACE_MS);
    expect(room.rematchOffer).toBeNull();
    room.dispose();
  });

  it('tries the tick of a game again after a failure', () => {
    vi.useFakeTimers();
    let broken = false;
    const room = new GameRoom(
      {
        id: 'game',
        mode: 'intro',
        rated: false,
        timeControl: { initial: 600, increment: 5 },
        firstPlayer: 'white',
        freeDraft: false,
        seats: { white: seat('a'), black: seat('b') },
        createdAt: Date.now(),
      },
      {
        now: () => {
          if (broken) throw new Error('broken');
          return Date.now();
        },
        abortAfterMs: 1_000,
        claimAfterMs: 1_000,
        look: () => ({}) as never,
        onChange: () => {},
        onPresence: () => {},
        onQueue: () => {},
        onEnd: () => {},
        onRematch: () => '',
      },
    );
    broken = true;
    vi.advanceTimersByTime(2_000);
    expect(logged).toHaveBeenCalledWith('tick of game game failed', expect.any(Error));
    broken = false;
    expect(room.status).toBe('started');
    vi.advanceTimersByTime(10_000);
    expect(room.status).toBe('aborted');
  });
});

describe('the database', () => {
  it('waits for another process writing to it', () => {
    const db = openDatabase(join(dir, 'test.db'));
    expect(db.prepare('pragma busy_timeout').get()).toEqual({ timeout: 5000 });
    db.close();
  });
});

describe('starting and stopping', () => {
  it('refuses a database from a later version', () => {
    const path = join(dir, 'test.db');
    const db = openDatabase(path);
    const { user_version: version } = db.prepare('pragma user_version').get() as { user_version: number };
    db.exec(`pragma user_version = ${version + 1}`);
    db.close();
    expect(() => openDatabase(path)).toThrow(`The database is at version ${version + 1}`);
  });

  it('closes cleanly when told to stop, even more than once', async () => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../src/main.ts', import.meta.url))], {
      env: { PATH: process.env.PATH, PORT: '0', HOST: '127.0.0.1', DATABASE_PATH: join(dir, 'test.db'), ARENAS: 'off' },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (output += chunk.toString()));
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    await vi.waitFor(() => expect(output).toContain('listening'), { timeout: 8000 });
    child.kill('SIGTERM');
    child.kill('SIGINT');
    expect(await exited).toBe(0);
    expect(output.match(/shutting down/g)).toHaveLength(1);
    // Closing the database folds its journal into the file: left behind, it means the process was cut short.
    expect(readdirSync(dir)).toEqual(['test.db']);
  }, 15_000);
});

describe('interrupted downloads', () => {
  it('closes the file when the client leaves before the end', async () => {
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    writeFileSync(join(dir, 'large.bin'), '');
    truncateSync(join(dir, 'large.bin'), 64 * 1024 * 1024);
    const { base } = await start({ staticDir: dir });
    const open = () => readdirSync('/dev/fd').length;
    const before = open();
    const interrupt = () =>
      new Promise<void>((resolve, reject) => {
        const req = get(`${base}/large.bin`, { agent: false }, (res) => {
          res.once('data', () => {
            res.destroy();
            resolve();
          });
          res.on('error', () => {});
        });
        req.on('error', reject);
      });
    await Promise.all(Array.from({ length: 20 }, interrupt));
    await vi.waitFor(() => expect(open()).toBeLessThan(before + 10), { timeout: 3000 });
  });
});

describe('connections that hold the server back', () => {
  it('drops a client that stops reading instead of queueing for it without end', async () => {
    const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise((resolve) => wss.once('listening', resolve));
    const accepted = new Promise<WebSocket>((resolve) => wss.once('connection', resolve));
    const reader = new WebSocket(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`);
    await new Promise((resolve) => reader.once('open', resolve));
    const socket = await accepted;
    reader.pause();

    const hub = new Hub();
    const slow: HubClient = {
      socket,
      player: { sessionId: 's', userId: null, name: 'x' },
      network: 'v4:127.0.0.1',
      topics: new Set(),
      watching: false,
      alive: true,
      messages: { count: 0, reset: 0 },
    };
    hub.add(slow);
    hub.subscribe(slow, 'lobby');
    const closed = new Promise<boolean>((resolve) => socket.once('close', () => resolve(true)));
    const message = 'x'.repeat(64 * 1024);
    let most = 0;
    for (let i = 0; i < 400 && socket.readyState === socket.OPEN; i++) {
      hub.publish('lobby', () => ({ t: 'error', code: 'internal', message }));
      most = Math.max(most, socket.bufferedAmount);
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(socket.readyState).not.toBe(socket.OPEN);
    expect(most).toBeLessThan(SOCKET_BUFFER_MAX + 2 * message.length);
    expect(await closed).toBe(true);
    reader.terminate();
    wss.close();
  });

  it('limits the connections of one network, whatever their sessions', async () => {
    await start({ trustProxy: 'proxy' });
    const from = (address: string): Client => {
      const c = client();
      c.headers = { 'x-forwarded-for': address };
      return c;
    };
    let c = from('203.0.113.1');
    for (let i = 0; i < socketsPerNetwork('v4:203.0.113.1'); i++) {
      if (i % SOCKETS_PER_SESSION === 0) c = from('203.0.113.1');
      const tab = from('203.0.113.1');
      if (!c.cookie) await c.request('GET', '/api/me');
      tab.cookie = c.cookie;
      await tab.connect();
    }
    await expect(from('203.0.113.1').connect()).rejects.toThrow('429');
    await from('203.0.113.2').connect();
    expect(socketsPerNetwork(DISCORD_PROXY)).toBeGreaterThan(socketsPerNetwork('v4:203.0.113.1'));
  });
});
