// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';
import { createStore, useStore } from '../core/store.ts';
import { markdownProblems } from '../i18n/content/markdown.tsx';
import type { Lang } from '../i18n/languages.ts';
import { prefs, resolveLang } from '../prefs/prefs.ts';

export interface Release {
  /** The version in `CHANGELOG.md`, and the name of its text in each language (`i18n/content/<lang>/news/<version>.md`). */
  readonly version: string;
  readonly date: string;
}

/** The versions with something for players to know about, newest first; the ones with only small fixes stay in the changelog. */
export const RELEASES: readonly [Release, ...Release[]] = [
  { version: '0.32.0', date: '2026-12-31' },
  { version: '0.31.0', date: '2026-12-30' },
  { version: '0.30.1', date: '2026-12-29' },
  { version: '0.30.0', date: '2026-12-29' },
  { version: '0.29.0', date: '2026-12-29' },
  { version: '0.28.0', date: '2026-12-28' },
  { version: '0.27.0', date: '2026-12-23' },
];

export const LATEST = RELEASES[0];

export interface NewsText {
  readonly title: string;
  /** One sentence, for the card on the home page. */
  readonly summary: string;
  readonly body: string;
}

/** A text is `# title`, a paragraph with the summary and the highlights; `null` when it is not, or its links are not the site's. */
export const parseNews = (source: string): NewsText | null => {
  const [, title, summary, body] = /^# (.+)\n\n(?![-#>])(.+)\n\n([^]+)$/.exec(source.replace(/\r\n/g, '\n').trim()) ?? [];
  return title && summary && body && markdownProblems(source).length === 0 ? { title, summary, body } : null;
};

const FILES = import.meta.glob<string>('../i18n/content/*/news/*.md', { query: '?raw', import: 'default' });

const read = async (lang: Lang, version: string): Promise<NewsText | null> => {
  const file = FILES[`../i18n/content/${lang}/news/${version}.md`];
  return file ? parseNews(await file().catch(() => '')) : null;
};

/** What was read, by language and version; `null` for a text that could not be loaded. */
const loaded = new Map<string, NewsText | null>();
const loading = new Map<string, Promise<void>>();
const loads = createStore(0);

const loadOne = (lang: Lang, version: string): Promise<void> => {
  const key = `${lang}/${version}`;
  if (loaded.get(key)) return Promise.resolve();
  let promise = loading.get(key);
  if (!promise) {
    promise = (async () => {
      loaded.set(key, (await read(lang, version)) ?? (lang === 'en' ? null : await read('en', version)));
      loading.delete(key);
      loads.set((n) => n + 1);
    })();
    loading.set(key, promise);
  }
  return promise;
};

/** Fetches the texts not read yet, each one in English when the language has none. Never fails: what could not be read is tried again on the next call. */
export const loadNews = async (lang: Lang, releases: readonly Release[]): Promise<void> => {
  await Promise.all(releases.map(({ version }) => loadOne(lang, version)));
};

/** The texts of these versions in the reader's language: `undefined` while loading, `null` when it could not be loaded. */
export const useNews = (releases: readonly Release[]): ReadonlyArray<NewsText | null | undefined> => {
  const lang = resolveLang(useStore(prefs).lang);
  useStore(loads);
  useEffect(() => void loadNews(lang, releases), [lang, releases.length]);
  return releases.map(({ version }) => loaded.get(`${lang}/${version}`));
};

export const NEWS_SEEN_KEY = 'ligungi.news';

/** Whether this browser closed the card of the latest news, or opened the news page since it came out. */
export const newsSeen = (): boolean => {
  try {
    return localStorage.getItem(NEWS_SEEN_KEY) === LATEST.version;
  } catch {
    return false;
  }
};

export const markNewsSeen = (): void => {
  try {
    localStorage.setItem(NEWS_SEEN_KEY, LATEST.version);
  } catch {}
};
