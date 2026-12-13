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
const loadWorker = ({ languages = ['en'], pages = [] as Array<{ url: string }> } = {}) => {
  const source = readFileSync(join(__dirname, '..', 'scripts', 'sw.js'), 'utf8').replace(
    /^const BUILD = .*;$/m,
    () => `const BUILD = ${JSON.stringify({ cache: 'test', langs: ['en', 'pt'], assets: [], pages: [], push: TEXTS })};`,
  );
  const listeners = new Map<string, Listener>();
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const windows = pages.map((page) => ({ ...page, focus: vi.fn(async () => undefined), postMessage: vi.fn() }));
  const openWindow = vi.fn(async () => undefined);
  const self = {
    location: new URL('https://ligungi.org/sw.js'),
    navigator: { languages },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }) },
    clients: { matchAll: async () => windows, openWindow },
  };
  runInNewContext(source, { self, caches: { match: async () => undefined }, URL, Response, fetch });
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

  it('still shows a notification for a push it does not understand, leading home', async () => {
    const worker = loadWorker();
    await worker.dispatch('push', push({ kind: 'turn', path: '//evil.example', name: 'Gon', mode: 'advanced' }));
    await worker.dispatch('push', { data: { json: () => JSON.parse('not json') } });
    expect(worker.shown.map((entry) => [entry.title, entry.options.data])).toEqual([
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
    expect(open.windows[1]!.postMessage).toHaveBeenCalledWith({ t: 'open', path: '/abcd1234' });
    expect(open.openWindow).not.toHaveBeenCalled();

    const closed = loadWorker();
    await closed.dispatch('notificationclick', { notification: { close, data: { path: 'https://evil.example/' } } });
    expect(closed.openWindow).toHaveBeenCalledWith('/');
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
