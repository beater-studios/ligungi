// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';
import { COSTS_UPDATED, CostsSupport, CostsTable } from '../costs/Costs.tsx';
import { CookiePreferences } from '../layout/Consent.tsx';
import { ACCESSIBILITY_UPDATED, LEGAL_UPDATED, usePage } from '../i18n/content/index.ts';
import { faqItems, Markdown } from '../i18n/content/markdown.tsx';
import { useT } from '../i18n/index.ts';
import { LagPanel, LagRegions } from '../lag/Lag.tsx';
import { NewsList } from '../news/NewsList.tsx';
import { PressAssets } from './PressKit.tsx';

export const INFO_KINDS = ['about', 'news', 'faq', 'contact', 'costs', 'lag', 'sites', 'mentions', 'press', 'terms', 'privacy', 'accessibility'] as const;
export type InfoKind = (typeof INFO_KINDS)[number];

export const isInfoKind = (value: string): value is InfoKind => (INFO_KINDS as readonly string[]).includes(value);

/** The pages that say when they were last updated. */
const UPDATED: Partial<Record<InfoKind, string>> = {
  terms: LEGAL_UPDATED,
  privacy: LEGAL_UPDATED,
  accessibility: ACCESSIBILITY_UPDATED,
  costs: COSTS_UPDATED,
};

const LongPageBody = ({ kind }: { kind: Exclude<InfoKind, 'news'> }) => {
  const source = usePage(kind);
  const sources = usePage('sources');
  if (source === null) return null;
  return kind === 'faq' ? (
    <div class="ligungi-faq">
      {faqItems(source).map((item, index) => (
        <details key={item.q} open={index === 0}>
          <summary>{item.q}</summary>
          <div class="ligungi-faq__answer">
            <Markdown source={item.a} />
          </div>
        </details>
      ))}
    </div>
  ) : (
    <Markdown
      source={source}
      sources={sources !== null && <Markdown source={sources} />}
      assets={kind === 'press' && <PressAssets />}
      costs={kind === 'costs' && <CostsTable />}
      {...(kind === 'sites' || kind === 'mentions' ? { listClass: 'ligungi-sites' } : {})}
    />
  );
};

/** About, what's new, FAQ, contact, the costs, the connection, friendly sites, mentions, the press kit, legal pages and the accessibility statement: a menu between them beside (on phones above) the article. */
export const InfoPage = ({ kind }: { kind: InfoKind }) => {
  const t = useT();
  const updated = UPDATED[kind];
  // On phones the menu is a row that scrolls sideways: centre the current page's chip by scrolling the row only, never the page.
  useEffect(() => {
    const menu = document.querySelector<HTMLElement>('.ligungi-info__menu');
    const active = menu?.querySelector<HTMLElement>('a.active');
    if (menu && active) menu.scrollLeft = active.offsetLeft - menu.offsetLeft - (menu.clientWidth - active.offsetWidth) / 2;
  }, [kind]);
  return (
    <main class="ligungi-page ligungi-info">
      <nav class="ligungi-card ligungi-info__menu" aria-label={t.info.pages}>
        {INFO_KINDS.map((k) => (
          <a key={k} class={k === kind ? 'active' : ''} href={`/${k}`} aria-current={k === kind ? 'page' : undefined}>
            {t.nav[k]}
          </a>
        ))}
      </nav>
      <article class="ligungi-card ligungi-info__article">
        <h1>{t.nav[kind]}</h1>
        {updated && (
          <p class="ligungi-notice">
            {t.info.updated(new Date(`${updated}T12:00:00Z`).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))}
          </p>
        )}
        {kind === 'news' && <p class="ligungi-notice">{t.news.intro}</p>}
        <div class="ligungi-info__body">
          {kind === 'lag' && <LagPanel />}
          {kind === 'news' ? <NewsList /> : <LongPageBody kind={kind} />}
          {kind === 'lag' && <LagRegions />}
          {kind === 'costs' && <CostsSupport />}
          {kind === 'privacy' && <CookiePreferences />}
        </div>
      </article>
    </main>
  );
};
