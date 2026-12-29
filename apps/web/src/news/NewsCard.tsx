// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'preact/hooks';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { LATEST, markNewsSeen, newsSeen, useNews, type NewsText } from './news.ts';

/** The card itself, also shown on the design page. The title's link covers it whole, so a click anywhere opens the page. */
export const NewsCardView = ({ date, text, onClose }: { date: string; text: Pick<NewsText, 'title' | 'summary'>; onClose: () => void }) => {
  const t = useT();
  return (
    <section class="ligungi-card ligungi-home__news" aria-labelledby="home-news-title">
      <button type="button" class="ligungi-home__news-close" aria-label={t.common.close} title={t.common.close} data-icon={icons.X} onClick={onClose} />
      <p class="ligungi-home__news-date">
        {t.nav.news} · {new Date(`${date}T12:00:00Z`).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })}
      </p>
      <h2 id="home-news-title">
        <a href="/news">{text.title}</a>
      </h2>
      <p>{text.summary}</p>
      <span class="ligungi-home__news-more" aria-hidden="true">
        {t.news.open}
      </span>
    </section>
  );
};

/**
 * The latest news on the home page, until this browser closes it or opens the news page; the next news brings it back.
 * It waits for the session, like the other cards that depend on the browser, so the prerendered page never has it.
 */
export const NewsCard = () => {
  const { loaded } = useStore(session);
  const [hidden, setHidden] = useState(newsSeen);
  const [text] = useNews(hidden ? [] : [LATEST]);
  if (hidden || !loaded || !text) return null;
  const close = () => {
    markNewsSeen();
    setHidden(true);
  };
  return <NewsCardView date={LATEST.date} text={text} onClose={close} />;
};
