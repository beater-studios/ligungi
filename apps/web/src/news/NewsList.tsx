// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore } from '../core/store.ts';
import { Markdown } from '../i18n/content/markdown.tsx';
import { useT } from '../i18n/index.ts';
import { prefs, resolveLang } from '../prefs/prefs.ts';
import { loadNews, markNewsSeen, RELEASES, useNews, type Release } from './news.ts';

/** How many versions the page opens with; a button shows the older ones. */
export const NEWS_SHOWN = 10;

/** The news page's content: what changed in each version, newest first. */
export const NewsList = ({ releases = RELEASES }: { releases?: readonly Release[] }) => {
  const t = useT();
  const lang = resolveLang(useStore(prefs).lang);
  const [all, setAll] = useState(false);
  const shown = all ? releases : releases.slice(0, NEWS_SHOWN);
  const texts = useNews(shown);
  const list = useRef<HTMLDivElement>(null);
  useEffect(markNewsSeen, []);
  // The button is gone once pressed, so the focus goes on to the first of the older ones.
  useEffect(() => {
    if (all) list.current?.querySelectorAll<HTMLElement>('section')[NEWS_SHOWN]?.focus();
  }, [all]);
  return (
    <div class="ligungi-news" ref={list}>
      {shown.map(({ version, date }, index) => {
        const text = texts[index];
        return (
          <section key={version} tabIndex={-1} {...(text ? { 'aria-labelledby': `news-${version}` } : {})}>
            <p class="ligungi-news__date">
              {t.news.version(
                new Date(`${date}T12:00:00Z`).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
                version.replace(/\.0$/, ''),
              )}
            </p>
            {text && (
              <>
                <h2 id={`news-${version}`}>{text.title}</h2>
                <Markdown source={text.body} />
              </>
            )}
          </section>
        );
      })}
      {texts.includes(null) && (
        <p role="alert">
          {t.news.failed}{' '}
          <button type="button" class="button button-empty" onClick={() => void loadNews(lang, shown)}>
            {t.connection.retry}
          </button>
        </p>
      )}
      {shown.length < releases.length && (
        <button type="button" class="button button-empty" onClick={() => setAll(true)}>
          {t.news.older}
        </button>
      )}
    </div>
  );
};
