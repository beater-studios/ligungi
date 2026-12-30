// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AddressInfo } from 'node:net';
import { legalMoves, moveToString, parseFen, type Position } from '@ligungi/engine';
import type { Puzzle } from '@ligungi/content';
import type { ChallengeView, ClientMessage, GameView, PuzzleAttemptResult, ServerMessage } from '@ligungi/protocol';
import { Game, initialPosition, parseMove } from '@ligungi/engine';
import { afterEach, expect } from 'vitest';
import { WebSocket } from 'ws';
import { createApp, type App } from '../src/app.ts';
import type { ServerConfig } from '../src/config.ts';
import { MemoryTransport, oneMailbox, type MailMessage } from '../src/mail.ts';
import type { MailDnsResolver } from '../src/mail-domains.ts';
import { Moderation, moderatorCommand } from '../src/moderation.ts';
import { Users } from '../src/users.ts';

/** What a domain answers to one record type: its records, or the code of a DNS error (`ENODATA`, `ESERVFAIL`...). */
type FakeAnswer<T> = readonly T[] | string;

/** A domain as the fake DNS knows it; a record type left out answers `ENODATA`. */
export interface FakeDomain {
  readonly mx?: FakeAnswer<{ readonly exchange: string; readonly priority: number }>;
  readonly a?: FakeAnswer<string>;
  readonly aaaa?: FakeAnswer<string>;
}

/**
 * The DNS of the test servers, with no network: a domain it was not told about has an MX record, so every address
 * receives mail unless a test says otherwise with `set`. `lookups` lists each query, as `type domain`.
 */
export class FakeMailDns implements MailDnsResolver {
  readonly domains = new Map<string, FakeDomain>();
  readonly lookups: string[] = [];

  set(domain: string, answer: FakeDomain): this {
    this.domains.set(domain, answer);
    return this;
  }

  #answer<T>(type: 'mx' | 'a' | 'aaaa', domain: string, fallback: readonly T[]): Promise<readonly T[]> {
    this.lookups.push(`${type} ${domain}`);
    const known = this.domains.get(domain);
    const answer = (known ? (known[type] ?? 'ENODATA') : fallback) as FakeAnswer<T>;
    if (typeof answer === 'string') return Promise.reject(Object.assign(new Error(`${type} ${domain}: ${answer}`), { code: answer }));
    return Promise.resolve(answer);
  }

  resolveMx(domain: string) {
    return this.#answer('mx', domain, [{ exchange: `mx.${domain}`, priority: 10 }]);
  }

  resolve4(domain: string) {
    return this.#answer<string>('a', domain, []);
  }

  resolve6(domain: string) {
    return this.#answer<string>('aaaa', domain, []);
  }
}

export interface TestServer {
  readonly app: App;
  readonly base: string;
  /** Every email the server sent, newest last. */
  readonly outbox: MailMessage[];
  /** The DNS the server checks the domains of new addresses with, unless the test gave its own. */
  readonly dns: FakeMailDns;
  close(): Promise<void>;
}

/** The outbox of each running test server, by its address, so `signup` can confirm the email it sent. */
const outboxes = new Map<string, MailMessage[]>();

