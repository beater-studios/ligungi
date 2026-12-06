// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeAll, describe, expect, it } from 'vitest';
import { matchRoute } from '../src/core/router.ts';
import { loadAllLanguages, messagesFor } from '../src/i18n/messages.ts';
import { LANGS } from '../src/i18n/languages.ts';
import { ROUTES } from '../src/routes.tsx';
import { PAGES, applyHead, headHtml, headInfo, pageFor } from '../src/seo.ts';

beforeAll(() => loadAllLanguages());

describe('search engine pages', () => {
  it('lists every lesson stage, practice position and mode leaderboard, each reached by a route', () => {
    for (const path of ['/lessons/towers', '/practice/endgame-lancers', '/ranking/advanced']) expect(pageFor(path)).toBeDefined();
    for (const page of PAGES) expect(matchRoute(ROUTES, page.path), page.path).toBeDefined();
    expect(new Set(PAGES.map((page) => page.slug)).size).toBe(PAGES.length);
  });

  it('gives each page its own title and description in every language', () => {
    for (const lang of LANGS) {
      const t = messagesFor(lang);
      const texts = PAGES.map((page) => page.text(t));
      expect(new Set(texts.map((text) => text.title)).size, lang).toBe(PAGES.length);
      expect(new Set(texts.map((text) => text.description)).size, lang).toBe(PAGES.length);
    }
  });

  it('keeps only the prerendered pages in search results', () => {
    const t = messagesFor('en');
    for (const path of ['/', '/faq', '/lessons/towers', '/ranking/intro']) expect(headInfo(t, path, true).noindex, path).toBe(false);
    for (const path of ['/@/someone', '/abcd1234', '/tv/best', '/settings']) expect(headInfo(t, path, true).noindex, path).toBe(true);
    expect(headInfo(t, '/faq', false).noindex).toBe(true);
    expect(headHtml({ t, lang: 'en', page: null, fixedLang: false })).toContain('<meta name="robots" content="noindex" />');
    const towers = headHtml({ t, lang: 'en', page: pageFor('/lessons/towers')!, fixedLang: true });
    expect(towers).not.toContain('noindex');
    expect(towers).toContain('<link rel="canonical" href="https://ligungi.org/lessons/towers?lang=en" />');
    expect(towers).toContain(`<title>${t.seo.subpages.lesson(t.lessons.stages.towers.title)}</title>`);
  });

  it('shows a lesson exercise as its stage, where the stage link leads', () => {
    const t = messagesFor('en');
    expect(headInfo(t, '/lessons/towers/2', true)).toEqual({ ...pageFor('/lessons/towers')!.text(t), noindex: false });
    applyHead(t, '/lessons/towers/2', true);
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe('https://ligungi.org/lessons/towers');
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
    applyHead(t, '/abcd1234', true);
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content).toBe('noindex');
  });
});
