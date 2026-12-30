// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createStore, useStore } from './store.ts';

const location = createStore({ path: window.location.pathname, search: window.location.search });

const sync = () => location.set({ path: window.location.pathname, search: window.location.search });
window.addEventListener('popstate', sync);

/** How long the part of a page a link points at is waited for: pages load what they show. */
const TARGET_WAIT_MS = 5_000;
let stopWaiting = (): void => undefined;

/**
 * Goes to the part of the page named in the address (`#email`), which the browser only does by itself when the page is
 * already there: scrolls to it and moves the focus, as soon as it shows, unless the visitor has done something else.
 * `leaving` a page, the one still on screen is not searched.
 */
export const goToTarget = (leaving = false): void => {
  stopWaiting();
  const id = window.location.hash.slice(1);
  // A number is a move of a game, which the game's page reads.
  if (!id || /^\d+$/.test(id)) return;
  const arrive = (): boolean => {
    const target = document.getElementById(id);
    if (!target) return false;
    target.scrollIntoView({ block: 'start' });
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    return true;
  };
  if (!leaving && arrive()) return;
  const given = new AbortController();
  const observer = new MutationObserver(() => arrive() && stopWaiting());
  const timer = setTimeout(() => stopWaiting(), TARGET_WAIT_MS);
  stopWaiting = () => {
    observer.disconnect();
    clearTimeout(timer);
    given.abort();
    stopWaiting = () => undefined;
  };
  for (const type of ['pointerdown', 'wheel', 'keydown', 'popstate'])
    window.addEventListener(type, () => stopWaiting(), { signal: given.signal, passive: true });
  observer.observe(document.body, { childList: true, subtree: true });
};

export const navigate = (to: string, replace = false, scroll = true): void => {
  if (to === window.location.pathname + window.location.search) return;
  if (replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  const samePage = new URL(to, window.location.href).pathname === location.get().path;
  sync();
  if (scroll && !samePage) window.scrollTo(0, 0);
  goToTarget(!samePage);
};

export const useLocation = () => useStore(location);

/** Calls `listener` with the path at each navigation, for code outside the components. */
export const onNavigate = (listener: (path: string) => void): (() => void) => location.subscribe(() => listener(location.get().path));

/** Intercepts clicks on same-origin links so the app navigates without reloading. */
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as HTMLElement | null)?.closest('a');
  if (!anchor || anchor.target || anchor.hasAttribute('download')) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname.startsWith('/api/')) return;
  // A link to a part of the page already shown (a table of contents): the browser scrolls there and moves the focus.
  if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return;
  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});

export interface Route<P> {
  readonly pattern: RegExp;
  readonly render: (params: string[]) => P;
}

export const matchRoute = <P>(routes: readonly Route<P>[], path: string): P | undefined => {
  for (const route of routes) {
    const match = route.pattern.exec(path);
    if (match) return route.render(match.slice(1).map(decodeURIComponent));
  }
  return undefined;
};
