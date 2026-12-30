// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY_MS, HOLIDAY_ROOM_CLASS, HOLIDAYS } from '@ligungi/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signup, useServer, type TestServer } from './helpers.ts';

const { start, client } = useServer();
const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Sends bytes as they are and reads the answer until the server closes the connection or `done` says it is all there. */
const raw = (server: TestServer, chunks: readonly (string | Buffer)[], done: (answer: string) => boolean): Promise<{ answer: string; closed: boolean }> =>
  new Promise((resolve) => {
    let answer = '';
    const socket = connect(Number(new URL(server.base).port), '127.0.0.1', () => {
      for (const chunk of chunks) socket.write(chunk);
    });
    const finish = (closed: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ answer, closed });
    };
    const timer = setTimeout(() => finish(false), 3000);
    socket.on('data', (data) => {
      answer += data.toString();
      if (done(answer)) finish(false);
    });
    socket.on('error', () => undefined);
    socket.on('close', () => finish(true));
  });

describe('a request with a body too large', () => {
  it('is answered with why, and the connection goes on', async () => {
    const server = await start();
    const gon = client();
    await signup(gon, 'Gon');
    for (const length of [70_000, 900_000]) {
      const refused = await gon.request('POST', '/api/lessons/progress', { results: 'x'.repeat(length) });
      expect(refused).toMatchObject({ status: 413, data: { code: 'requestTooLarge' } });
    }
    const body = 'x'.repeat(70_000);
    const head = (path: string, length: number) =>
      `POST ${path} HTTP/1.1\r\nhost: x\r\ncookie: ${gon.cookie}\r\ncontent-type: application/json\r\ncontent-length: ${length}\r\n\r\n`;
    const { answer } = await raw(
      server,
      [head('/api/lessons/progress', body.length), body, 'GET /api/version HTTP/1.1\r\nhost: x\r\n\r\n'],
      (text) => text.split('HTTP/1.1 ').length === 3 && text.includes('"version"'),
    );
    expect(
      answer
        .split('HTTP/1.1 ')
        .slice(1)
        .map((part) => part.slice(0, 3)),
    ).toEqual(['413', '200']);
  });

  it('that never ends is refused without reading it all, and the connection closed', async () => {
    const server = await start();
    const gon = client();
    await signup(gon, 'Gon');
    const head = `POST /api/lessons/progress HTTP/1.1\r\nhost: x\r\ncookie: ${gon.cookie}\r\ncontent-type: application/json\r\ncontent-length: 50000000\r\n\r\n`;
    const { answer, closed } = await raw(server, [head, Buffer.alloc(1_100_000, 'x')], () => false);
    expect(answer).toContain('413');
    expect(answer).toContain('requestTooLarge');
    expect(closed).toBe(true);
  });
});

describe('a request nobody can answer', () => {
  it('is refused without filling the log', async () => {
    const errors = vi.spyOn(console, 'error');
    const server = await start();
    const ask = async (target: string) =>
      (await raw(server, [`GET ${target} HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n`], () => false)).answer.slice(9, 12);
    expect(await ask('//')).toBe('404');
    expect(await ask('http://')).toBe('400');
    expect(await ask('http://x/api/version')).toBe('200');
    expect(await ask('*')).toBe('400');
    expect((await raw(server, ['GET * HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n'], () => false)).answer).toContain('nosniff');
    const gon = client();
    await signup(gon, 'Gon');
    for (const body of [null, [], ['results']]) expect((await gon.request('POST', '/api/lessons/progress', body)).data).toMatchObject({ code: 'invalidJson' });
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('the files of the site', () => {
  /** A build with a home page in some languages, all of the same size and written at the same second. */
  const build = (langs: ReadonlyArray<{ code: string; locale: string }>) => {
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-static-'));
    dirs.push(dir);
    const second = new Date('2026-12-30T12:00:00Z');
    const write = (path: string, text: string) => {
      writeFileSync(join(dir, path), text);
      utimesSync(join(dir, path), second, second);
    };
    write('index.html', '<!doctype html>');
    write('sw.js', 'x');
    for (const { code } of langs) {
      mkdirSync(join(dir, 'pages', code), { recursive: true });
      write(join('pages', code, 'home.auto.html'), code.padEnd(10));
    }
    write(join('pages', 'languages.json'), JSON.stringify(langs));
    return dir;
  };

  it('are not sent again to a browser that has them, unless it is another page', async () => {
    const server = await start({
      staticDir: build([
        { code: 'en', locale: 'en' },
        { code: 'pt', locale: 'pt-BR' },
      ]),
    });
    const get = (path: string, headers: Record<string, string> = {}) => fetch(server.base + path, { headers });
    const first = await get('/', { 'accept-language': 'en' });
    const etag = first.headers.get('etag')!;
    expect(first.status).toBe(200);
    const again = await get('/', { 'accept-language': 'en', 'if-none-match': etag });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
    for (const name of ['etag', 'cache-control', 'vary', 'content-security-policy']) expect(again.headers.get(name), name).toBe(first.headers.get(name));
    // The same address in another language, of the same size and time, is another page.
    const other = await get('/', { 'accept-language': 'pt', 'if-none-match': etag });
    expect([other.status, (await other.text()).trim()]).toEqual([200, 'pt']);
    const worker = (await get('/sw.js')).headers.get('etag')!;
    expect((await get('/sw.js', { 'if-none-match': `"x", ${worker}` })).status).toBe(304);
  });

  it('are in the language the app itself would pick, between two of the same base', async () => {
    const server = await start({
      staticDir: build([
        { code: 'en', locale: 'en' },
        { code: 'zh-Hans', locale: 'zh-CN' },
        { code: 'zh-Hant', locale: 'zh-TW' },
      ]),
    });
    const lang = async (accept: string) => (await fetch(`${server.base}/`, { headers: { 'accept-language': accept } })).headers.get('content-language');
    expect([await lang('zh-TW'), await lang('zh-CN'), await lang('zh'), await lang('de')]).toEqual(['zh-Hant', 'zh-Hans', 'zh-Hans', 'en']);
  });

  it('leave room for the decorations from the start while the holidays are on', async () => {
    const clock = { now: HOLIDAYS.from - DAY_MS };
    const staticDir = build([{ code: 'en', locale: 'en' }]);
    writeFileSync(join(staticDir, 'pages', 'en', 'home.auto.html'), '<!doctype html><html lang="en"><p>Olá</p></html>');
    const server = await start({ now: () => clock.now, staticDir });
    const get = (headers: Record<string, string> = {}) => fetch(`${server.base}/`, { headers });
    const plain = await get();
    expect(await plain.text()).toContain('<html lang="en">');
    clock.now = HOLIDAYS.from + DAY_MS;
    // Another page to the browser that kept the plain one.
    const dressed = await get({ 'if-none-match': plain.headers.get('etag')! });
    expect(dressed.status).toBe(200);
    expect(await dressed.text()).toBe(`<!doctype html><html class="${HOLIDAY_ROOM_CLASS}" lang="en"><p>Olá</p></html>`);
    expect((await get({ 'if-none-match': dressed.headers.get('etag')! })).status).toBe(304);
    server.app.db.prepare(`insert into site_settings (key, value) values ('holidays', 'off')`).run();
    expect(await (await get()).text()).toContain('<html lang="en">');
  });
});
