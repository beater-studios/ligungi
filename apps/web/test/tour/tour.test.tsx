// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, me } from '../support/fixtures.ts';
import { loadAllLanguages, messagesFor } from '../../src/i18n/index.ts';
import { LANGS } from '../../src/i18n/languages.ts';
import { startTour, tourState } from '../../src/tour/tour.ts';
import { TOUR_IDS, TOURS, stepTarget, stepText } from '../../src/tour/tours.ts';

beforeEach(resetSite);

const card = () => document.querySelector('.ligungi-tour__card');
const title = () => card()?.querySelector('h2')?.textContent;
const button = (label: string) => findAll<HTMLButtonElement>('.ligungi-tour__card button').find((element) => element.textContent === label);
const home = () => server.get('/api/lobby', { seeks: [], playing: 0, online: 1 });

describe('the site tours', () => {
  it('offers the first tour to a new account, which can put it off', async () => {
    server.post('/api/signup', { user: ALICE }).get('/api/me', me(ALICE));
    home();
    await openSite('/signup');
    await type(find<HTMLInputElement>('#auth-username'), 'alice');
    await type(find<HTMLInputElement>('#auth-password'), 'correct horse');
    await type(find<HTMLInputElement>('#auth-birth-date'), '1990-05-17');
    await submit(find('form'));
    const offer = find('.ligungi-modal');
    expect(offer.textContent).toContain('Welcome to ligungi, alice!');
    expect(offer.querySelector('a[href="/tour"]')).not.toBeNull();
    await click(findAll<HTMLButtonElement>('.ligungi-modal button').find((element) => element.textContent === 'Not now'));
    expect(document.querySelector('.ligungi-modal')).toBeNull();
    expect(card()).toBeNull();
  });

  it('offers no tour to an account created on the way to something else, as a challenge', async () => {
    server.post('/api/signup', { user: ALICE }).get('/api/me', me(ALICE));
    await openSite('/signup?next=/settings');
    await type(find<HTMLInputElement>('#auth-username'), 'alice');
    await type(find<HTMLInputElement>('#auth-password'), 'correct horse');
    await type(find<HTMLInputElement>('#auth-birth-date'), '1990-05-17');
    await submit(find('form'));
    expect(window.location.pathname).toBe('/settings');
    expect(document.querySelector('.ligungi-modal')).toBeNull();
  });

  it('walks through the first steps, moves on when the player clicks what a step asks, and marks the tour done', async () => {
    home();
    await openSite('/tour', { account: ALICE });
    expect(find('.ligungi-tours__item').textContent).toContain('7 steps · starts on: Home page');
    await click(findAll<HTMLButtonElement>('.ligungi-tours__item button')[0]);
    await settle();
    expect(window.location.pathname).toBe('/');
    expect(title()).toBe('Quick game');
    expect(card()?.textContent).toContain('1 of 7');
    await click(button('Next'));
    expect(title()).toBe('Create a game');
    await click(button('Next'));
    // An action step has no Next: clicking the lit element moves on, after it does its own work.
    expect(title()).toBe('Open games');
    expect(button('Next')).toBeUndefined();
    expect(find('.ligungi-tour__hint').textContent).toBe('Click Correspondence to continue.');
    const tab = find<HTMLButtonElement>('[data-tour="open"]');
    expect(document.activeElement).toBe(tab);
    await click(tab);
    await settle();
    expect(tab.getAttribute('aria-pressed')).toBe('true');
    expect(title()).toBe('The menu');
    await click(button('Back'));
    expect(title()).toBe('Open games');
    await click(tab);
    await settle();
    expect(title()).toBe('The menu');
    for (const next of ['Notifications', 'Your account', 'Site tours']) {
      await click(button('Next'));
      expect(title()).toBe(next);
    }
    await click(button('Done'));
    expect(card()).toBeNull();
    expect(JSON.parse(localStorage.getItem('ligungi.tours') ?? '[]')).toEqual(['start']);
    await act(() => navigateTo('/tour'));
    expect(find('.ligungi-tours__done').textContent).toBe('Done');
    expect(findAll<HTMLButtonElement>('.ligungi-tours__item button')[0]!.textContent).toBe('Take it again');
  });

  it('leaves out for a visitor the steps about what only an account has', async () => {
    home();
    await openSite('/tour');
    expect(find('.ligungi-tours__item').textContent).toContain('5 steps');
    await click(findAll<HTMLButtonElement>('.ligungi-tours__item button')[0]);
    await settle();
    for (const next of ['Create a game', 'Open games']) {
      await click(button('Next'));
      expect(title()).toBe(next);
    }
    await click(find('[data-tour="open"]'));
    await settle();
    expect(title()).toBe('The menu');
    await click(button('Next'));
    expect(title()).toBe('Site tours');
    expect(card()?.textContent).toContain('5 of 5');
  });

  it('ends with Escape, with the close button, or when the player leaves the page', async () => {
    home();
    await openSite('/', { account: ALICE });
    act(() => startTour('start'));
    await settle();
    expect(card()).not.toBeNull();
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(card()).toBeNull();

    act(() => startTour('start'));
    await settle();
    await click(find('.ligungi-tour__close'));
    expect(tourState.get()).toBeNull();

    act(() => startTour('start'));
    await settle();
    await act(() => navigateTo('/learn'));
    expect(tourState.get()).toBeNull();
    expect(localStorage.getItem('ligungi.tours')).toBeNull();
  });

  it('has the words of every step in each language, and finds every element it lights on its page', async () => {
    await loadAllLanguages();
    for (const id of TOUR_IDS)
      for (const lang of LANGS) for (const step of TOURS[id].steps) expect(stepText(messagesFor(lang), id, step), `${lang} ${step.id}`).toBeDefined();
    home();
    for (const id of TOUR_IDS) {
      await openSite(TOURS[id].path, { account: ALICE });
      await settle();
      for (const step of TOURS[id].steps) expect(stepTarget(step), step.id).not.toBeNull();
    }
  });
});

const navigateTo = async (path: string) => {
  const { navigate } = await import('../../src/core/router.ts');
  navigate(path);
  await settle();
};
