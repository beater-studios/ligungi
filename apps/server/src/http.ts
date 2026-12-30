// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { acceptedLang, ERROR_MESSAGES, HOLIDAY_ROOM_CLASS, type ErrorCode, type OfferedLanguage } from '@ligungi/protocol';
import type { NewSession, Session } from './auth.ts';
import type { TrustProxy } from './config.ts';
import { ERROR_STATUS } from './errors.ts';
import type { Player } from './games.ts';

export interface Context {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly params: Readonly<Record<string, string>>;
  readonly session: Session;
  readonly player: Player;
  readonly ip: string;
  /** The address as the limits per address count it (`limitKeyOf`). */
  readonly ipKey: string;
  body(): Promise<unknown>;
  setSession(session: NewSession): void;
}

export type Handler = (ctx: Context) => void | Promise<void>;

interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  readonly keys: string[];
  readonly handler: Handler;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  /** Extra fields for the client, sent beside the code (for example when a suspension ends). */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: ErrorCode, details: Readonly<Record<string, unknown>> = {}) {
    super(ERROR_MESSAGES[code]);
    this.status = ERROR_STATUS[code];
    this.code = code;
    this.details = details;
  }
}

/** A refusal for asking too often, with the seconds until it works again. */
export const tooManyAttempts = (waitMs: number): HttpError => new HttpError('tooManyAttempts', { retryAfter: Math.max(1, Math.ceil(waitMs / 1000)) });

export const sendError = (res: ServerResponse, code: ErrorCode, details: Readonly<Record<string, unknown>> = {}): void => {
  if (typeof details.retryAfter === 'number') res.setHeader('retry-after', String(details.retryAfter));
  sendJson(res, ERROR_STATUS[code], { ...details, error: ERROR_MESSAGES[code], code });
};

/** A whole number from the query string, kept within `min` and `max`; `fallback` when it is missing or not a number. */
export const intParam = (params: URLSearchParams, name: string, min: number, max: number, fallback: number): number =>
  Math.min(max, Math.max(min, Math.trunc(Number(params.get(name))) || fallback));

/** The address a request asks for, or null when it is not one: `//` would be read as a host. */
export const requestUrl = (target: string): URL | null => {
  if (target.startsWith('/')) return new URL(`http://localhost${target}`);
  return /^https?:\/\//i.test(target) && URL.canParse(target) ? new URL(target) : null;
};

/** Whether a path names one of Komugi's files, its network or its runtime, however it is encoded. */
export const isEngineFile = (pathname: string): boolean => normalize(safeDecode(pathname) ?? '').startsWith('/komugi/');

/** `decodeURIComponent` that returns null on malformed input instead of throwing. */
export const safeDecode = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

export class Router {
  readonly #routes: Route[] = [];

  add(method: string, path: string, handler: Handler): this {
    const keys: string[] = [];
    const source = path.replace(/:(\w+)/g, (_, key: string) => {
      keys.push(key);
      return '([^/]+)';
    });
    this.#routes.push({ method, pattern: new RegExp(`^${source}$`), keys, handler });
    return this;
  }

  match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | undefined {
    for (const route of this.#routes) {
      if (route.method !== method) continue;
      const found = route.pattern.exec(pathname);
      if (!found) continue;
      const params: Record<string, string> = {};
      for (const [i, key] of route.keys.entries()) {
        const value = safeDecode(found[i + 1]!);
        if (value === null) return undefined;
        params[key] = value;
      }
      return { handler: route.handler, params };
    }
    return undefined;
  }
}

export const sendJson = (res: ServerResponse, status: number, data: unknown): void => {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};

/** A temporary redirect that is never cached, for the sign-in steps that bounce between the site and another one. */
export const redirect = (res: ServerResponse, location: string): void => {
  res.writeHead(302, { location, 'cache-control': 'no-store' });
  res.end();
};

