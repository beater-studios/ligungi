// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type Listener = (event: Record<string, unknown>) => void;

const TEXTS = {
  en: {
    lang: 'en',
    turn: 'Your turn against \u0001',
    challenge: '\u0001 challenged you',
    arenaStarted: 'The Weekly Arena has started',
    swissRound: 'Your Swiss game against \u0001 has started',
    anonymous: 'Anonymous',
    modes: { intro: 'Introductory', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' },
  },
  pt: {
    lang: 'pt-BR',
    turn: 'Sua vez contra \u0001',
    challenge: '\u0001 desafiou você',
    anonymous: 'Anônimo',
    modes: { intro: 'Introdução', beginner: 'Iniciante', intermediate: 'Intermediário', advanced: 'Avançado' },
  },
};

/** Runs scripts/sw.js as the browser would, with the push texts the build puts in, and returns its listeners and fakes. */
const loadWorker = ({ languages = ['en'], pages = [] as Array<{ url: string; answers?: boolean; controlled?: boolean }> } = {}) => {
  const source = readFileSync(join(__dirname, '..', 'scripts', 'sw.js'), 'utf8').replace(
    /^const BUILD = .*;$/m,
    () => `const BUILD = ${JSON.stringify({ cache: 'test', langs: ['en', 'pt'], assets: [], pages: [], push: TEXTS })};`,
  );
  const listeners = new Map<string, Listener>();
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const windows = pages.map(({ answers = true, controlled = true, ...page }) => ({
    ...page,
    focus: vi.fn(async () => undefined),
    postMessage: vi.fn((_message: unknown, [port]: MessagePort[]) => {
      if (answers) port!.postMessage(true);
    }),
    navigate: vi.fn(async () => {
      if (!controlled) throw new TypeError('not controlled by this worker');
      return {};
    }),
  }));
  const openWindow = vi.fn(async () => undefined);
  const self = {
    location: new URL('https://ligungi.org/sw.js'),
    navigator: { languages },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }) },
    clients: { matchAll: async () => windows, openWindow },
  };
  runInNewContext(source, { self, caches: { match: async () => undefined }, URL, Response, fetch, MessageChannel, setTimeout, clearTimeout });
  /** Dispatches an event and waits for what it handed to `waitUntil`. */
  const dispatch = async (type: string, event: Record<string, unknown>): Promise<void> => {
    let pending: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ ...event, waitUntil: (promise: Promise<unknown>) => void (pending = promise) });
    await pending;
  };
  return { dispatch, shown, windows, openWindow };
};

const push = (data: unknown) => ({ data: { json: () => data } });

