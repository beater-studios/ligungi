// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Build-time entry (vite build --ssr), never shipped to browsers: renders the public pages to HTML so crawlers and
 * link previews that do not run JavaScript still see the content. scripts/prerender.ts drives it.
 */
import type { VNode } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { App } from './app.tsx';
import { consent } from './layout/consent.ts';
import { loadAllPages, pageSource } from './i18n/content/index.ts';
import { faqItems, Markdown } from './i18n/content/markdown.tsx';
import { loadAllLanguages, messagesFor } from './i18n/index.ts';
import { localeOf } from './i18n/languages.ts';
import { loadNews, RELEASES } from './news/news.ts';
import { LANGS, prefs, type Lang } from './prefs/prefs.ts';
import { loadEveryPage } from './core/page.tsx';
import { navigate } from './core/router.ts';
import { PAGES, headHtml, pageUrl, type Page } from './seo.ts';
import { SITE_URL, SOURCE_URL } from './source.ts';

export { LANGS, PAGES, SITE_URL, SOURCE_URL, localeOf, pageUrl };

/** Loads every page and every language's messages; call it before rendering. */
export const ready = (): Promise<unknown> =>
  Promise.all([loadEveryPage(), loadAllLanguages(), loadAllPages(), ...LANGS.map((lang) => loadNews(lang, RELEASES))]);

// Crawlers never answer the cookie notice; keep it out of the indexed text.
consent.set('rejected');

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

const plainText = (node: VNode | string): string =>
  (typeof node === 'string' ? node : renderToString(node))
    // Without its tags, a block would run into the next one, and a table's cells into each other.
    .replace(/<\/t[hd]>(?=<t[hd])|<td\/>/g, ' | ')
    .replace(/<\/(p|li|h3|tr)>/g, '$& ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();

export interface Rendered {
  readonly lang: string;
  readonly head: string;
  readonly body: string;
}

export const renderPage = (page: Page, lang: Lang, fixedLang: boolean): Rendered => {
  prefs.set({ ...prefs.get(), lang });
  navigate(page.path, false, false);
  const t = messagesFor(lang);
  const questions = page.key === 'faq' ? 'faq' : page.key === 'learn' ? 'questions' : null;
  const faq = questions ? faqItems(pageSource(lang, questions) ?? '').map(({ q, a }) => ({ q, a: plainText(<Markdown source={a} />) })) : undefined;
  return {
    lang: localeOf(lang),
    head: headHtml({ t, lang, page, fixedLang, ...(faq ? { faq } : {}) }),
    body: renderToString(<App />),
  };
};

export { OFFLINE_PAGES } from './offline.ts';

/** The texts of the "no connection" page that the service worker shows when a page cannot load. */
export const offlineTexts = (lang: Lang): OfflineTexts => {
  const t = messagesFor(lang);
  return {
    lang: localeOf(lang),
    pageTitle: t.connection.pageTitle,
    pageText: t.connection.pageText,
    retry: t.connection.retry,
    offlineWorks: t.connection.offlineWorks,
    links: [
      { href: '/computer', label: t.nav.playComputer },
      { href: '/lessons', label: t.nav.lessons },
      { href: '/analysis', label: t.nav.analysis },
      { href: '/learn', label: t.nav.rules },
    ],
  };
};

/** Where the player's name goes in `PushTexts`; the service worker puts the name in its place. */
const NAME_SLOT = '\u0001';

/** The texts of the notifications shown with the site closed (Web Push), which the service worker builds from a push. */
export const pushTexts = (lang: Lang): PushTexts => {
  const t = messagesFor(lang);
  return {
    lang: localeOf(lang),
    turn: t.nav.turnAgainst(NAME_SLOT),
    challenge: t.notify.challenge(NAME_SLOT),
    scheduledHour: t.notify.scheduledHour(NAME_SLOT),
    scheduledSoon: t.notify.scheduledSoon(NAME_SLOT),
    arenaStarted: t.notify.arenaStarted,
    swissRound: t.notify.swissRound(NAME_SLOT),
    anonymous: t.common.anonymous,
    modes: t.modes,
  };
};

export interface PushTexts {
  readonly lang: string;
  readonly turn: string;
  readonly challenge: string;
  readonly scheduledHour: string;
  readonly scheduledSoon: string;
  readonly arenaStarted: string;
  readonly swissRound: string;
  readonly anonymous: string;
  readonly modes: Readonly<Record<string, string>>;
}

export interface OfflineTexts {
  readonly lang: string;
  readonly pageTitle: string;
  readonly pageText: string;
  readonly retry: string;
  readonly offlineWorks: string;
  readonly links: ReadonlyArray<{ readonly href: string; readonly label: string }>;
}

/** Head of routes that are not prerendered (profiles, games): the language is right, the body stays empty. */
export const renderShell = (lang: Lang): Rendered => ({
  lang: localeOf(lang),
  head: headHtml({ t: messagesFor(lang), lang, page: null, fixedLang: false }),
  body: '',
});
