// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { DISCORD_INVITE } from '@ligungi/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { hashPassword, needsRehash, verifyPassword } from '../src/auth.ts';
import { DISCORD_PROXY, HttpError, RateLimiter, clientIp } from '../src/http.ts';
import { LOGIN_FAILURES, LoginGuard } from '../src/login-guard.ts';
import { SOCKETS_PER_SESSION, SOCKET_MESSAGES } from '../src/limits.ts';
import { limitKeyOf } from '../src/networks.ts';
import { Client, casual, signup, startServer, type TestServer, register } from './helpers.ts';

let server: TestServer | undefined;
const dirs: string[] = [];
afterEach(async () => {
  await server?.close();
  server = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const MALFORMED = '%E0%A4%A';

const raw = (path: string, headers: Record<string, string> = {}, method = 'GET', body?: string) =>
  fetch(server!.base + path, { method, headers, ...(body === undefined ? {} : { body }) });

const alive = async () => (await raw('/api/lobby')).status === 200;

const login = (headers: Record<string, string>, username: string, password: string) =>
  raw('/api/login', { 'content-type': 'application/json', ...headers }, 'POST', JSON.stringify({ username, password }));

const handshake = (cookie: string) =>
  new Promise<{ status: number; socket: Duplex | null; head: Buffer }>((resolve, reject) => {
    const { hostname, port } = new URL(server!.base);
    const req = httpRequest({
      hostname,
      port,
      path: '/ws',
      headers: {
        cookie,
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': randomBytes(16).toString('base64'),
      },
    });
    req.on('response', (res: IncomingMessage) => resolve({ status: res.statusCode ?? 0, socket: null, head: Buffer.alloc(0) }));
    req.on('upgrade', (res: IncomingMessage, socket, head) => resolve({ status: res.statusCode ?? 0, socket, head }));
    req.on('error', reject);
    req.end();
  });

const upgrade = async (cookie: string) => {
  const { status, socket } = await handshake(cookie);
  socket?.destroy();
  return status;
};

/** The status code of the close frame among the frames a server sent (never masked, each under 64 KiB), once it is there. */
const closeCode = (data: Buffer): number | null => {
  for (let at = 0; at + 4 <= data.length;) {
    const short = data[at + 1]! & 0x7f;
    const header = short === 126 ? 4 : 2;
    if ((data[at]! & 0x0f) === 8) return data.readUInt16BE(at + header);
    at += header + (short === 126 ? data.readUInt16BE(at + 2) : short);
  }
  return null;
};

describe('malformed input', () => {
  it('answers instead of crashing on malformed percent-encoding in paths, params and cookies', async () => {
    const staticDir = mkdtempSync(join(tmpdir(), 'ligungi-static-'));
    dirs.push(staticDir);
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html>');
    server = await startServer({ staticDir });

    expect((await raw(`/api/users/${MALFORMED}`)).status).toBe(404);
    expect((await raw(`/${MALFORMED}`)).status).toBe(404);
    expect((await raw(`/assets/${MALFORMED}.js`)).status).toBe(404);
    expect((await raw('/assets/a%00b.js')).status).toBe(404);
    expect((await raw('/%2e%2e/%2e%2e/etc/passwd')).status).toBe(200);
    const me = await raw('/api/me', { cookie: `sid=${MALFORMED}` });
    expect(me.status).toBe(200);
    expect(me.headers.get('set-cookie')).toMatch(/^sid=/);
    expect(await upgrade(`sid=${MALFORMED}`)).toBe(401);
    expect(await alive()).toBe(true);
  });
});

describe('client IP', () => {
  const req = (headers: Record<string, string>) => ({ headers, socket: { remoteAddress: '203.0.113.9' } }) as unknown as IncomingMessage;
  const spoofed = { 'x-forwarded-for': '1.1.1.1, 198.51.100.7', 'cf-connecting-ip': '192.0.2.44' };

  it('ignores forwarding headers unless a proxy is trusted', () => {
    expect(clientIp(req(spoofed), 'none')).toBe('203.0.113.9');
    expect(clientIp(req(spoofed), 'cloudflare')).toBe('192.0.2.44');
    expect(clientIp(req({}), 'cloudflare')).toBe('203.0.113.9');
    expect(clientIp(req(spoofed), 'proxy')).toBe('198.51.100.7');
    expect(clientIp(req({}), 'proxy')).toBe('203.0.113.9');
  });

  it("puts every request from Discord's Activity proxy under one key with larger limits", () => {
    const worker = { 'cf-connecting-ip': '2a06:98c0:3600::103' };
    expect(clientIp(req({ ...worker, 'cf-worker': 'discordsays.com' }), 'cloudflare')).toBe(DISCORD_PROXY);
    // Another Worker, or a client sending the header itself, keeps its own address.
    expect(clientIp(req({ ...worker, 'cf-worker': 'someone.workers.dev' }), 'cloudflare')).toBe('2a06:98c0:3600::103');
    expect(clientIp(req({ 'cf-connecting-ip': '192.0.2.44', 'cf-worker': 'discordsays.com' }), 'cloudflare')).toBe('192.0.2.44');
    expect(clientIp(req({ ...worker, 'cf-worker': 'discordsays.com' }), 'none')).toBe('203.0.113.9');

    const limiter = new RateLimiter(2, 60_000, () => 0, { [DISCORD_PROXY]: 4 });
    expect([1, 2, 3].map(() => limiter.allow('192.0.2.44'))).toEqual([true, true, false]);
    expect([1, 2, 3, 4, 5].map(() => limiter.allow(DISCORD_PROXY))).toEqual([true, true, true, true, false]);
    expect(limiter.blocked(DISCORD_PROXY)).toBe(true);
    // Keys come from usernames too: one named like a property of every object keeps the normal limit.
    for (const key of ['constructor', '__proto__', 'tostring']) {
      expect([1, 2, 3].map(() => limiter.allow(key))).toEqual([true, true, false]);
      expect(limiter.blocked(key)).toBe(true);
    }
  });

  it('does not let a forged X-Forwarded-For bypass the login limit', async () => {
    server = await startServer();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await login({ 'x-forwarded-for': `10.0.0.${i}` }, 'nobody', 'x')).status);
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('keys the limit on CF-Connecting-IP behind Cloudflare', async () => {
    server = await startServer({ trustProxy: 'cloudflare' });
    for (let i = 0; i < 10; i++) await login({ 'cf-connecting-ip': '192.0.2.1' }, 'nobody', 'x');
    expect((await login({ 'cf-connecting-ip': '192.0.2.1' }, 'nobody', 'x')).status).toBe(429);
    expect((await login({ 'cf-connecting-ip': '192.0.2.2' }, 'nobody', 'x')).status).toBe(401);
  });

  it('counts every address of an IPv6 /64 as one client', async () => {
    server = await startServer({ trustProxy: 'cloudflare' });
    for (let i = 0; i < 10; i++) expect((await login({ 'cf-connecting-ip': `2001:db8:1:2::${i}` }, 'nobody', 'x')).status).toBe(401);
    expect((await login({ 'cf-connecting-ip': '2001:db8:1:2:ffff::1' }, 'nobody', 'x')).status).toBe(429);
    expect((await login({ 'cf-connecting-ip': '2001:db8:1:3::1' }, 'nobody', 'x')).status).toBe(401);
    expect(['192.0.2.1', '::ffff:192.0.2.1', DISCORD_PROXY].map(limitKeyOf)).toEqual(['v4:192.0.2.1', 'v4:192.0.2.1', DISCORD_PROXY]);
  });

  it('limits the searches of a client that sends no cookie by its address', async () => {
    server = await startServer({ trustProxy: 'cloudflare', now: () => 1_000_000 });
    const search = (ip: string) => fetch(`${server!.base}/api/games/search?movesMin=300`, { headers: { 'cf-connecting-ip': ip } }).then((res) => res.status);
    for (let i = 0; i < 30; i++) expect(await search('192.0.2.1')).toBe(200);
    expect(await search('192.0.2.1')).toBe(429);
    expect(await search('192.0.2.2')).toBe(200);
  });

  it('limits the searches and the writes of an address however many sessions it opens', async () => {
    let now = 1_000_000;
    server = await startServer({ now: () => now });
    const clients = Array.from({ length: 5 }, () => new Client(server!.base));
    const statuses: number[] = [];
    for (const one of clients) {
      await one.request('GET', '/api/me');
      for (let i = 0; i < 25; i++) statuses.push((await one.request('GET', '/api/games/search')).status);
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(120);
    now += 61_000;
    const writes: number[] = [];
    for (let i = 0; i < 601; i++) writes.push((await clients[i % 5]!.request('POST', '/api/logout')).status);
    expect(writes.findIndex((status) => status === 429)).toBe(600);
  });

  it('holds failed logins per username from each IP, without keeping the owner out, and from all of them together', async () => {
    const clock = { now: Date.now() };
    server = await startServer({ trustProxy: 'proxy', now: () => clock.now });
    const owner = new Client(server.base);
    expect((await register(owner, 'Target', { password: 'correct-horse', birthDate: '1990-01-01' })).status).toBe(200);
    clock.now += 60_000;
    const guess = (ip: string, password = 'wrong-guess', name = 'target') => login({ 'x-forwarded-for': ip }, name, password);
    for (let i = 0; i < 20; i++) {
      if (i === 10) clock.now += 60_000;
      expect((await guess('10.1.0.1')).status).toBe(401);
    }
    clock.now += 60_000;
    const held = await guess('10.1.0.1', 'correct-horse', 'TARGET');
    expect([held.status, held.headers.get('retry-after')]).toEqual([429, String(13 * 60)]);
    expect((await guess('10.1.0.2', 'correct-horse')).status).toBe(200);

    // The account page counts with the form: an open session gives no more guesses.
    const change = () => owner.request<{ code: string; retryAfter?: number }>('POST', '/api/account/password', { current: 'wrong', next: 'segredo456' });
    owner.headers = { 'x-forwarded-for': '10.1.0.3' };
    for (let i = 0; i < 20; i++) {
      if (i === 10) clock.now += 60_000;
      expect((await change()).data.code).toBe('wrongPassword');
    }
    clock.now += 60_000;
    expect((await change()).data).toMatchObject({ code: 'tooManyAttempts', retryAfter: 13 * 60 });
    // Slow by design: each guess is an scrypt derivation.
  }, 60_000);

  it('counts tries at an account from every address in one total, and gives back the right ones', () => {
    let now = 0;
    const guard = new LoginGuard(() => now);
    for (let i = 0; i < LOGIN_FAILURES.total; i++) guard.attempt('Gon', `ip-${i}`);
    expect(() => guard.attempt('gon', 'fresh')).toThrow(HttpError);
    guard.attempt('Killua', 'fresh');
    now += 15 * 60_000;
    for (let i = 0; i < 500; i++) guard.attempt('gon', 'home')();
    guard.attempt('gon', 'home');
  });

  it('counts failed logins sent together, never the right password, and nothing for a name no account can have', async () => {
    server = await startServer({ trustProxy: 'cloudflare' });
    await register(new Client(server.base), 'Kurapika', { password: 'segredo123', birthDate: '1990-01-01' });
    const from = (i: number, name: string, password: string) => login({ 'cf-connecting-ip': `192.0.2.${i}` }, name, password);
    const long = 'x'.repeat(60_000);
    for (let i = 0; i < 21; i++) expect((await from(1 + i, long, 'x')).status).toBe(401);
    for (let i = 0; i < 25; i++) expect((await from(50 + i, 'Kurapika', 'segredo123')).status).toBe(200);
    // One address: its own 10 a minute first.
    const together = await Promise.all(Array.from({ length: 12 }, () => from(100, 'kurapika', 'wrong')));
    expect(together.filter((res) => res.status === 401)).toHaveLength(10);
    expect(together.filter((res) => res.status === 429)).toHaveLength(2);
  }, 20_000);

  it('drops expired rate limit windows', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    for (let i = 0; i < 50; i++) limiter.allow(`ip-${i}`);
    expect(limiter.size).toBe(50);
    now = 1500;
    limiter.allow('fresh');
    expect(limiter.size).toBe(1);
  });
});

describe('sessions', () => {
  const count = () => (server!.app.db.prepare('select count(*) as n from sessions').get() as { n: number }).n;

  it('only stores sessions for writes and the bootstrap request', async () => {
    server = await startServer();
    for (const path of ['/api/lobby', '/api/tv', '/api/leaderboard', '/api/users/nobody']) {
      expect((await raw(path)).headers.get('set-cookie')).toBeNull();
    }
    expect(count()).toBe(0);
    expect((await raw('/api/me')).headers.get('set-cookie')).toMatch(/^sid=/);
    expect((await raw('/api/logout', { 'content-type': 'application/json' }, 'POST', '{}')).headers.get('set-cookie')).toMatch(/^sid=/);
    expect(count()).toBe(2);
  });

  it('uses the __Host- cookie over HTTPS and moves a session from the old cookie without signing anyone out', async () => {
    server = await startServer({ secureCookies: true });
    const fresh = (await raw('/api/me')).headers.getSetCookie();
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatch(/^__Host-sid=[^;]+; Path=\/; .*Secure/);
    expect(fresh[0]).not.toMatch(/Domain=/i);
    const id = fresh[0]!.split(';')[0]!.split('=')[1]!;

    const moved = (await raw('/api/me', { cookie: `sid=${id}` })).headers.getSetCookie();
    expect(moved).toEqual([expect.stringMatching(new RegExp(`^__Host-sid=${id};`)), expect.stringMatching(/^sid=; Path=\/; Max-Age=0;.*Secure/)]);
    expect((await raw('/api/me', { cookie: `__Host-sid=${id}` })).headers.getSetCookie()).toEqual([]);
    expect(count()).toBe(1);
  });

  it('limits new sessions per IP', async () => {
    server = await startServer();
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await raw('/api/me')).status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(30);
    expect(statuses.slice(30)).toEqual([429, 429]);
  });

  it('expires inactive sessions: anonymous after 30 days, signed in after a year', async () => {
    let now = Date.UTC(2026, 0, 1);
    server = await startServer({ now: () => now });
    const anon = new Client(server.base);
    const user = new Client(server.base);
    await anon.request('GET', '/api/me');
    await register(user, 'Sleeper', { password: 'segredo123', birthDate: '1990-01-01' });
    now += 31 * 86_400_000;
    expect((await anon.request<{ user: unknown }>('GET', '/api/me')).data.user).toBeNull();
    expect((await user.request<{ user: { name: string } }>('GET', '/api/me')).data.user?.name).toBe('Sleeper');
    now += 366 * 86_400_000;
    expect((await user.request<{ user: unknown }>('GET', '/api/me')).data.user).toBeNull();
  });
});

describe('passwords', () => {
  it('hashes with the current scrypt parameters and still verifies the original format', async () => {
    const hash = await hashPassword('segredo123');
    expect(hash).toMatch(/^scrypt\$16384:8:5\$/);
    expect(await verifyPassword('segredo123', hash)).toBe(true);
    expect(await verifyPassword('segredo124', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);

    const salt = randomBytes(16);
    const legacy = `scrypt$16384$${salt.toString('base64')}$${scryptSync('segredo123', salt, 32, { N: 16384 }).toString('base64')}`;
    expect(await verifyPassword('segredo123', legacy)).toBe(true);
    expect(needsRehash(legacy)).toBe(true);
    expect(await verifyPassword('x', 'scrypt$999999999$c2FsdA==$a2V5')).toBe(false);
  });

  it('upgrades an old hash on the next successful login', async () => {
    server = await startServer();
    const c = new Client(server.base);
    await register(c, 'Veteran', { password: 'segredo123', birthDate: '1990-01-01' });
    const salt = randomBytes(16);
    const legacy = `scrypt$16384$${salt.toString('base64')}$${scryptSync('segredo123', salt, 32, { N: 16384 }).toString('base64')}`;
    server.app.db.prepare('update users set password_hash = ? where username = ?').run(legacy, 'Veteran');
    expect((await c.request('POST', '/api/login', { username: 'veteran', password: 'segredo123' })).status).toBe(200);
    const stored = server.app.db.prepare('select password_hash from users where username = ?').get('Veteran') as { password_hash: string };
    expect(stored.password_hash).toMatch(/^scrypt\$16384:8:5\$/);
  });
});

describe('static files', () => {
  it('caches hashed assets for a year, revalidates the HTML and serves audio with its type', async () => {
    const staticDir = mkdtempSync(join(tmpdir(), 'ligungi-static-'));
    dirs.push(staticDir);
    mkdirSync(join(staticDir, 'assets'));
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html>');
    writeFileSync(join(staticDir, 'favicon.svg'), '<svg/>');
    writeFileSync(join(staticDir, 'sw.js'), 'x');
    writeFileSync(join(staticDir, 'shot.webp'), 'x');
    writeFileSync(join(staticDir, 'preview.gif'), 'x');
    writeFileSync(join(staticDir, 'keyart.jpg'), 'x');
    mkdirSync(join(staticDir, '.well-known'));
    writeFileSync(join(staticDir, '.well-known', 'windows-app-web-link'), '[]');
    writeFileSync(join(staticDir, '.well-known', 'security.txt'), 'Contact: x');
    writeFileSync(join(staticDir, 'assets', 'Move-abc123.ogg'), 'x');
    writeFileSync(join(staticDir, 'assets', 'index-abc123.js'), 'x');
    server = await startServer({ staticDir });
    const head = async (path: string) => {
      const res = await raw(path);
      return [res.headers.get('cache-control'), res.headers.get('content-type')];
    };
    expect(await head('/assets/index-abc123.js')).toEqual(['public, max-age=31536000, immutable', 'text/javascript; charset=utf-8']);
    expect(await head('/assets/Move-abc123.ogg')).toEqual(['public, max-age=31536000, immutable', 'audio/ogg']);
    expect((await head('/'))[0]).toBe('no-cache, no-transform');
    expect((await head('/ranking'))[0]).toBe('no-cache, no-transform');
    expect((await head('/favicon.svg'))[0]).toBe('public, max-age=604800, stale-while-revalidate=2592000');
    expect(await head('/sw.js')).toEqual(['no-cache', 'text/javascript; charset=utf-8']);
    expect((await head('/shot.webp'))[1]).toBe('image/webp');
    expect((await head('/preview.gif'))[1]).toBe('image/gif');
    expect((await head('/keyart.jpg'))[1]).toBe('image/jpeg');
    expect(await head('/.well-known/windows-app-web-link')).toEqual(['public, max-age=86400', 'application/json']);
    expect((await head('/.well-known/security.txt'))[1]).toBe('text/plain; charset=utf-8');
  });

  it('serves the Komugi engine files with their types', async () => {
    const staticDir = mkdtempSync(join(tmpdir(), 'ligungi-static-'));
    dirs.push(staticDir);
    // The layout scripts/komugi-assets.sh writes.
    mkdirSync(join(staticDir, 'komugi', 'ort-1.31.1'), { recursive: true });
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html>');
    writeFileSync(join(staticDir, 'komugi', 'ort-1.31.1', 'ort-wasm-simd-threaded.wasm'), 'x');
    writeFileSync(join(staticDir, 'komugi', 'ort-1.31.1', 'ort-wasm-simd-threaded.mjs'), 'x');
    writeFileSync(join(staticDir, 'komugi', 'komugi-c6-s1-0123abcd.onnx'), 'x');
    writeFileSync(join(staticDir, 'komugi', 'unhashed.onnx'), 'x');
    for (const name of ['komugi-c6-s1-0123abcd.card.json', 'models.json', 'ort-assets.json']) writeFileSync(join(staticDir, 'komugi', name), '{}');
    server = await startServer({ staticDir });
    const type = async (path: string) => (await raw(path)).headers.get('content-type');
    expect(await type('/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm')).toBe('application/wasm');
    expect(await type('/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs')).toBe('text/javascript; charset=utf-8');
    expect(await type('/komugi/komugi-c6-s1-0123abcd.onnx')).toBe('application/octet-stream');
    for (const name of ['komugi-c6-s1-0123abcd.card.json', 'models.json', 'ort-assets.json']) expect(await type(`/komugi/${name}`)).toBe('application/json');
    const cache = async (path: string) => (await raw(path)).headers.get('cache-control');
    expect(await cache('/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm')).toBe('public, max-age=31536000, immutable');
    expect(await cache('/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs')).toBe('public, max-age=31536000, immutable');
    // The model's name ends with its hash; a model named otherwise keeps revalidating.
    expect(await cache('/komugi/komugi-c6-s1-0123abcd.onnx')).toBe('public, max-age=31536000, immutable');
    expect(await cache('/komugi/unhashed.onnx')).toBe('no-cache');
    for (const name of ['komugi-c6-s1-0123abcd.card.json', 'models.json', 'ort-assets.json']) expect(await cache(`/komugi/${name}`)).toBe('no-cache');
    expect((await raw('/komugi/absent.json')).status).toBe(404);
    // An encoded alias is classified by the file it serves, not by the directory it seems to name.
    expect(await cache('/komugi/ort-1.31.1/..%2Fmodels.json')).toBe('no-cache');
    expect(await cache('/assets/..%2Fkomugi/models.json')).toBe('no-cache');
    // A path with no extension that names no file gets the app shell, which revalidates as every page does, even
    // under the directories whose files are cached for a year.
    for (const path of ['/komugi/ort-1.31.1/missing', '/assets/missing']) {
      const response = await raw(path);
      expect(response.headers.get('content-type'), path).toMatch(/^text\/html/);
      expect(response.headers.get('cache-control'), path).toBe('no-cache, no-transform');
    }
  });
});

describe('prerendered pages', () => {
  const site = (langs = ['pt', 'en', 'es']) => {
    const staticDir = mkdtempSync(join(tmpdir(), 'ligungi-static-'));
    dirs.push(staticDir);
    writeFileSync(join(staticDir, 'index.html'), 'bare');
    writeFileSync(join(staticDir, 'sitemap.xml'), '<urlset/>');
    for (const lang of langs) {
      mkdirSync(join(staticDir, 'pages', lang), { recursive: true });
      for (const slug of ['home', 'faq']) {
        writeFileSync(join(staticDir, 'pages', lang, `${slug}.html`), `${slug} ${lang} fixed`);
        writeFileSync(join(staticDir, 'pages', lang, `${slug}.auto.html`), `${slug} ${lang} auto`);
      }
      writeFileSync(join(staticDir, 'pages', lang, 'shell.html'), `shell ${lang}`);
      mkdirSync(join(staticDir, 'pages', lang, 'lessons'));
      writeFileSync(join(staticDir, 'pages', lang, 'lessons', 'towers.html'), `towers ${lang} fixed`);
      writeFileSync(join(staticDir, 'pages', lang, 'lessons', 'towers.auto.html'), `towers ${lang} auto`);
    }
    return staticDir;
  };
  const get = async (path: string, acceptLanguage?: string) => {
    const res = await raw(path, acceptLanguage ? { 'accept-language': acceptLanguage } : {});
    return { status: res.status, text: await res.text(), vary: res.headers.get('vary'), lang: res.headers.get('content-language') };
  };

  it('serves each public page in the language of ?lang= or of the browser', async () => {
    server = await startServer({ staticDir: site() });
    expect(await get('/faq?lang=es', 'pt-BR')).toEqual({ status: 200, text: 'faq es fixed', vary: null, lang: 'es' });
    expect(await get('/faq', 'pt-BR,pt;q=0.9,en;q=0.8')).toMatchObject({ text: 'faq pt auto', vary: 'Accept-Language', lang: 'pt' });
    expect((await get('/', 'fr-FR, es;q=0.5, en;q=0.7')).text).toBe('home en auto');
    expect((await get('/', 'de')).text).toBe('home en auto');
    expect((await get('/faq?lang=xx')).text).toBe('faq en auto');
  });

  it('redirects the short links, with or without a build', async () => {
    server = await startServer({ staticDir: site() });
    const get = (path: string) => fetch(server!.base + path, { redirect: 'manual' });
    const res = await get('/discord');
    expect([res.status, res.headers.get('location'), res.headers.get('cache-control')]).toEqual([302, DISCORD_INVITE, 'no-store']);
    expect((await get('/discord/extra')).status).not.toBe(302);
    expect((await get('/constructor')).status).not.toBe(302);
  });

  it('offers the languages the build prerendered', async () => {
    server = await startServer({ staticDir: site(['pt', 'en', 'es', 'fr']) });
    expect(await get('/', 'fr-FR, es;q=0.5, en;q=0.7')).toMatchObject({ text: 'home fr auto', lang: 'fr' });
    expect((await get('/faq?lang=fr')).text).toBe('faq fr fixed');
    expect((await get('/faq?lang=de', 'de, *;q=0.5')).text).toBe('faq en auto');
  });

  it('serves the prerendered subpages, and the shell for subpages that were not prerendered', async () => {
    server = await startServer({ staticDir: site() });
    expect(await get('/lessons/towers?lang=es')).toMatchObject({ text: 'towers es fixed', lang: 'es' });
    expect(await get('/lessons/towers', 'pt-BR')).toMatchObject({ text: 'towers pt auto', vary: 'Accept-Language' });
    expect((await get('/lessons/towers/2', 'es')).text).toBe('shell es');
    expect((await get('/lessons/nothing?lang=pt')).text).toBe('shell pt');
    expect((await get('/lessons/..%2Ffaq?lang=pt')).text).not.toContain('faq');
  });

  it('gives a signed-in player the shell of the home page, whose prerendered HTML is the signed-out one', async () => {
    server = await startServer({ staticDir: site() });
    const player = new Client(server.base);
    await signup(player, 'Gon');
    const page = async (path: string, cookie: string) => {
      const res = await raw(path, { 'accept-language': 'pt-BR', cookie });
      return { text: await res.text(), vary: res.headers.get('vary') };
    };
    expect(await page('/', player.cookie)).toEqual({ text: 'shell pt', vary: 'Accept-Language, Cookie' });
    expect(await page('/', '')).toEqual({ text: 'home pt auto', vary: 'Accept-Language, Cookie' });
    expect((await page('/?lang=es', player.cookie)).text).toBe('shell es');
    // Pages that are the same for everyone keep their prerendered HTML.
    expect(await page('/faq', player.cookie)).toEqual({ text: 'faq pt auto', vary: 'Accept-Language' });
    // A session that is not signed in, or not known, gets the page.
    expect((await page('/', 'sid=unknown')).text).toBe('home pt auto');
  });

  it('gives other routes the shell of their language and hides the page files', async () => {
    server = await startServer({ staticDir: site() });
    expect((await get('/@/someone', 'es')).text).toBe('shell es');
    expect((await get('/abcd1234?lang=pt')).text).toBe('shell pt');
    expect((await get('/pages/en/faq.html')).status).toBe(404);
    expect((await get('//pages/en/faq.html')).status).toBe(404);
    expect((await get('/sitemap.xml')).text).toBe('<urlset/>');
    expect((await raw('/sitemap.xml')).headers.get('cache-control')).toBe('public, max-age=86400');
  });
});

describe('version', () => {
  it('reports the project version and the build commit', async () => {
    server = await startServer();
    const data = (await (await raw('/api/version')).json()) as { version: string; commit: string };
    expect(data.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof data.commit).toBe('string');
  });
});

describe('headers', () => {
  it('sends a CSP that only allows connections to the same origin', async () => {
    server = await startServer();
    const csp = (await raw('/')).headers.get('content-security-policy') ?? '';
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    // Style attributes stay allowed, but no <style> element, the way injected CSS would come in.
    expect(csp).toContain("style-src-elem 'self';");
    expect(csp).not.toContain('cloudflareinsights');
  });

  it('lets only the Komugi worker and its runtime compile WebAssembly, never JavaScript eval', async () => {
    server = await startServer();
    const policy = async (path: string) => (await raw(path)).headers.get('content-security-policy') ?? '';
    const directive = (csp: string, name: string) => csp.split('; ').find((entry) => entry.startsWith(`${name} `));
    const strict = [
      '/',
      '/computer',
      '/assets/index-abc123.js',
      '/assets/bot.worker-abc123.js',
      '/assets/engine.worker-abc123.css',
      '/komugi/models.json',
      '/komugi/komugi-c6-s1-0123abcd.onnx',
      '/komugi/ort-1.31.1/ort-wasm-simd-threaded.wasm',
    ];
    // Written like a runtime module, but naming another file once decoded (the server decodes the path to find the file).
    strict.push('/komugi/ort-1.31.1/..%2F..%2Fassets%2Findex-abc123.mjs', '/komugi/ort-1%2F..%2F..%2Fassets/index-abc123.mjs');
    for (const path of strict) {
      const csp = await policy(path);
      expect(directive(csp, 'script-src'), path).toBe("script-src 'self'");
      expect(directive(csp, 'connect-src'), path).toBe("connect-src 'self'");
    }
    for (const path of ['/assets/engine.worker-Cn1QBYzH.js', '/assets/engine.worker-a_b-c.js', '/komugi/ort-1.31.1/ort-wasm-simd-threaded.mjs']) {
      const csp = await policy(path);
      expect(directive(csp, 'script-src'), path).toBe("script-src 'self' 'wasm-unsafe-eval'");
      // The page hands the worker the model as bytes: no blob: URL to read.
      expect(directive(csp, 'connect-src'), path).toBe("connect-src 'self'");
      expect(csp, path).not.toContain("'unsafe-eval'");
      expect(csp, path).toContain("frame-ancestors 'none'");
    }
  });

  it('denies unused browser features and framing, and forbids <base>, on every page', async () => {
    server = await startServer();
    const headers = (await raw('/')).headers;
    expect(headers.get('permissions-policy')).toContain('camera=()');
    expect(headers.get('permissions-policy')).toContain('microphone=()');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('content-security-policy')).toContain("base-uri 'none'");
    // Over plain HTTP (development) there is no HSTS and nothing is upgraded to an HTTPS that is not there.
    expect(headers.get('strict-transport-security')).toBeNull();
    expect(headers.get('content-security-policy')).not.toContain('upgrade-insecure-requests');
  });

  it('pins HTTPS with HSTS and upgrades requests when served over HTTPS', async () => {
    server = await startServer({ secureCookies: true });
    for (const path of ['/', '/api/lobby']) {
      expect((await raw(path)).headers.get('strict-transport-security')).toBe('max-age=63072000; includeSubDomains');
    }
    expect((await raw('/')).headers.get('content-security-policy')).toContain('upgrade-insecure-requests');
  });

  it('lets the Cloudflare Web Analytics beacon through only when enabled', async () => {
    server = await startServer({ cloudflareWebAnalytics: true });
    const csp = (await raw('/')).headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self' https://static.cloudflareinsights.com;");
    expect(csp).toContain("connect-src 'self' https://cloudflareinsights.com;");
  });
});

describe('WebSocket limits', () => {
  it('drops messages past the limit of a connection with one error, then closes a connection that keeps flooding', async () => {
    server = await startServer();
    const c = new Client(server.base);
    await c.connect();
    for (let i = 0; i < SOCKET_MESSAGES.limit; i++) c.send({ t: 'ping' });
    c.send({ t: 'ping' });
    await c.waitFor((m) => m.t === 'error' && m.code === 'tooManyAttempts');
    const closed = new Promise<number>((resolve) => c.socket!.once('close', (code) => resolve(code)));
    for (let i = 0; i < SOCKET_MESSAGES.limit; i++) c.send({ t: 'ping' });
    expect(await closed).toBe(1008);
  });

  it('refuses a session more connections than tabs would open', async () => {
    server = await startServer();
    const first = new Client(server.base);
    await first.connect();
    const tabs = [first];
    for (let i = 1; i < SOCKETS_PER_SESSION; i++) {
      const tab = new Client(server.base);
      tab.cookie = first.cookie;
      await tab.connect();
      tabs.push(tab);
    }
    expect(await upgrade(first.cookie)).toBe(429);
    tabs.pop()!.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await upgrade(first.cookie)).toBe(101);
    for (const tab of tabs) tab.disconnect();
  });

  it('closes only the connection that sends a frame over the size limit', async () => {
    server = await startServer();
    const watcher = new Client(server.base);
    await watcher.connect();
    watcher.send({ t: 'sub', topic: 'lobby' });
    const online = (count: number) => watcher.waitFor((m) => m.t === 'lobby' && m.lobby.online === count);
    const c = new Client(server.base);
    await c.connect();
    await online(2);

    const closed = new Promise<number>((resolve) => c.socket!.once('close', (code) => resolve(code)));
    c.socket!.send('x'.repeat(16 * 1024 + 1));
    expect(await closed).toBe(1009);
    await online(1);

    expect((await c.request('GET', '/api/me')).status).toBe(200);
    await c.connect();
    c.send({ t: 'ping' });
    await c.waitFor((m) => m.t === 'pong');
    await online(2);
    c.disconnect();
    watcher.disconnect();
  });

  it('closes a connection that sends a malformed frame and keeps answering', async () => {
    server = await startServer();
    const c = new Client(server.base);
    await c.request('GET', '/api/me');
    const { socket, head } = await handshake(c.cookie);
    const code = new Promise<number>((resolve) => {
      let received = head;
      const read = () => {
        const found = closeCode(received);
        if (found !== null) resolve(found);
      };
      socket!.on('data', (chunk: Buffer) => {
        received = Buffer.concat([received, chunk]);
        read();
      });
      read();
    });
    // An empty text frame with a reserved bit set, which no extension was agreed to use.
    socket!.write(Buffer.from([0xc1, 0x80, 0, 0, 0, 0]));
    expect(await code).toBe(1002);
    socket!.destroy();
    expect(await alive()).toBe(true);
  });
});

describe('lobby and social limits', () => {
  it('stops a session making and withdrawing seeks in a loop', async () => {
    server = await startServer();
    const c = new Client(server.base);
    await c.connect();
    let last = 0;
    for (let i = 0; i < 61; i++) {
      const made = await c.request<{ seekId?: string; code?: string }>('POST', '/api/seeks', { ...casual, color: 'random' });
      last = made.status;
      if (made.status !== 200) break;
      await c.request('DELETE', `/api/seeks/${made.data.seekId}`);
    }
    expect(last).toBe(429);
  });

  it("stops a player following and unfollowing in a loop, which would flood the other player's bell", async () => {
    server = await startServer();
    const a = new Client(server.base);
    const b = new Client(server.base);
    await signup(a, 'Zushi');
    await signup(b, 'Wing');
    const statuses: number[] = [];
    for (let i = 0; i < 16; i++) {
      statuses.push((await a.request('POST', '/api/users/wing/follow')).status);
      statuses.push((await a.request('DELETE', '/api/users/wing/follow')).status);
    }
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
