// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LESSON_STAGE_IDS, PRACTICE_SECTIONS } from '@ligungi/content';
import { MODES } from '@ligungi/engine';
import type { Messages } from './i18n/index.ts';
import { LINKS, STUDIO } from './i18n/content/shared.tsx';
import { localeOf } from './i18n/languages.ts';
import { practiceGoalText } from './learn/practiceGoal.ts';
import { LANGS, type Lang } from './prefs/prefs.ts';
import { SITE_URL, SOURCE_URL } from './source.ts';

export type PageKey = Exclude<keyof Messages['seo']['pages'], 'default'>;

export interface PageText {
  readonly title: string;
  readonly description: string;
}

export interface Page {
  readonly path: string;
  /** The page itself, or the page a subpage belongs to (a lesson stage belongs to `lessons`). */
  readonly key: PageKey;
  /** File name of the prerendered HTML, a path for a subpage (the server maps the route back to it). */
  readonly slug: string;
  readonly text: (t: Messages) => PageText;
}

const slugOf = (path: string): string => (path === '/' ? 'home' : path.slice(1));

const MAIN_PAGES: readonly Page[] = (
  [
    ['/', 'home'],
    ['/lessons', 'lessons'],
    ['/learn', 'learn'],
    ['/learn/sheet', 'sheet'],
    ['/tour', 'tour'],
    ['/puzzles', 'puzzles'],
    ['/streak', 'streak'],
    ['/storm', 'storm'],
    ['/racer', 'racer'],
    ['/practice', 'practice'],
    ['/study', 'studies'],
    ['/coordinates', 'coordinates'],
    ['/explorer', 'explorer'],
    ['/games', 'gameSearch'],
    ['/computer', 'computer'],
    ['/analysis', 'analysis'],
    ['/editor', 'editor'],
    ['/tv', 'tv'],
    ['/arena', 'arena'],
    ['/swiss', 'swiss'],
    ['/players', 'players'],
    ['/ranking', 'ranking'],
    ['/achievements', 'achievements'],
    ['/events', 'events'],
    ['/about', 'about'],
    ['/news', 'news'],
    ['/faq', 'faq'],
    ['/contact', 'contact'],
    ['/costs', 'costs'],
    ['/lag', 'lag'],
    ['/platforms', 'platforms'],
    ['/sites', 'sites'],
    ['/mentions', 'mentions'],
    ['/press', 'press'],
    ['/terms', 'terms'],
    ['/privacy', 'privacy'],
    ['/accessibility', 'accessibility'],
  ] as const
).map(([path, key]) => ({ path, key, slug: slugOf(path), text: (t: Messages) => t.seo.pages[key] }));

/** Subpages whose list is fixed in the code: the lesson stages, the practice positions and the leaderboard of each mode. */
const SUBPAGES: readonly Page[] = [
  ...LESSON_STAGE_IDS.map((stage): Page => ({
    path: `/lessons/${stage}`,
    key: 'lessons',
    slug: `lessons/${stage}`,
    text: (t) => ({ title: t.seo.subpages.lesson(t.lessons.stages[stage].title), description: t.lessons.stages[stage].intro }),
  })),
  ...PRACTICE_SECTIONS.flatMap((section) =>
    section.positions.map((position): Page => {
      const name = (t: Messages) => t.practice.positions[position.id as keyof typeof t.practice.positions];
      return {
        path: `/practice/${position.id}`,
        key: 'practice',
        slug: `practice/${position.id}`,
        text: (t) => ({
          title: t.seo.subpages.practice(name(t)),
          description: `${name(t)}. ${practiceGoalText(t, position.goal)}. ${t.practice.sections[section.id].intro}`,
        }),
      };
    }),
  ),
  ...MODES.map((mode): Page => ({
    path: `/ranking/${mode}`,
    key: 'ranking',
    slug: `ranking/${mode}`,
    text: (t) => ({ title: t.seo.subpages.ranking(t.modes[mode]), description: t.seo.subpages.rankingDescription(t.modes[mode]) }),
  })),
  {
    path: '/ranking/puzzles',
    key: 'ranking',
    slug: 'ranking/puzzles',
    text: (t) => ({ title: t.seo.subpages.puzzleRanking, description: t.seo.subpages.puzzleRankingDescription }),
  },
];

/**
 * Public pages: prerendered at build in every language and listed in the sitemap. Every other route (games, profiles,
 * studies, settings) is served the shell and kept out of search results.
 */
export const PAGES: readonly Page[] = [...MAIN_PAGES, ...SUBPAGES];

