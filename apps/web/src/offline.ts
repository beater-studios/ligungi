// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { navigate, onNavigate } from './core/router.ts';

/**
 * The service worker (built by scripts/prerender.ts from scripts/sw.js) answers page loads that fail for lack of a
 * connection. It also keeps the pages that need no server, so they open offline, when the page asks: always in the
 * installed app, and in a browser tab once the visitor opens one of them, so a tab that never does stays light. It
 * cannot read the preferences, so the app leaves the chosen language where the worker can find it.
 */
/** The first part of the address of the pages that need no server. */
export const OFFLINE_PAGES = ['computer', 'lessons', 'analysis', 'learn'] as const;
const LANG_CACHE = 'ligungi-lang';
const LANG_KEY = '/offline/lang';

/** The site runs as an installed app (its own window), not in a browser tab. */
export const isInstalledApp = (): boolean =>
  ['standalone', 'window-controls-overlay', 'minimal-ui', 'fullscreen'].some((mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches) ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const askToKeep = (): void => {
  void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ t: 'keep-offline' })).catch(() => undefined);
};

/** Resolved as the browser would: a backslash or a tab can turn what looks like a path into another site's address. */
const isSitePath = (path: unknown): path is string => {
  if (typeof path !== 'string' || !path.startsWith('/')) return false;
  try {
    return new URL(path, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
};

let wanted = false;

/**
 * Asks the worker to keep the offline pages, and asks again when the connection returns and when a new version takes
 * over: the one on its way out may no longer find its files on the server. A worker that has them does nothing.
 */
const keepOffline = (): void => {
  if (wanted) return;
  wanted = true;
  navigator.serviceWorker.addEventListener('controllerchange', askToKeep);
  window.addEventListener('online', askToKeep);
  askToKeep();
};

const savesData = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** In a browser tab, opening a page that works offline is what makes them worth keeping, unless the visitor saves data. */
const keepIfUsed = (path: string): void => {
  if (OFFLINE_PAGES.some((page) => path === `/${page}` || path.startsWith(`/${page}/`)) && !savesData()) keepOffline();
};

export const registerServiceWorker = (): void => {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => {
        if (isInstalledApp()) keepOffline();
        else keepIfUsed(window.location.pathname);
        onNavigate(keepIfUsed);
      })
      .catch(() => undefined);
  };
  // A click on a notification shown with the site closed opens the game in a page that was already open.
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<unknown>) => {
    const { t, path } = (event.data ?? {}) as { t?: unknown; path?: unknown };
    if (t !== 'open' || !isSitePath(path)) return;
    navigate(path);
    // Without the answer the worker loads the address itself: this page may be frozen or still loading.
    event.ports[0]?.postMessage(true);
  });
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
  // Installed from this tab: keep the offline pages now, so the app works offline from its first launch.
  window.addEventListener('appinstalled', keepOffline);
};

let remembered = '';

export const rememberOfflineLang = (lang: string): void => {
  if (lang === remembered || typeof caches === 'undefined') return;
  remembered = lang;
  caches
    .open(LANG_CACHE)
    .then((cache) => cache.put(LANG_KEY, new Response(lang)))
    .catch(() => undefined);
};