describe('service worker notifications', () => {
  it("shows a push in the site's language, with the player's name and the mode", async () => {
    const worker = loadWorker({ languages: ['pt-BR', 'en'] });
    await worker.dispatch('push', push({ kind: 'turn', path: '/abcd1234', name: 'Gon', mode: 'advanced' }));
    await worker.dispatch('push', push({ kind: 'challenge', path: '/challenge/xyz', name: null, mode: 'intro' }));
    expect(worker.shown).toEqual([
      { title: 'Sua vez contra Gon', options: { body: 'Avançado', tag: 'turn:/abcd1234', lang: 'pt-BR', icon: '/icon-192.png', data: { path: '/abcd1234' } } },
      {
        title: 'Anônimo desafiou você',
        options: { body: 'Introdução', tag: 'challenge:/challenge/xyz', lang: 'pt-BR', icon: '/icon-192.png', data: { path: '/challenge/xyz' } },
      },
    ]);
  });

  it('tells a player the Arena they joined has started', async () => {
    const worker = loadWorker();
    await worker.dispatch('push', push({ kind: 'arena', path: '/arena/abc12345', name: null, mode: 'advanced' }));
    expect(worker.shown).toEqual([
      {
        title: 'The Weekly Arena has started',
        options: { body: 'Advanced', tag: 'arena:/arena/abc12345', lang: 'en', icon: '/icon-192.png', data: { path: '/arena/abc12345' } },
      },
    ]);
  });

  it('tells a player their Swiss game has started, against whom', async () => {
    const worker = loadWorker();
    await worker.dispatch('push', push({ kind: 'swiss', path: '/abcd1234', name: 'Gon', mode: 'advanced' }));
    expect(worker.shown).toEqual([
      {
        title: 'Your Swiss game against Gon has started',
        options: { body: 'Advanced', tag: 'swiss:/abcd1234', lang: 'en', icon: '/icon-192.png', data: { path: '/abcd1234' } },
      },
    ]);
  });

  it('still shows a notification for a push it does not understand, leading home', async () => {
    const worker = loadWorker();
    await worker.dispatch('push', push({ kind: 'turn', path: '//evil.example', name: 'Gon', mode: 'advanced' }));
    await worker.dispatch('push', push({ kind: 'turn', path: '/\\evil.example', name: 'Gon', mode: 'advanced' }));
    await worker.dispatch('push', { data: { json: () => JSON.parse('not json') } });
    expect(worker.shown.map((entry) => [entry.title, entry.options.data])).toEqual([
      ['ligungi', { path: '/' }],
      ['ligungi', { path: '/' }],
      ['ligungi', { path: '/' }],
    ]);
  });

  it('opens the game in a page of the site already open, or in a new window', async () => {
    const open = loadWorker({ pages: [{ url: 'https://other.example/' }, { url: 'https://ligungi.org/tv' }] });
    const close = vi.fn();
    await open.dispatch('notificationclick', { notification: { close, data: { path: '/abcd1234' } } });
    expect(close).toHaveBeenCalled();
    expect(open.windows[1]!.focus).toHaveBeenCalled();
    expect(open.windows[1]!.postMessage).toHaveBeenCalledWith({ t: 'open', path: '/abcd1234' }, [expect.anything()]);
    expect(open.windows[1]!.navigate).not.toHaveBeenCalled();
    expect(open.openWindow).not.toHaveBeenCalled();

    const closed = loadWorker();
    await closed.dispatch('notificationclick', { notification: { close, data: { path: 'https://evil.example/' } } });
    expect(closed.openWindow).toHaveBeenCalledWith('/');
  });

  it('loads the address itself when the open page does not answer, and opens a window when it cannot move it', async () => {
    const click = { notification: { close: vi.fn(), data: { path: '/abcd1234' } } };
    const frozen = loadWorker({ pages: [{ url: 'https://ligungi.org/tv', answers: false }] });
    await frozen.dispatch('notificationclick', click);
    expect(frozen.windows[0]!.navigate).toHaveBeenCalledWith('/abcd1234');
    expect(frozen.openWindow).not.toHaveBeenCalled();

    const foreign = loadWorker({ pages: [{ url: 'https://ligungi.org/tv', answers: false, controlled: false }] });
    await foreign.dispatch('notificationclick', click);
    expect(foreign.openWindow).toHaveBeenCalledWith('/abcd1234');
  });
});

describe('service worker offline page', () => {
  it('keeps the "no connection" pages together with their stylesheet', async () => {
    const added: string[][] = [];
    const cache = { addAll: async (urls: string[]) => void added.push(urls), match: async () => undefined };
    const source = readFileSync(join(__dirname, '..', 'scripts', 'sw.js'), 'utf8').replace(
      /^const BUILD = .*;$/m,
      () => `const BUILD = ${JSON.stringify({ cache: 'test', langs: ['en', 'pt'], style: '/assets/offline-abc.css', assets: [], pages: [], push: TEXTS })};`,
    );
    const listeners = new Map<string, Listener>();
    const self = {
      location: new URL('https://ligungi.org/sw.js'),
      navigator: { languages: ['en'] },
      addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
      skipWaiting: async () => undefined,
      registration: {},
      clients: {},
    };
    runInNewContext(source, { self, caches: { open: async () => cache, keys: async () => [], match: async () => undefined }, URL, Response, fetch });
    let pending: Promise<unknown> = Promise.resolve();
    listeners.get('install')!({ waitUntil: (promise: Promise<unknown>) => void (pending = promise) });
    await pending;
    expect(added).toEqual([['/offline/en.html', '/offline/pt.html', '/assets/offline-abc.css']]);
  });
});

