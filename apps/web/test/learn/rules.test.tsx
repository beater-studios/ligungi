// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LESSON_STAGES } from '@ligungi/content';
import { beforeEach, describe, expect, it } from 'vitest';
import { find, findAll, openSite, resetSite } from '../support/site.tsx';
import { faqItems } from '../../src/i18n/content/markdown.tsx';
import { loadAllPages, pageSource } from '../../src/i18n/content/pages.ts';
import { LANGS } from '../../src/i18n/languages.ts';
import { headHtml, pageFor } from '../../src/seo.ts';
import { getT } from '../../src/i18n/index.ts';

beforeEach(resetSite);

describe('the rules page', () => {
  it('answers the common questions about the rules, closed until opened, with links to the lessons that show them', async () => {
    await openSite('/learn');
    expect(findAll('.ligungi-learn__toc a').map((link) => link.textContent)).toContain('Common questions');
    const questions = findAll<HTMLDetailsElement>('#questions details');
    expect(questions).toHaveLength(faqItems(pageSource('en', 'questions')!).length);
    expect(questions.every((question) => !question.open)).toBe(true);
    expect(questions[0]!.querySelector('summary')?.textContent).toBe('My piece reaches 3 squares, but another piece is in the way. Can it pass over?');
    expect(find('#questions a[href="/lessons/jumpers/1"]').textContent).toBe('Try it in a lesson');
  });

  it('explains the game terms and the names the pieces go by', async () => {
    await openSite('/learn');
    expect(findAll('.ligungi-learn__toc a').map((link) => link.textContent)).toContain('Glossary');
    const terms = findAll('#glossary dt').map((dt) => dt.textContent);
    expect(terms).toHaveLength(14);
    expect(terms).toContain('Betrayal (寝返り, negaeri)');
    const rows = findAll<HTMLTableRowElement>('#glossary tbody tr');
    expect(rows).toHaveLength(14);
    const samurai = rows.find((row) => row.querySelector('th')?.textContent === 'Samurai')!;
    expect([...samurai.cells].map((cell) => cell.textContent)).toEqual(['侍', 'samurai', 'Samurai', 'Warrior']);
    expect(rows.find((row) => row.querySelector('th')?.textContent === 'Marshal')!.cells[3]!.textContent).toBe('');
  });

  it('moves to a section from the table of contents', async () => {
    await openSite('/learn');
    const link = findAll<HTMLAnchorElement>('.ligungi-learn__toc a').find((element) => element.getAttribute('href') === '#towers')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(click);
    // The router leaves it to the browser, which scrolls to the section.
    expect(click.defaultPrevented).toBe(false);
    expect(window.location.pathname).toBe('/learn');
  });

  it('links only to lessons that exist, in every language', async () => {
    await loadAllPages();
    for (const lang of LANGS) {
      const links = [...pageSource(lang, 'questions')!.matchAll(/\]\((\/lessons\/[^)]+)\)/g)].map(([, path]) => path!);
      expect(links.length, lang).toBeGreaterThan(0);
      for (const link of links) {
        const [, stage, exercise] = link.split('/').slice(1);
        const found = LESSON_STAGES.find((entry) => entry.id === stage);
        expect(found && Number(exercise) >= 1 && Number(exercise) <= found.exercises.length, `${lang} ${link}`).toBe(true);
      }
    }
  });

  it('gives search engines the questions as an FAQ', () => {
    const entries = [{ q: 'Can a single piece capture a tower of 2?', a: 'No.' }];
    const head = headHtml({ t: getT(), lang: 'en', page: pageFor('/learn')!, fixedLang: false, faq: entries });
    expect(head).toContain('"@type":"FAQPage"');
    expect(head).toContain('Can a single piece capture a tower of 2?');
  });
});