export const startServer = async (overrides: Partial<ServerConfig> = {}): Promise<TestServer> => {
  const transport = new MemoryTransport();
  const dns = new FakeMailDns();
  const app = createApp({
    mailDns: dns,
    mail: oneMailbox(transport),
    siteOrigin: 'https://ligungi.test',
    mailPlan: 'business',
    mailDailyCap: 980,
    mailResetReserve: 80,
    // Every test client signs up from the same address: the real limit has its own test.
    mailIpLimits: [1000, 10_000],
    port: 0,
    host: '127.0.0.1',
    databasePath: ':memory:',
    staticDir: null,
    secureCookies: false,
    cloudflareWebAnalytics: false,
    trustProxy: 'none',
    abortAfterMs: 60_000,
    claimAfterMs: 30_000,
    now: Date.now,
    discord: null,
    push: null,
    arenas: false,
    fetch: () => Promise.reject(new Error('no network in tests')),
    ...overrides,
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  // A test that splits the mailboxes keeps one MemoryTransport for all of them, whose outbox is the server's.
  const given = overrides.mail && Object.values(overrides.mail).find((route) => route.transport instanceof MemoryTransport)?.transport;
  const outbox = given instanceof MemoryTransport ? given.outbox : transport.outbox;
  outboxes.set(base, outbox);
  return {
    app,
    base,
    outbox,
    dns,
    close: () => {
      outboxes.delete(base);
      return app.close();
    },
  };
};

/** A browser-like client: keeps the session cookie and an optional WebSocket. */
export class Client {
  readonly base: string;
  cookie = '';
  /** Sent with every request and the WebSocket, as a proxy in front of the server would add them. */
  headers: Record<string, string> = {};
  socket: WebSocket | null = null;
  readonly messages: ServerMessage[] = [];
  #waiters: Array<{ match: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> = [];
  #cursor = 0;

  constructor(base: string) {
    this.base = base;
  }

  async request<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
    if (method !== 'GET' && body === undefined) body = {};
    const init: RequestInit = {
      method,
      headers: { ...this.headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), cookie: this.cookie },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
    const res = await fetch(this.base + path, init).catch(() => fetch(this.base + path, init));
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0]!;
    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: res.status, data: data as T };
  }

  /** Opens the WebSocket; `watching` opens it as a streaming overlay does. */
  async connect({ watching = false }: { watching?: boolean } = {}): Promise<void> {
    if (!this.cookie) await this.request('GET', '/api/me');
    const socket = new WebSocket(this.base.replace('http', 'ws') + (watching ? '/ws?watch=1' : '/ws'), { headers: { ...this.headers, cookie: this.cookie } });
    this.socket = socket;
    socket.on('message', (data) => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      this.messages.push(message);
      this.#waiters = this.#waiters.filter((w) => {
        if (!w.match(message)) return true;
        this.#cursor = this.messages.length;
        w.resolve(message);
        return false;
      });
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
  }

  send(message: ClientMessage): void {
    this.socket!.send(JSON.stringify(message));
  }

  waitFor<T extends ServerMessage>(match: (m: ServerMessage) => m is T, timeout?: number): Promise<T>;
  waitFor(match: (m: ServerMessage) => boolean, timeout?: number): Promise<ServerMessage>;
  waitFor(match: (m: ServerMessage) => boolean, timeout = 3000): Promise<ServerMessage> {
    for (let i = this.#cursor; i < this.messages.length; i++) {
      if (match(this.messages[i]!)) {
        this.#cursor = i + 1;
        return Promise.resolve(this.messages[i]!);
      }
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for message')), timeout);
      this.#waiters.push({
        match,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
    });
  }

  waitGame(id: string, match: (game: GameView) => boolean = () => true, timeout?: number): Promise<GameView> {
    return this.waitFor((m) => m.t === 'game' && m.game.id === id && match(m.game), timeout).then((m) => (m as Extract<ServerMessage, { t: 'game' }>).game);
  }

  disconnect(): void {
    this.socket?.close();
    this.socket = null;
  }
}

export const positionOf = (game: GameView): Position => {
  const replay = new Game(initialPosition(game.mode, game.firstPlayer, { freeDraft: game.freeDraft }));
  for (const text of game.moves) replay.play(parseMove(text)!);
  return replay.position;
};

/** Plays the first legal board move (not a drop) of the side to move. */
export const firstMove = (game: GameView): string => {
  const moves = legalMoves(positionOf(game));
  return moveToString(moves.find((m) => m.kind === 'move') ?? moves[0]!);
};

export { parseFen };

/** A casual game settings payload: introductory mode, 10+5, the creator plays white. */
export const casual = { mode: 'intro', rated: false, timeControl: { initial: 600, increment: 5 }, color: 'white' };

/**
 * One test server at a time for a test file: `start` boots it (again, after a restart), `client` makes a client of the
 * current one, and after each test every client is disconnected and the server closed.
 */