describe('service worker and Komugi', () => {
  const WASM = '/komugi/ort-1.2.0/ort.wasm';
  const INDEX = '/komugi/models.json';

  /** The worker with caches that work, and a server that answers until `down`. */
  const load = () => {
    const stored = new Map<string, Map<string, Response>>();
    const keyOf = (request: string | { url: string }) => new URL(typeof request === 'string' ? request : request.url, 'https://ligungi.org').href;
    const open = async (name: string) => {
      const entries = stored.get(name) ?? new Map<string, Response>();
      stored.set(name, entries);
      return {
        match: async (request: string) => entries.get(keyOf(request))?.clone(),
        put: async (request: string, response: Response) => void entries.set(keyOf(request), response),
        delete: async (request: string) => entries.delete(keyOf(request)),
        keys: async () => [...entries.keys()].map((url) => ({ url })),
      };
    };
    const server = { status: 200, down: false, calls: 0, type: 'application/octet-stream' };
    const storage = { broken: false };
    const fake = async () => {
      server.calls++;
      if (server.down) throw new TypeError('Failed to fetch');
      return new Response(`from the server ${server.calls}`, { status: server.status, headers: { 'content-type': server.type } });
    };
    const listeners = new Map<string, Listener>();
    const self = { location: new URL('https://ligungi.org/sw.js'), addEventListener: (type: string, listener: Listener) => listeners.set(type, listener) };
    const match = async (request: string, { cacheName }: { cacheName: string }) => {
      if (storage.broken) throw new Error('UnknownError');
      return (await open(cacheName)).match(request);
    };
    runInNewContext(readFileSync(join(__dirname, '..', 'scripts', 'sw.js'), 'utf8'), { self, caches: { open, match }, URL, Response, fetch: fake });
    const ask = async (path: string, method = 'GET', mode = 'cors'): Promise<Response | undefined> => {
      const waiting: Promise<unknown>[] = [];
      let answer: Promise<Response> | undefined;
      listeners.get('fetch')!({
        request: { url: `https://ligungi.org${path}`, method, mode },
        preloadResponse: undefined,
        respondWith: (promise: Promise<Response>) => void (answer = promise),
        waitUntil: (promise: Promise<unknown>) => void waiting.push(promise),
      });
      const response = await answer!;
      await Promise.all(waiting);
      return response;
    };
    const kept = () => [...(stored.get('ligungi-komugi')?.keys() ?? [])].map((url) => new URL(url).pathname);
    return { server, storage, ask, kept, open };
  };

  it('keeps its files as they load and gives them when the server cannot be reached', async () => {
    const { server, ask, kept, open } = load();
    await ask(INDEX);
    await ask(WASM);
    await ask('/komugi/net-abcdef12.onnx');
    expect(kept()).toEqual([INDEX, WASM]);
    await (await open('komugi-models-v1')).put('/model/abcdef1234567890', new Response('net'));
    server.down = true;
    expect(await (await ask(INDEX))!.text()).toBe('from the server 1');
    expect((await ask(WASM, 'HEAD'))!.status).toBe(200);
    expect((await ask('/komugi/net-abcdef12.onnx', 'HEAD'))!.status).toBe(200);
    await expect(ask('/komugi/net-99999999.onnx', 'HEAD')).rejects.toThrow();
    await expect(ask('/komugi/ort-1.2.0/other.mjs')).rejects.toThrow();
  });

  it("passes on the server's refusal during an Arena instead of the copy", async () => {
    const { server, ask } = load();
    await ask(INDEX);
    server.status = 503;
    expect((await ask(INDEX))!.status).toBe(503);
    server.status = 200;
    expect(await (await ask(INDEX))!.text()).toBe('from the server 3');
  });

  it('downloads the runtime once, and drops it for a newer one', async () => {
    const { server, ask, kept } = load();
    await ask(WASM);
    await ask(WASM);
    expect(server.calls).toBe(1);
    await ask('/komugi/ort-1.3.0/ort.wasm');
    expect(kept()).toEqual(['/komugi/ort-1.3.0/ort.wasm']);
  });

  it('keeps only its own files, never a page that answered in the place of one', async () => {
    const { server, ask, kept } = load();
    server.type = 'text/html; charset=utf-8';
    await ask('/komugi/anything');
    await ask('/komugi/anything', 'GET', 'navigate');
    await ask(INDEX);
    server.type = 'text/plain';
    await ask('/komugi/anything');
    expect(kept()).toEqual([]);
  });

  it('goes on without the storage of a browser that fails to read it', async () => {
    const { storage, ask } = load();
    storage.broken = true;
    expect((await ask(WASM))!.status).toBe(200);
  });
});