export const sendText = (res: ServerResponse, status: number, text: string, type = 'text/plain'): void => {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8` });
  res.end(text);
};

const BODY_LIMIT = 64 * 1024;
/** Up to this size, a body too large is read to its end before the refusal, which a sender still writing would miss. */
const DISCARD_LIMIT = 1024 * 1024;

export const readJson = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolvePromise, reject) => {
    let size = 0;
    let chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= BODY_LIMIT) {
        chunks.push(chunk);
        return;
      }
      chunks = [];
      // The refusal closes the connection of whoever goes on past this (see `createServer` in `app.ts`).
      if (size > DISCARD_LIMIT) reject(new HttpError('requestTooLarge'));
    });
    req.on('end', () => {
      if (size > BODY_LIMIT) return reject(new HttpError('requestTooLarge'));
      if (chunks.length === 0) return resolvePromise({});
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(new HttpError('invalidJson'));
      }
      // Every route reads the fields of an object, which `null` would make throw.
      if (typeof body !== 'object' || body === null || Array.isArray(body)) return reject(new HttpError('invalidJson'));
      resolvePromise(body);
    });
    req.on('error', reject);
  });

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** Files whose fixed name has no extension. */
const NAMED_MIME: Record<string, string> = {
  '/.well-known/windows-app-web-link': 'application/json',
};

const LANG_CODE = /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/;
const buildLangs = new Map<string, readonly OfferedLanguage[]>();

/** The tag of each language of the web build (pages/languages.json), by its code. */
const localesOf = (base: string): ReadonlyMap<string, string> => {
  try {
    const listed = JSON.parse(readFileSync(join(base, 'pages', 'languages.json'), 'utf8')) as ReadonlyArray<{ code: string; locale: string }>;
    return new Map(listed.map(({ code, locale }) => [code, locale]));
  } catch {
    return new Map();
  }
};

/** The languages the web build prerendered (one folder each under pages/); read once, since a new build restarts the server. */
const langsOf = (base: string): readonly OfferedLanguage[] => {
  let langs = buildLangs.get(base);
  if (!langs) {
    const locales = localesOf(base);
    try {
      langs = readdirSync(join(base, 'pages'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && LANG_CODE.test(entry.name))
        .map(({ name: code }) => ({ code, locale: locales.get(code) ?? code }));
    } catch {
      langs = [];
    }
    buildLangs.set(base, langs);
  }
  return langs;
};

/**
 * Language of a page request: `?lang=` fixes it; otherwise the first offered language of Accept-Language, as the
 * app does with the browser languages (English when none matches).
 */
const pageLang = (search: URLSearchParams, acceptLanguage: string | undefined, langs: readonly OfferedLanguage[]): { lang: string; fixed: boolean } => {
  const fixed = langs.find(({ code }) => code === search.get('lang'));
  if (fixed) return { lang: fixed.code, fixed: true };
  return { lang: acceptedLang(acceptLanguage, langs)?.code ?? 'en', fixed: false };
};

/**
 * Pages whose content depends on who is signed in. Their prerendered HTML is the signed-out page, which the app would
 * replace with a different layout for a player, moving everything on screen; a signed-in request gets the shell instead.
 */
const PERSONAL_PAGES: ReadonlySet<string> = new Set(['home']);

/**
 * HTML for an app route, prerendered by the web build (apps/web/scripts/prerender.ts): the public page in the
 * request language when there is one, else that language's shell, else the bare index.html (development builds).
 */
const pageFile = (base: string, pathname: string, lang: string, fixed: boolean, signedIn: boolean): string => {
  // A page or one level of subpage (/lessons/towers), in letters and hyphens only, so it never leaves the folder.
  const found = pathname === '/' ? 'home' : /^\/([a-z]+(?:\/[a-z][a-z-]*)?)$/.exec(pathname)?.[1];
  const slug = found && signedIn && PERSONAL_PAGES.has(found) ? undefined : found;
  const candidates = [...(slug ? [join(base, 'pages', lang, `${slug}${fixed ? '' : '.auto'}.html`)] : []), join(base, 'pages', lang, 'shell.html')];
  return candidates.find((file) => safeStat(file)?.isFile()) ?? join(base, 'index.html');
};

/** Serves the built web app; client-side routes get the prerendered HTML of their page and language. */
export const serveStatic = (
  root: string,
  url: URL,
  acceptLanguage: string | undefined,
  res: ServerResponse,
  headOnly = false,
  /** Asked only for a page route: whether the request comes from a signed-in session. */
  signedIn: () => boolean = () => false,
  /** The `If-None-Match` header: the version of the file the browser already has. */
  known?: string,
  /** Asked only for a page route: whether the site is dressed for the holidays, which takes some room under the header. */
  festive: () => boolean = () => false,
): boolean => {
  const { pathname } = url;
  const base = resolve(root);
  const decoded = safeDecode(pathname);
  if (decoded === null || decoded.includes('\0')) return false;
  const candidate = resolve(join(base, normalize(decoded)));
  if (candidate !== base && !candidate.startsWith(base + sep)) return false;
  // Prerendered pages are reached through their routes only, never as files (no duplicate URLs).
  if (candidate.startsWith(join(base, 'pages') + sep)) return false;
  let file = candidate;
  let stats = safeStat(file);
  const headers: Record<string, string> = {};
  let room = false;
  if (!stats?.isFile()) {
    if (extname(pathname)) return false;
    const { lang, fixed } = pageLang(url.searchParams, acceptLanguage, langsOf(base));
    const personal = pathname === '/' || PERSONAL_PAGES.has(pathname.slice(1));
    file = pageFile(base, pathname, lang, fixed, personal && signedIn());
    stats = safeStat(file);
    if (!stats?.isFile()) return false;
    headers['content-language'] = lang;
    const vary = [...(fixed ? [] : ['Accept-Language']), ...(personal ? ['Cookie'] : [])];
    if (vary.length) headers['vary'] = vary.join(', ');
    room = festive();
  }
  const etag = etagOf(`${relative(base, file)}${room ? '+holiday' : ''}`, stats);
  const shared = {
    etag,
    // Classified by the file served, not the address asked for: an encoded alias (/komugi/ort-1%2F..%2Fmodels.json)
    // must not get the policy of the directory it seems to name.
    'cache-control': cacheControl(`/${relative(base, candidate).split(sep).join('/')}`, file),
    ...headers,
  };
  if (known?.split(',').some((tag) => tag.trim() === etag)) {
    res.writeHead(304, shared).end();
    return true;
  }
  const page = room ? withHolidayRoom(readFileSync(file)) : null;
  res.writeHead(200, {
    'content-type': NAMED_MIME[pathname] ?? MIME[extname(file)] ?? 'application/octet-stream',
    'content-length': page?.length ?? stats.size,
    ...shared,
  });
  if (headOnly) res.end();
  else if (page) res.end(page);
  // Unlike `pipe`, closes the file when the client leaves before the end.
  else pipeline(createReadStream(file), res, () => {});
  return true;
};

const withHolidayRoom = (page: Buffer): Buffer => Buffer.from(page.toString('utf8').replace('<html ', `<html class="${HOLIDAY_ROOM_CLASS}" `));

/**
 * The version of a file. Its path counts too: one address serves the page of each language, and two of them may have the
 * same size and the same time. Weak, since a proxy may compress what it covers.
 */
const etagOf = (path: string, { size, mtimeMs }: { readonly size: number; readonly mtimeMs: number }): string =>
  `W/"${createHash('sha256').update(`${path}\0${size}\0${mtimeMs}`).digest('base64url').slice(0, 22)}"`;

/**
 * Build output under /assets/ has content-hashed names, so it can be cached for a year. The HTML must always be
 * revalidated so a deploy shows up at once. Anything else keeps a fixed name (the favicon), so it gets a week.
 */
const cacheControl = (pathname: string, file: string): string => {
  // First, whatever the path: a path with no extension that names no file gets the app shell, under /assets/ as well.
  // no-transform: CDNs must not rewrite the page (Cloudflare would inject its analytics beacon before consent).
  if (extname(file) === '.html') return 'no-cache, no-transform';
  if (pathname.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  // Komugi engine files (scripts/komugi-assets.sh): the runtime sits in a versioned ort-<version>/ directory and the
  // model's name ends with its hash (komugi-c6-s580800-c4970e1e.onnx), so both can be cached for a year. The JSON files
  // keep their names across releases (a card is named after its model, not its own content), so they must revalidate.
  if (pathname.startsWith('/komugi/')) {
    if (/^\/komugi\/ort-\d[^/]*\/[^/]+\.(?:mjs|wasm)$/.test(pathname)) return 'public, max-age=31536000, immutable';
    if (/^\/komugi\/[^/]+-[0-9a-f]{8,}\.onnx$/.test(pathname)) return 'public, max-age=31536000, immutable';
    if (['.json', '.onnx'].includes(extname(file))) return 'no-cache';
  }
  // The service worker has a fixed name and changes with a deploy; a cached copy would keep the old one installed.
  if (pathname === '/sw.js') return 'no-cache';
  // Generated on every build under fixed names, so a deploy must show up within a day.
  if (['.txt', '.xml', '.webmanifest'].includes(extname(file))) return 'public, max-age=86400';
  if (pathname in NAMED_MIME) return 'public, max-age=86400';
  return 'public, max-age=604800, stale-while-revalidate=2592000';
};

const safeStat = (path: string) => {
  try {
    return statSync(path);
  } catch {
    return undefined;
  }
};

/**
 * The key that stands for the client address of every request from Discord's Activity proxy: it is a Cloudflare Worker
 * of `discordsays.com`, so Cloudflare gives all its requests the same address, its Workers' one, and the player's is
 * never sent. Its rate limits are shared by everyone playing inside Discord, so they are larger.
 */
export const DISCORD_PROXY = 'discord-proxy';
/** The address Cloudflare gives every request a Worker makes (`CF-Connecting-IP`). */
const WORKERS_ADDRESS = '2a06:98c0:3600:';

/** Client IP according to the configured proxy trust (see `TrustProxy`). */
export const clientIp = (req: IncomingMessage, trust: TrustProxy): string => {
  const direct = req.socket.remoteAddress ?? '';
  const header = (name: string) => {
    const value = req.headers[name];
    return (Array.isArray(value) ? value.join(',') : value)?.trim() || null;
  };
  if (trust === 'cloudflare') {
    const ip = header('cf-connecting-ip');
    // Cloudflare sets both headers itself, so a client cannot pass for Discord's proxy.
    if (header('cf-worker') === 'discordsays.com' && ip?.startsWith(WORKERS_ADDRESS)) return DISCORD_PROXY;
    return ip ?? direct;
  }
  if (trust === 'proxy') return header('x-forwarded-for')?.split(',').at(-1)?.trim() || direct;
  return direct;
};

/** Two limits on the same key, say per hour and per day: both must allow, and an allowed attempt counts in both. */
export class LayeredLimiter {
  readonly #limiters: readonly RateLimiter[];

  constructor(...limiters: RateLimiter[]) {
    this.#limiters = limiters;
  }

  allow(key: string): boolean {
    if (this.#limiters.some((limiter) => limiter.blocked(key))) return false;
    return this.#limiters.map((limiter) => limiter.allow(key)).every(Boolean);
  }

  /** How long until every window that is full has ended. */
  wait(key: string): number {
    return Math.max(0, ...this.#limiters.filter((limiter) => limiter.blocked(key)).map((limiter) => limiter.wait(key)));
  }

  /** Counts a hit in every window, refusing the request past one of them with how long to wait. */
  require(key: string): void {
    if (!this.allow(key)) throw tooManyAttempts(this.wait(key));
  }
}

/** Fixed-window counter per key. Expired windows are dropped so memory stays bounded. */
export class RateLimiter {
  readonly #hits = new Map<string, { count: number; reset: number }>();
  #nextSweep = 0;

  readonly limit: number;
  readonly windowMs: number;
  readonly now: () => number;
  /** Larger limits for keys many people share (`DISCORD_PROXY`). */
  readonly shared: Readonly<Record<string, number>>;

  constructor(limit: number, windowMs: number, now: () => number, shared: Readonly<Record<string, number>> = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.shared = shared;
  }

  #limitOf(key: string): number {
    // Own keys only: a key such as a username "constructor" must not read the object's prototype.
    return Object.hasOwn(this.shared, key) ? this.shared[key]! : this.limit;
  }

  allow(key: string): boolean {
    const now = this.now();
    this.#sweep(now);
    const entry = this.#hits.get(key);
    if (!entry || entry.reset <= now) {
      this.#hits.set(key, { count: 1, reset: now + this.windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= this.#limitOf(key);
  }

  /** How long the key has to wait, in milliseconds, until its window ends. */
  wait(key: string): number {
    return Math.max(0, (this.#hits.get(key)?.reset ?? 0) - this.now());
  }

  /**
   * Counts a hit, refusing the request past the limit with how long to wait: for the windows longer than the minute the
   * plain message speaks of.
   */
  require(key: string): void {
    if (!this.allow(key)) throw tooManyAttempts(this.wait(key));
  }

  /** Takes back a hit counted before knowing it should not count (a password that turned out right). */
  refund(key: string): void {
    const entry = this.#hits.get(key);
    if (entry && entry.reset > this.now() && entry.count > 0) entry.count--;
  }

  /** Whether the key is over the limit, without counting a new hit. */
  blocked(key: string): boolean {
    const entry = this.#hits.get(key);
    return Boolean(entry && entry.reset > this.now() && entry.count >= this.#limitOf(key));
  }

  get size(): number {
    return this.#hits.size;
  }

  #sweep(now: number): void {
    if (now < this.#nextSweep) return;
    this.#nextSweep = now + this.windowMs;
    for (const [key, entry] of this.#hits) if (entry.reset <= now) this.#hits.delete(key);
  }
}
