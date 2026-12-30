// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { session } from '../../src/core/session.ts';
import { LATEST, loadNews, NEWS_SEEN_KEY, parseNews, RELEASES } from '../../src/news/news.ts';
import { NewsCard } from '../../src/news/NewsCard.tsx';
import { NEWS_SHOWN, NewsList } from '../../src/news/NewsList.tsx';
import { updatePrefs } from '../../src/prefs/prefs.ts';

const CONTENT = join(import.meta.dirname, '../../src/i18n/content');
const CHANGELOG = readFileSync(join(import.meta.dirname, '../../../../CHANGELOG.md'), 'utf8');
const textOf = (lang: string, version: string) => parseNews(readFileSync(`${CONTENT}/${lang}/news/${version}.md`, 'utf8'));

let root: HTMLElement;
const mount = (node: Parameters<typeof render>[0]) => {
  act(() => render(null, root));
  act(() => render(node, root));
};

beforeEach(async () => {
  root = document.body.appendChild(document.createElement('div'));
  session.set({ loaded: true, user: null, moderator: false });
  updatePrefs({ lang: 'en' });
  await loadNews('en', RELEASES);
});

afterEach(() => {
  act(() => render(null, root));
  root.remove();
  localStorage.clear();
});

describe('the news texts', () => {
  it('has each version of the list in English, Portuguese and Spanish, and no other', () => {
    for (const lang of ['en', 'pt', 'es']) {
      expect(readdirSync(`${CONTENT}/${lang}/news`).sort(), lang).toEqual(RELEASES.map(({ version }) => `${version}.md`).sort());
      for (const { version } of RELEASES) expect(textOf(lang, version), `${lang}/${version}`).not.toBeNull();
    }
  });

  it('follows the versions, dates and order of the changelog', () => {
    const at = RELEASES.map(({ version, date }) => CHANGELOG.indexOf(`## [${version}] - ${date}\n`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('refuses a text without a summary or with a link out of the site', () => {
    expect(parseNews('# Title\n\nSummary.\n\n- one')).toEqual({ title: 'Title', summary: 'Summary.', body: '- one' });
    expect(parseNews('# Title\n\n- one\n\n- two')).toBeNull();
    expect(parseNews('# Title\n\nSummary.\n\n- [one](https://example.com)')).toBeNull();
    expect(parseNews('')).toBeNull();
  });
});

describe('the news card on the home page', () => {
  it('shows the latest news, linking to the page, until closed', () => {
    mount(<NewsCard />);
    const link = root.querySelector<HTMLAnchorElement>('.ligungi-home__news h2 a')!;
    expect(link.textContent).toBe(textOf('en', LATEST.version)!.title);
    expect(link.getAttribute('href')).toBe('/news');
    act(() => root.querySelector<HTMLButtonElement>('.ligungi-home__news-close')!.click());
    expect(root.querySelector('.ligungi-home__news')).toBeNull();
    mount(<NewsCard />);
    expect(root.querySelector('.ligungi-home__news')).toBeNull();
  });

  it('comes back with the next news', () => {
    localStorage.setItem(NEWS_SEEN_KEY, RELEASES[1]!.version);
    mount(<NewsCard />);
    expect(root.querySelector('.ligungi-home__news')).not.toBeNull();
  });

  it('is gone once the news page was opened', () => {
    mount(<NewsList />);
    mount(<NewsCard />);
    expect(root.querySelector('.ligungi-home__news')).toBeNull();
  });

  it('waits for the session, so the prerendered page never has it', () => {
    session.set({ loaded: false, user: null, moderator: false });
    mount(<NewsCard />);
    expect(root.querySelector('.ligungi-home__news')).toBeNull();
  });
});

describe('the news page', () => {
  it('shows every version, with no button while there are few', () => {
    mount(<NewsList releases={RELEASES.slice(0, 3)} />);
    expect([...root.querySelectorAll('h2')].map((title) => title.textContent)).toEqual(RELEASES.slice(0, 3).map(({ version }) => textOf('en', version)!.title));
    expect(root.querySelector('.ligungi-news > .button')).toBeNull();
  });

  it('opens with the newest ones and shows the older ones on request, moving the focus to them', () => {
    const many = [LATEST, ...Array.from({ length: NEWS_SHOWN + 1 }, (_, i) => ({ version: `0.0.${i}`, date: '2026-11-12' }))];
    mount(<NewsList releases={many} />);
    expect(root.querySelectorAll('section')).toHaveLength(NEWS_SHOWN);
    act(() => root.querySelector<HTMLButtonElement>('.ligungi-news > .button')!.click());
    expect(root.querySelectorAll('section')).toHaveLength(many.length);
    expect(document.activeElement).toBe(root.querySelectorAll('section')[NEWS_SHOWN]);
    expect(root.querySelector('.ligungi-news > .button')).toBeNull();
  });

  it('says when a text could not be loaded, with a button to try again', async () => {
    const missing = [{ version: '0.0.99', date: '2026-11-12' }];
    await loadNews('en', missing);
    mount(<NewsList releases={missing} />);
    expect(root.querySelector('[role="alert"] button')).not.toBeNull();
  });
});
