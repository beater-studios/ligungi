// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ClientMessage, ServerMessage } from '@ligungi/protocol';

/** A request the site made, as the server received it. */
export interface Call {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: unknown;
  /** The request's headers, names in lowercase. */
  readonly headers: Readonly<Record<string, string>>;
}

const STATUS = Symbol('status');

/** An answer with a status other than 200, such as an error with its code, or a body that is text rather than JSON. */
export interface Status {
  readonly [STATUS]: number;
  readonly body: unknown;
  readonly text?: string;
}

export const status = (code: number, body: unknown = null): Status => ({ [STATUS]: code, body });

/** A plain text answer, such as an exported game record. */
export const text = (body: string, code = 200): Status => ({ [STATUS]: code, body: null, text: body });

/** The server's error for a code, as `HttpError` sends it. */
export const failure = (code: number, errorCode: string, message = errorCode): Status => status(code, { error: message, code: errorCode });

/** A route answered per request, from the request and the path's `:params`. */
export type Handler = (call: Call, params: Readonly<Record<string, string>>) => unknown;

/** A route whose requests get no answer at all, as without a connection: `fetch` fails. */
export const unreachable: Handler = () => {
  throw new TypeError('Failed to fetch');
};

/**
 * What a route answers: a JSON body (200), a `status(...)`, or a `Handler`. Nothing checks a body's shape here, so write
 * each one with `satisfies` and its protocol type (`{ ... } satisfies GameView`): a field guessed wrong then fails the
 * typecheck instead of letting the test pass on data the server never sends.
 */
export type Answer = unknown;

interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  readonly keys: readonly string[];
  readonly answer: Answer;
}

const compile = (path: string): { pattern: RegExp; keys: string[] } => {
  const keys: string[] = [];
  const source = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\/:([a-zA-Z]+)/g, (_, key: string) => {
    keys.push(key);
    return '/([^/]+)';
  });
  return { pattern: new RegExp(`^${source}$`), keys };
};

/**
 * The WebSocket the site opens (`core/socket.ts`), answered by the test: it opens on the next tick, keeps what the
 * site sends, and delivers what the test pushes.
 */
export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  /** Every socket the site opened, the newest last (it opens a new one after `reset`). */
  static readonly opened: FakeWebSocket[] = [];

  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  readonly sent: ClientMessage[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.opened.push(this);
    setTimeout(() => {
      if (this.readyState !== FakeWebSocket.CONNECTING) return;
      this.readyState = FakeWebSocket.OPEN;
      this.onopen?.();
      // The server says on connecting whether the engines rest; a test tells otherwise afterwards.
      this.receive({ t: 'engineRest', rest: null });
    }, 0);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  receive(message: ServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

/**
 * The server as the site sees it: `fetch` answered by the routes a test sets, and the WebSocket. Any request no route
 * answers gets the server's 404, as when a resource does not exist.
 */
export class FakeServer {
  readonly calls: Call[] = [];
  #routes: Route[] = [];

  /**
   * `path` may hold `:params` (`/api/games/:id`). A path with fewer `:params` wins over one with more, whatever the order
   * (`/api/puzzles/daily` over `/api/puzzles/:id`); between equal ones, the route set last wins, so a test can replace one.
   */
  on(method: string, path: string, answer: Handler): this;
  on(method: string, path: string, answer: Answer): this;
  on(method: string, path: string, answer: Answer): this {
    this.#routes.unshift({ method, ...compile(path), answer });
    return this;
  }

  get(path: string, answer: Handler): this;
  get(path: string, answer: Answer): this;
  get(path: string, answer: Answer): this {
    return this.on('GET', path, answer);
  }

  post(path: string, answer: Handler): this;
  post(path: string, answer: Answer): this;
  post(path: string, answer: Answer): this {
    return this.on('POST', path, answer);
  }

  delete(path: string, answer: Handler): this;
  delete(path: string, answer: Answer): this;
  delete(path: string, answer: Answer): this {
    return this.on('DELETE', path, answer);
  }

  /** Forgets the routes and the calls, for the next test. */
  clear(): void {
    this.#routes = [];
    this.calls.length = 0;
  }

  /** The requests made to `path` (and with `method`, when given). */
  callsTo(path: string, method?: string): Call[] {
    return this.calls.filter((call) => call.path === path && (method === undefined || call.method === method));
  }

  /** The socket the site uses now. */
  get socket(): FakeWebSocket {
    const socket = FakeWebSocket.opened.at(-1);
    if (!socket) throw new Error('The site has not opened its WebSocket');
    return socket;
  }

  /** What the site sent over the socket, every socket included, optionally only messages of one type. */
  sent<T extends ClientMessage['t']>(type?: T): Extract<ClientMessage, { t: T }>[] {
    const all = FakeWebSocket.opened.flatMap((socket) => socket.sent);
    return (type === undefined ? all : all.filter((message) => message.t === type)) as Extract<ClientMessage, { t: T }>[];
  }

  /** A message from the server, delivered to the site. */
  push(message: ServerMessage): void {
    this.socket.receive(message);
  }

  readonly fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' && init.body ? (JSON.parse(init.body) as unknown) : null;
    // Headers takes every form fetch accepts (an object, pairs or Headers) and gives the names in lowercase.
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const call: Call = { method, path: url.pathname, query: url.searchParams, body, headers };
    this.calls.push(call);
    let best: { route: Route; match: RegExpExecArray } | null = null;
    for (const route of this.#routes) {
      if (route.method !== method) continue;
      const match = route.pattern.exec(url.pathname);
      if (match && (!best || route.keys.length < best.route.keys.length)) best = { route, match };
    }
    if (!best) return respond(failure(404, 'notFound'));
    const { route, match } = best;
    const params = Object.fromEntries(route.keys.map((key, index) => [key, decodeURIComponent(match[index + 1]!)]));
    const answer = typeof route.answer === 'function' ? await (route.answer as Handler)(call, params) : route.answer;
    return respond(answer);
  };
}

const respond = (answer: unknown): Response => {
  const isStatus = typeof answer === 'object' && answer !== null && STATUS in answer;
  const code = isStatus ? (answer as Status)[STATUS] : 200;
  const body = isStatus ? (answer as Status).body : answer;
  const raw = isStatus ? (answer as Status).text : undefined;
  if (raw !== undefined) return new Response(raw, { status: code, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(body === undefined || body === null ? '' : JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });
};
