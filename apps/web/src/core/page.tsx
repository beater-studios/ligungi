// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentType, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useT } from '../i18n/index.ts';

/** A page whose code is downloaded when it is opened. */
export interface PageOnDemand {
  readonly load: () => Promise<unknown>;
}

const pages = new Set<PageOnDemand>();

/** Every page's code, for what renders at once: the prerendered HTML and the tests. */
export const loadEveryPage = (): Promise<unknown> => Promise.all([...pages].map((page) => page.load()));

const RELOADED_KEY = 'ligungi.reloadedAt';
/** A page that still fails this soon after a reload says so, instead of reloading over and over. */
const RELOAD_AGAIN_MS = 60_000;

/**
 * A tab open since before a new version asks for files that are gone: the page is opened again, which brings the new
 * version. `false` when that was just tried, or without a connection, as it would not help.
 */
const reloadOnce = (): boolean => {
  if (!navigator.onLine) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < RELOAD_AGAIN_MS) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

const LOADING_AFTER_MS = 400;

/** While the page's code comes: room for it, and words only when it takes long enough to wonder. */
const Loading = () => {
  const t = useT();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), LOADING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main class="ligungi-page ligungi-page--loading" aria-busy="true">
      <p class="ligungi-notice" role="status">
        {slow ? t.common.loading : ''}
      </p>
    </main>
  );
};

const NotLoaded = () => {
  const t = useT();
  return (
    <main class="ligungi-broken page-small box box-pad page">
      <div role="alert">
        <h1 class="box__top">{t.connection.loadFailed}</h1>
        <p>{t.connection.pageText}</p>
      </div>
      <div class="ligungi-actions">
        <button type="button" class="button" onClick={() => window.location.reload()}>
          {t.connection.retry}
        </button>
        <a class="button button-empty" href="/">
          {t.broken.home}
        </a>
      </div>
    </main>
  );
};

/**
 * The page `pick` takes from the module `load` imports. Once loaded it renders at once, so a page waited for before
 * (`loadRoute`) never shows the loading state.
 */
export const pageOnDemand = <M, P extends object>(load: () => Promise<M>, pick: (module: M) => ComponentType<P>): ComponentType<P> & PageOnDemand => {
  let Loaded: ComponentType<P> | null = null;
  let loading: Promise<void> | null = null;
  const start = (): Promise<void> => {
    loading ??= load().then(
      (module) => {
        Loaded = pick(module);
      },
      (error: unknown) => {
        // Asked for again the next time, such as once the connection is back.
        loading = null;
        throw error;
      },
    );
    return loading;
  };
  const Page = (props: P): VNode => {
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
    useEffect(() => {
      if (Loaded) return;
      let left = false;
      start().then(
        () => !left && setState('ready'),
        () => !left && !reloadOnce() && setState('failed'),
      );
      return () => {
        left = true;
      };
    }, []);
    if (Loaded) return <Loaded {...props} />;
    return state === 'failed' ? <NotLoaded /> : <Loading />;
  };
  const page = Object.assign(Page, { load: start });
  pages.add(page);
  return page;
};