export const useServer = () => {
  let current: TestServer | undefined;
  const clients: Client[] = [];
  afterEach(async () => {
    for (const client of clients.splice(0)) client.disconnect();
    await current?.close();
    current = undefined;
  });
  return {
    start: async (overrides: Partial<ServerConfig> = {}): Promise<TestServer> => (current = await startServer(overrides)),
    client: (): Client => {
      const c = new Client(current!.base);
      clients.push(c);
      return c;
    },
  };
};

/** The token of the latest link emailed to `to`, read from the message as the player would open it. */
export const linkToken = (outbox: readonly MailMessage[], to: string): string => {
  const message = outbox.findLast((entry) => entry.to.toLowerCase() === to.toLowerCase());
  const token = message ? /[?&]token=([\w-]+)/.exec(message.text)?.[1] : undefined;
  if (!token) throw new Error(`No link emailed to ${to}`);
  return token;
};

/** The address `signup` gives an account. */
export const emailOf = (username: string): string => `${username.toLowerCase()}@example.com`;

/**
 * Signs up through the API with an email, as the site does, and confirms it with the link the server sent, so the new
 * account can play. `body` adds or replaces fields of the signup.
 */
export const register = async (c: Client, username: string, body: Record<string, unknown> = {}) => {
  const fields = { username, password: 'segredo123', birthDate: '1990-01-01', email: emailOf(username), ...body };
  const res = await c.request<{ user: { id: string; name: string } }>('POST', '/api/signup', fields);
  if (res.status !== 200) return res;
  const outbox = outboxes.get(c.base);
  if (!outbox) throw new Error('No test server at this address');
  const confirmed = await c.request('POST', '/api/account/email/verify', { token: linkToken(outbox, String(fields.email)) });
  expect(confirmed.status).toBe(200);
  return res;
};

export const signup = async (c: Client, username: string) => {
  const res = await register(c, username);
  expect(res.status).toBe(200);
};

/** Creates a challenge from `a`, accepts it with `b` and subscribes both to the game. */
export const startGame = async (a: Client, b: Client, settings: object = casual) => {
  const created = await a.request<ChallengeView>('POST', '/api/challenges', settings);
  expect(created.status).toBe(200);
  const accepted = await b.request<{ gameId: string }>('POST', `/api/challenges/${created.data.id}/accept`);
  expect(accepted.status).toBe(200);
  const id = accepted.data.gameId;
  for (const c of [a, b]) {
    if (!c.socket) await c.connect();
    c.send({ t: 'sub', topic: `game:${id}` });
  }
  const [viewA] = await Promise.all([a.waitGame(id), b.waitGame(id)]);
  return { id, view: viewA };
};

/** `mover` plays its first legal move and both wait for the game to show it. */
export const play = async (mover: Client, other: Client, view: GameView): Promise<GameView> => {
  const move = firstMove(view);
  mover.send({ t: 'move', game: view.id, move, ply: view.moves.length });
  const next = view.moves.length + 1;
  const [updated] = await Promise.all([mover.waitGame(view.id, (g) => g.moves.length === next), other.waitGame(view.id, (g) => g.moves.length === next)]);
  return updated;
};

/** Grants the moderator role, as the server command does. */
export const makeModerator = (server: TestServer, name: string, verb: 'add' | 'remove' = 'add') =>
  moderatorCommand(new Moderation(server.app.db, Date.now), new Users(server.app.db, Date.now), ['moderator', verb, name]);

/** The solver's moves of a puzzle's stored line, without the opponent's replies. */
export const solutionOf = (puzzle: Puzzle): string[] => puzzle.line.filter((_, index) => index % 2 === 0);

export const openPuzzle = (c: Client, puzzle: Puzzle) => c.request('GET', `/api/puzzles/${puzzle.id}`);

/** Opens a puzzle and solves it after `ms`, as the page does. */
export const solvePuzzle = async (c: Client, clock: { now: number }, puzzle: Puzzle, ms = 10_000): Promise<PuzzleAttemptResult> => {
  await openPuzzle(c, puzzle);
  clock.now += ms;
  return (await c.request<PuzzleAttemptResult>('POST', `/api/puzzles/${puzzle.id}/attempt`, { win: true, moves: solutionOf(puzzle) })).data;
};
