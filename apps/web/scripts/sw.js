// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Template of /sw.js: scripts/prerender.ts replaces the BUILD line and writes the result to dist/sw.js.
// Online, every page load goes to the network as before. Without a connection, a page shows the "no connection" page
// in the visitor's language. Once a page asks for it with a `keep-offline` message (the installed app always does, a
// browser tab when one of them is opened), the pages that need no server (the computer, the lessons, the analysis board
// and the rules) are kept with the app's code, styles and fonts, and open offline; then the "no connection" page also
// links to them. Komugi's files are kept as they are downloaded, so it plays offline too.
// It also shows the notifications the server sends with the site closed (Web Push), in the site's language.
const BUILD = { cache: 'ligungi-offline-dev', langs: ['en'], style: null, assets: [], pages: [], push: {} };

const LANG_CACHE = 'ligungi-lang';
const LANG_KEY = '/offline/lang';
/** Present in a cache once the offline pages are kept in it. */
const KEPT_KEY = '/offline/app/kept';
const pageOf = (lang) => `/offline/${lang}.html`;
const appPageOf = (lang) => `/offline/${lang}.app.html`;
/** Where an offline page is kept: by language and slug, `shell` standing for the routes below a page (a lesson). */
const appKey = (lang, slug) => `/offline/app/${lang}/${slug}`;

/** The kept page for a path, or null when the path needs the server. */
const offlineSlug = (pathname) => {
  const [, first, rest] = pathname.match(/^\/([a-z]+)(\/.*)?$/) ?? [];
  if (!first || !BUILD.pages.includes(first)) return null;
  return rest && rest !== '/' ? 'shell' : first;
};

const isKept = async (cache) => Boolean(await cache.match(KEPT_KEY));

/** Keeps the app's files and the offline pages in this version's cache, once. */
const keepPages = async () => {
  const cache = await caches.open(BUILD.cache);
  if (await isKept(cache)) return;
  await cache.addAll([...BUILD.langs.map(appPageOf), ...BUILD.assets]);
  // The pages are fetched by their address, as the server only serves them that way; a deeper path gets the shell.
  const pages = BUILD.langs.flatMap((lang) => [
    ...BUILD.pages.map((slug) => [appKey(lang, slug), `/${slug}?lang=${lang}`]),
    [appKey(lang, 'shell'), `/${BUILD.pages[0]}/offline?lang=${lang}`],
  ]);
  await Promise.all(
    pages.map(async ([key, url]) => {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      await cache.put(key, response);
    }),
  );
  await cache.put(KEPT_KEY, new Response('1'));
};

let keeping = null;
/** `keepPages`, joined by whoever asks while it runs: a page asks again when a new version takes over. */
const keepApp = () => {
  keeping ??= keepPages().finally(() => {
    keeping = null;
  });
  return keeping;
};

/** Whether an earlier version kept the offline pages: the new version keeps them too. */
const keptBefore = async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith('ligungi-offline-') && name !== BUILD.cache && (await isKept(await caches.open(name)))) return true;
  }
  return false;
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(BUILD.cache);
      // The "no connection" pages and their stylesheet, which `fromAssets` serves from here once the network is gone.
      await cache.addAll([...BUILD.langs.map(pageOf), ...(BUILD.style ? [BUILD.style] : [])]);
      if (await keptBefore()) await keepApp();
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('ligungi-offline-') && name !== BUILD.cache) await caches.delete(name);
      }
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  // Only the site's own pages talk to the worker; the browser already keeps it that way, this makes it explicit.
  if (event.origin !== self.location.origin) return;
  if (event.data?.t === 'keep-offline') event.waitUntil(keepApp().catch(() => undefined));
});

const offered = (lang) => (lang && BUILD.langs.includes(lang) ? lang : undefined);

/** The language the app left in the cache, else `?lang=`, else the browser's languages, else English. */
const langFor = async (url) => {
  const chosen = await caches.match(LANG_KEY, { cacheName: LANG_CACHE });
  const browser = (self.navigator.languages ?? []).map((tag) => tag.toLowerCase().split('-')[0]);
  return offered(chosen && (await chosen.text())) ?? offered(url.searchParams.get('lang')) ?? browser.map(offered).find(Boolean) ?? 'en';
};