/** Open Graph wants language_TERRITORY; the languages without a territory in their tag get their main one. */
const OG_TERRITORIES: Readonly<Record<string, string>> = { en: 'en_US', es: 'es_ES' };
const ogLocale = (lang: Lang): string => OG_TERRITORIES[lang] ?? localeOf(lang).replace('-', '_');

export const OG_IMAGE = { path: '/og.png', width: 1200, height: 630 } as const;

/** Address of a page. With a language it is the version fixed to that language (`?lang=`), declared by hreflang. */
export const pageUrl = (path: string, lang?: Lang): string => `${SITE_URL}${path}${lang ? `?lang=${lang}` : ''}`;

export const pageFor = (path: string): Page | undefined => PAGES.find((page) => page.path === path);

/** The public page a route is shown as: itself, or for a lesson exercise its stage, where the app sends a stage's link. */
const pageOf = (path: string): Page | undefined => pageFor(path) ?? pageFor(path.replace(/^(\/lessons\/[a-z]+)\/\d+$/, '$1'));

export interface HeadInfo extends PageText {
  readonly noindex: boolean;
}

/** Other routes under a public page (a TV channel, a puzzle) take that page's title and description. */
const SECTIONS: ReadonlyArray<readonly [RegExp, PageKey]> = [
  [/^\/tv\//, 'tv'],
  [/^\/puzzles\//, 'puzzles'],
  [/^\/practice\//, 'practice'],
  [/^\/lessons\//, 'lessons'],
  [/^\/ranking\//, 'ranking'],
  [/^\/study\//, 'studies'],
  [/^\/racer\//, 'racer'],
  [/^\/arena\/[A-Za-z0-9]{8}$/, 'arena'],
  [/^\/swiss\/[A-Za-z0-9]{8}$/, 'swiss'],
];

/** Routes kept out of search results still get a title of their own, so a tab or a history entry says what it is (WCAG 2.4.2). */
const TITLES: ReadonlyArray<readonly [RegExp, (t: Messages, match: RegExpExecArray) => string]> = [
  [/^\/settings$/, (t) => t.seo.titles.settings],
  [/^\/holidays$/, (t) => t.seo.titles.holidays],
  [/^\/wrapped$/, (t) => t.seo.titles.wrapped],
  [/^\/login$/, (t) => t.seo.titles.login],
  [/^\/signup$/, (t) => t.seo.titles.signup],
  [/^\/account\/forgot$/, (t) => t.seo.titles.forgot],
  [/^\/account\/reset$/, (t) => t.seo.titles.reset],
  [/^\/account\/verify$/, (t) => t.seo.titles.verify],
  [/^\/account(\/[a-z]+)?$/, (t) => t.seo.titles.account],
  [/^\/friends$/, (t) => t.seo.titles.friends],
  [/^\/arena(\/[A-Za-z0-9]{8})?\/overlay$/, (t) => `${t.arenaOverlay.title} · ligungi`],
  [/^\/arena\/season(\/[^/]+)?$/, (t) => t.seo.titles.season],
  [/^\/@\/([^/]+)\/insights$/, (t, match) => t.seo.titles.insights(match[1]!)],
  [/^\/@\/([^/]+)\/overlay$/, (t, match) => `${t.overlay.title(match[1]!)} · ligungi`],
  [/^\/@\/([^/]+)$/, (t, match) => t.seo.titles.profile(match[1]!)],
  [/^\/challenge\/[^/]+$/, (t) => t.seo.titles.challenge],
  [/^\/scheduled\/[^/]+$/, (t) => t.seo.titles.scheduled],
  [/^\/mod$/, (t) => t.seo.titles.moderation],
  [/^\/[A-Za-z0-9]{8}$/, (t) => t.seo.titles.game],
];

const titleOf = (t: Messages, path: string, found: boolean): string | undefined => {
  if (!found) return t.seo.titles.notFound;
  for (const [pattern, title] of TITLES) {
    const match = pattern.exec(path);
    if (match) return title(t, match);
  }
  return undefined;
};

/**
 * Title and description of any route; routes without their own text get the site defaults. Only the prerendered pages
 * are indexed, as the shell the server gives every other route says.
 */
export const headInfo = (t: Messages, path: string, found: boolean): HeadInfo => {
  const page = pageOf(path);
  const key = SECTIONS.find(([pattern]) => pattern.test(path))?.[1];
  const text = page?.text(t) ?? t.seo.pages[key ?? 'default'];
  const title = page ? undefined : titleOf(t, path, found);
  return { ...text, ...(title ? { title } : {}), noindex: !found || !page };
};

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** JSON inside <script>: `<` is escaped so the text can never close the element. */
const jsonLd = (data: object): string => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

const organization = { '@type': 'Organization', name: 'Beater Studios', url: STUDIO, sameAs: [LINKS.youtube] };

/** Structured data of the home page: the site, the game it offers and who publishes it. */
const homeData = (t: Messages, lang: Lang): object => ({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      name: 'ligungi',
      url: `${SITE_URL}/`,
      inLanguage: LANGS.map(localeOf),
      description: t.seo.pages.default.description,
      publisher: organization,
    },
    {
      '@type': 'WebApplication',
      name: 'ligungi',
      url: `${SITE_URL}/`,
      description: t.seo.pages.home.description,
      applicationCategory: 'GameApplication',
      genre: 'Board game',
      operatingSystem: 'Any (web browser)',
      inLanguage: localeOf(lang),
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
      license: LINKS.agpl,
      codeRepository: SOURCE_URL,
      sameAs: [SOURCE_URL, LINKS.alternativeTo, LINKS.discord, LINKS.indieDb, LINKS.twitch, LINKS.x, LINKS.instagram, LINKS.microsoftStore],
      publisher: organization,
      // schema.org accessibility properties; only what the screen reader mode really offers is claimed.
      accessibilityAPI: 'ARIA',
      accessibilitySummary:
        'The site can be used with a screen reader: a screen reader mode announces every move in words, takes typed moves and questions about the position, and offers a board moved through with the arrow keys, on every screen with a board (games, TV, analysis, studies, the board editor, lessons, puzzles, practice and the coordinate trainer).',
    },
  ],
});

const faqData = (entries: ReadonlyArray<{ q: string; a: string }>): object => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: entries.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});

export interface HeadOptions {
  readonly t: Messages;
  readonly lang: Lang;
  readonly page: Page | null;
  /** True for the `?lang=` version of a page, false for the version chosen from the browser language. */
  readonly fixedLang: boolean;
  /** Plain-text questions and answers of the FAQ page, or of the rules questions on the rules page. */
  readonly faq?: ReadonlyArray<{ q: string; a: string }>;
}

/** The <head> tags a crawler needs: title, description, canonical, hreflang, Open Graph, Twitter and JSON-LD. */
export const headHtml = ({ t, lang, page, fixedLang, faq }: HeadOptions): string => {
  const { title, description } = page?.text(t) ?? t.seo.pages.default;
  const tags = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    // The shell of the routes that are not prerendered (games, profiles, settings): kept out of search results.
    ...(page ? [] : [`<meta name="robots" content="noindex" />`]),
    `<meta property="og:site_name" content="ligungi" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:image" content="${SITE_URL}${OG_IMAGE.path}" />`,
    `<meta property="og:image:width" content="${OG_IMAGE.width}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE.height}" />`,
    `<meta property="og:image:alt" content="${escape(t.seo.imageAlt)}" />`,
    `<meta property="og:locale" content="${ogLocale(lang)}" />`,
    ...LANGS.filter((code) => code !== lang).map((code) => `<meta property="og:locale:alternate" content="${ogLocale(code)}" />`),
    `<meta name="twitter:card" content="summary_large_image" />`,
  ];
  if (page) {
    const canonical = pageUrl(page.path, fixedLang ? lang : undefined);
    tags.push(
      `<link rel="canonical" href="${canonical}" />`,
      `<meta property="og:url" content="${canonical}" />`,
      ...LANGS.map((code) => `<link rel="alternate" hreflang="${localeOf(code)}" href="${pageUrl(page.path, code)}" />`),
      `<link rel="alternate" hreflang="x-default" href="${pageUrl(page.path)}" />`,
    );
    if (page.key === 'home') tags.push(jsonLd(homeData(t, lang)));
    if ((page.key === 'faq' || page.key === 'learn') && faq?.length) tags.push(jsonLd(faqData(faq)));
  }
  return tags.join('\n    ');
};

/** Keeps the document head in step with client-side navigation (title, description, robots and canonical). */
export const applyHead = (t: Messages, path: string, found: boolean): void => {
  const { title, description, noindex } = headInfo(t, path, found);
  document.title = title;
  setMeta('name', 'description', description);
  setMeta('name', 'robots', noindex ? 'noindex' : null);
  const page = pageOf(path);
  const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (page) {
    const params = new URLSearchParams(window.location.search);
    const fixed = params.get('lang');
    const canonical = pageUrl(
      page.path,
      LANGS.find((code) => code === fixed),
    );
    if (link) link.href = canonical;
    else document.head.append(Object.assign(document.createElement('link'), { rel: 'canonical', href: canonical }));
  } else link?.remove();
};

const setMeta = (attr: 'name' | 'property', key: string, content: string | null): void => {
  let meta = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (content === null) return void meta?.remove();
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attr, key);
    document.head.append(meta);
  }
  meta.content = content;
};