describe('service worker and the sounds', () => {
  const SOUND = 'https://ligungi.org/assets/Move-abc.ogg';

  /** The worker with the offline pages kept or not, and a server that answers parts with a 206, as Cloudflare does. */
  const load = (kept: boolean, { full = false, broken = false, type = 'audio/ogg' } = {}) => {
    const entries = new Map<string, Response>(kept ? [['/offline/app/kept', new Response('1')]] : []);
    const cache = {
      match: async (url: string) => entries.get(url)?.clone(),
      put: async (url: string, response: Response) => {
        if (full) throw new Error('QuotaExceededError');
        if (response.status === 206) throw new TypeError('Partial response (status code 206) is unsupported');
        entries.set(url, response);
      },
    };
    const asked: (string | null)[] = [];
    const server = { down: false };
    const fake = async (request: string | { headers: Headers }) => {
      if (server.down) throw new TypeError('Failed to fetch');
      const range = typeof request === 'string' ? null : request.headers.get('range');
      asked.push(range);
      const response = new Response('0123456789', { status: range ? 206 : 200, headers: { 'content-type': type } });
      return Object.defineProperties(response, {
        type: { value: 'basic' },
        clone: { value: () => new Response('0123456789', { status: response.status, headers: response.headers }) },
      });
    };
    const listeners = new Map<string, Listener>();
    const self = { location: new URL('https://ligungi.org/sw.js'), addEventListener: (type: string, listener: Listener) => listeners.set(type, listener) };
    const source = readFileSync(join(__dirname, '..', 'scripts', 'sw.js'), 'utf8').replace(
      /^const BUILD = .*;$/m,
      () => `const BUILD = ${JSON.stringify({ cache: 'test', langs: ['en'], assets: [], pages: [], push: TEXTS })};`,
    );
    runInNewContext(source, {
      self,
      caches: { open: async () => (broken ? Promise.reject(new Error('UnknownError')) : cache) },
      URL,
      Response,
      Headers,
      fetch: fake,
    });
    const ask = async (range?: string): Promise<Response> => {
      const waiting: Promise<unknown>[] = [];
      let answer: Promise<Response> | undefined;
      listeners.get('fetch')!({
        request: { url: SOUND, method: 'GET', mode: 'no-cors', headers: new Headers(range ? { range } : {}) },
        respondWith: (promise: Promise<Response>) => void (answer = promise),
        waitUntil: (promise: Promise<unknown>) => void waiting.push(promise),
      });
      const response = await answer!;
      await Promise.all(waiting);
      return response;
    };
    return { ask, asked, server };
  };

  it('keeps the whole sound and answers with the part asked for, also without a connection', async () => {
    const { ask, asked, server } = load(true);
    const first = await ask('bytes=0-');
    expect([first.status, first.headers.get('content-range'), first.headers.get('content-type')]).toEqual([206, 'bytes 0-9/10', 'audio/ogg']);
    expect(await first.text()).toBe('0123456789');
    expect(asked).toEqual([null]);
    server.down = true;
    const part = await ask('bytes=4-6');
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 4-6/10', '456']);
    expect((await ask('bytes=10-')).status).toBe(416);
    expect(await (await ask()).text()).toBe('0123456789');
  });

  it('leaves the request as it is in a tab that keeps nothing', async () => {
    const { ask, asked } = load(false);
    expect((await ask('bytes=0-')).status).toBe(206);
    expect(asked).toEqual(['bytes=0-']);
  });

  it('still plays a sound when the storage cannot be read, and keeps no page as a sound', async () => {
    const { ask, asked } = load(true, { broken: true });
    expect((await ask('bytes=0-')).status).toBe(206);
    expect(asked).toEqual(['bytes=0-']);

    const page = load(true, { type: 'text/html' });
    await page.ask();
    await page.ask();
    expect(page.asked).toHaveLength(2);
  });

  it('still plays a sound it has no room to keep', async () => {
    expect((await load(true, { full: true }).ask('bytes=0-')).status).toBe(206);
  });
});