/** The part of a whole file that a `Range` header asks for, as the server would answer it. */
const partOf = async (response, range) => {
  const [, from, to] = range.match(/^bytes=(\d+)-(\d*)$/) ?? [];
  if (from === undefined) return response;
  const body = await response.arrayBuffer();
  const start = Number(from);
  const end = Math.min(to ? Number(to) : body.byteLength - 1, body.byteLength - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${body.byteLength}` } });
  const headers = new Headers(response.headers);
  headers.set('content-range', `bytes ${start}-${end}/${body.byteLength}`);
  headers.set('content-length', String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, headers });
};

/** A read of the browser's storage that failed (it can be full, broken or refused): the file is asked for on the network. */
const ifRead = (read) => read.catch(() => undefined);

/** A page where a file was asked for is never kept as that file. */
const isPage = (response) => (response.headers.get('content-type') ?? '').includes('text/html');

/**
 * Hashed build files never change under the same name: the kept copy first, else the network. With the offline pages
 * kept, files loaded later (sounds, flags) are kept too, so they also work offline. Browsers ask for sounds by parts,
 * and a cache takes only whole files: the worker asks for the whole one, keeps it and answers with the part.
 */
const fromAssets = async (event) => {
  const { request } = event;
  const range = request.headers.get('range');
  const cache = await ifRead(caches.open(BUILD.cache));
  const kept = cache && (await ifRead(cache.match(request.url)));
  if (kept) return range ? partOf(kept, range) : kept;
  if (!cache || !(await ifRead(isKept(cache)))) return fetch(request);
  const response = await fetch(range ? request.url : request);
  if (response.status !== 200 || response.type !== 'basic' || isPage(response)) return response;
  // A copy that cannot be kept (no room left) must not cost the page its file.
  event.waitUntil(cache.put(request.url, response.clone()).catch(() => undefined));
  return range ? partOf(response, range) : response;
};

/** Komugi's files, apart from the site's version: they are large and change far less often. */
const KOMUGI_CACHE = 'ligungi-komugi';
/** Where Komugi's package keeps the networks it downloaded, each under its sha256. */
const KOMUGI_NETWORKS = 'komugi-models-v1';
const KOMUGI_RUNTIME = /^\/komugi\/ort-[^/]+\/([^/]+)$/;
/** The files of Komugi worth keeping: its index and cards, and the runtime. Its package keeps the network itself. */
const KOMUGI_KEPT = /\.(json|mjs|wasm)$/;

/** What a file of Komugi is, whatever its version, so a new one takes the place of the old. */
const komugiPart = (pathname) => pathname.match(KOMUGI_RUNTIME)?.[1] ?? (pathname.endsWith('.card.json') ? 'card' : pathname);

const keepKomugi = async (pathname, response) => {
  const cache = await caches.open(KOMUGI_CACHE);
  for (const { url } of await cache.keys()) {
    const old = new URL(url).pathname;
    if (old !== pathname && komugiPart(old) === komugiPart(pathname)) await cache.delete(old);
  }
  await cache.put(pathname, response);
};

/** Whether a file of Komugi is in this browser; its network is named after the start of its sha256. */
const hasKomugi = async (pathname) => {
  const hash = pathname.match(/-([0-9a-f]{8,})\.onnx$/)?.[1];
  if (!hash) return Boolean(await caches.match(pathname, { cacheName: KOMUGI_CACHE }));
  return (await (await caches.open(KOMUGI_NETWORKS)).keys()).some(({ url }) => url.includes(hash));
};

/**
 * Komugi's files come from the server, which refuses them while an Arena is played, and from the kept copy only when the
 * server cannot be reached. The runtime, 15 MB under a versioned name, is taken from the copy first. The page also asks
 * with HEAD whether the network and the runtime are there: offline, they are if they were downloaded before.
 */
const fromKomugi = async (event, pathname) => {
  const { request } = event;
  const reads = request.method === 'GET';
  const kept = () => ifRead(caches.match(pathname, { cacheName: KOMUGI_CACHE }));
  if (reads && KOMUGI_RUNTIME.test(pathname)) {
    const copy = await kept();
    if (copy) return copy;
  }
  try {
    const response = await fetch(request);
    if (reads && response.status === 200 && KOMUGI_KEPT.test(pathname) && !isPage(response))
      event.waitUntil(keepKomugi(pathname, response.clone()).catch(() => undefined));
    return response;
  } catch (error) {
    if (!reads && (await ifRead(hasKomugi(pathname)))) return new Response(null);
    const copy = reads && (await kept());
    if (copy) return copy;
    throw error;
  }
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/komugi/') && request.mode !== 'navigate' && (request.method === 'GET' || request.method === 'HEAD')) {
    event.respondWith(fromKomugi(event, url.pathname));
    return;
  }
  if (request.method !== 'GET') return;
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(fromAssets(event));
    return;
  }
  if (request.mode !== 'navigate') return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) ?? (await fetch(request));
      } catch {
        const lang = await langFor(url);
        const cache = await caches.open(BUILD.cache);
        if (await isKept(cache)) {
          const slug = offlineSlug(url.pathname);
          const page = (slug && (await cache.match(appKey(lang, slug)))) || (await cache.match(appPageOf(lang)));
          if (page) return page;
        }
        return (await cache.match(pageOf(lang))) ?? Response.error();
      }
    })(),
  );
});

const NAME_SLOT = '\u0001';
const MODES = ['intro', 'beginner', 'intermediate', 'advanced'];
/** Resolved as the browser would: a backslash or a tab can turn what looks like a path into another site's address. */
const isSitePath = (path) => {
  if (typeof path !== 'string' || !path.startsWith('/')) return false;
  try {
    return new URL(path, self.location.origin).origin === self.location.origin;
  } catch {
    return false;
  }
};

/** The notification for a push: whose turn it is, who sent a challenge, a scheduled game about to start, the Arena that started or a Swiss game that did. Anything unexpected still shows the site's name. */
const pushNotification = (data, texts) => {
  const valid =
    data &&
    (data.kind === 'turn' ||
      data.kind === 'challenge' ||
      data.kind === 'arena' ||
      data.kind === 'swiss' ||
      (data.kind === 'scheduled' && (data.when === 'hour' || data.when === 'soon'))) &&
    isSitePath(data.path) &&
    (data.name === null || typeof data.name === 'string') &&
    MODES.includes(data.mode);
  if (!valid || !texts) return { title: 'ligungi', options: { icon: '/icon-192.png', data: { path: '/' } } };
  const name = (data.name ?? texts.anonymous).slice(0, 40);
  const template =
    data.kind === 'turn'
      ? texts.turn
      : data.kind === 'challenge'
        ? texts.challenge
        : data.kind === 'arena'
          ? texts.arenaStarted
          : data.kind === 'swiss'
            ? texts.swissRound
            : data.when === 'hour'
              ? texts.scheduledHour
              : texts.scheduledSoon;
  const title = template.replace(NAME_SLOT, () => name);
  return {
    title,
    options: { body: texts.modes[data.mode] ?? '', tag: `${data.kind}:${data.path}`, lang: texts.lang, icon: '/icon-192.png', data: { path: data.path } },
  };
};

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data = null;
      try {
        data = event.data ? event.data.json() : null;
      } catch {}
      const lang = await langFor(new URL(self.location.href));
      const { title, options } = pushNotification(data, BUILD.push[lang] ?? BUILD.push.en);
      // Browsers require a notification for every push, so one is always shown.
      await self.registration.showNotification(title, options);
    })(),
  );
});

/** How long an open page has to say it moved: one still loading, frozen by the phone or crashed never does. */
const PAGE_ANSWER_MS = 1_000;

/** Asks an open page to move, which it does without loading the site again; whether it answered. */
const askToOpen = (page, path) =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const done = (answered) => {
      clearTimeout(timer);
      port1.close();
      resolve(answered);
    };
    const timer = setTimeout(() => done(false), PAGE_ANSWER_MS);
    port1.onmessage = () => done(true);
    page.postMessage({ t: 'open', path }, [port2]);
  });

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = isSitePath(event.notification.data?.path) ? event.notification.data.path : '/';
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const page = pages.find((client) => new URL(client.url).origin === self.location.origin);
      if (page) {
        await page.focus().catch(() => undefined);
        if (await askToOpen(page, path)) return;
        // Only a page this worker controls can be moved by it.
        if (await page.navigate(path).catch(() => null)) return;
      }
      await self.clients.openWindow(path);
    })(),
  );
});

// The browser renewed the subscription (its push service changed it): save the new one for the same player.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const key = event.oldSubscription?.options?.applicationServerKey;
      const next = event.newSubscription ?? (key ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) : null);
      if (!next) return;
      await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next.toJSON()),
      });
    })().catch(() => undefined),
  );
});
