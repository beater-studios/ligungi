// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, computer, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, me } from '../support/fixtures.ts';
import { loadAllLanguages, messagesFor } from '../../src/i18n/index.ts';
import { LANGS } from '../../src/i18n/languages.ts';
import { session } from '../../src/core/session.ts';
import { startTour, tourState } from '../../src/tour/tour.ts';
import { TOUR_IDS, TOURS, stepTarget, stepText, type TourId } from '../../src/tour/tours.ts';
import { legalMoves, moveToString, parseFen } from '@ligungi/engine';
import { PUZZLES } from '@ligungi/content/puzzles';
import type { ArenaView } from '@ligungi/protocol';

const ARENA: ArenaView = {
  id: 'arena001',
  status: 'created',
  mode: 'advanced',
  timeControl: { initial: 600, increment: 5 },
  rated: true,
  durationMinutes: 120,
  minPlayers: 4,
  startsAt: Date.now() + 86_400_000,
  startedAt: null,
  endsAt: null,
  finishedAt: null,
  season: 'S0',
  players: 0,
  standings: [],
  games: [],
  you: { joined: false, paused: false, game: null, wait: null },
};

beforeEach(resetSite);
afterEach(() => vi.useRealTimers());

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
    await type(find<HTMLInputElement>('#auth-email'), 'alice@example.com');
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
    await type(find<HTMLInputElement>('#auth-email'), 'alice@example.com');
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

  it('has the words of every step in each language, and finds every element of the first tour on its page', async () => {
    await loadAllLanguages();
    for (const id of TOUR_IDS)
      for (const lang of LANGS) for (const step of TOURS[id].steps) expect(stepText(messagesFor(lang), id, step), `${lang} ${id} ${step.id}`).toBeDefined();
    home();
    await openSite(TOURS.start.path, { account: ALICE });
    await settle();
    for (const step of TOURS.start.steps) expect(stepTarget(step), step.id).not.toBeNull();
  });

  /** Runs a tour from its first step, checking each title, clicking where a step asks and Next elsewhere, then Done. */
  const walk = async (id: TourId, titles: readonly string[]) => {
    act(() => startTour(id));
    await settle(10);
    for (const [index, expected] of titles.entries()) {
      expect(title(), `step ${index + 1}`).toBe(expected);
      const step = TOURS[id].steps[index]!;
      if (index === titles.length - 1) await click(button('Done'));
      else if (step.action) await click(stepTarget(step));
      else await click(button('Next'));
      await settle(10);
    }
    expect(card()).toBeNull();
    expect(JSON.parse(localStorage.getItem('ligungi.tours') ?? '[]')).toContain(id);
  };

  it('plays a game against the computer through its tour, from the form to the game', async () => {
    computer.answer = ({ fen }) => moveToString(legalMoves(parseFen(fen))[0]!);
    await openSite('/computer');
    await walk('game', ["The computer's strength", 'The mode', 'Start', 'The board', 'Pieces in hand', 'The tower panel', 'The moves', 'Game actions']);
  });

  it('ends when the account signs out or changes, since the steps are no longer the same', async () => {
    home();
    for (const step of [TOURS.start.steps.length - 1, 0]) {
      await openSite('/', { account: ALICE });
      act(() => tourState.set({ kind: 'running', id: 'start', step }));
      await settle();
      expect(tourState.get()).not.toBeNull();
      act(() => session.set({ loaded: true, user: null, moderator: false }));
      await settle();
      expect(tourState.get()).toBeNull();
      expect(document.querySelector('.ligungi-tour')).toBeNull();
    }
  });

  it('goes back only to steps still on the page: none once the game has started, and over a block the Arena no longer shows', async () => {
    computer.answer = ({ fen }) => moveToString(legalMoves(parseFen(fen))[0]!);
    await openSite('/computer');
    act(() => startTour('game'));
    await settle(10);
    await click(button('Next'));
    await click(button('Next'));
    await click(stepTarget(TOURS.game.steps[2]!));
    await settle(10);
    expect(title()).toBe('The board');
    expect(button('Back')).toBeUndefined();
    await click(button('Next'));
    await click(button('Back'));
    expect(title()).toBe('The board');

    server.get('/api/arena', { current: { ...ARENA, status: 'started', startedAt: Date.now(), endsAt: Date.now() + 3_600_000 }, recent: [] });
    await openSite('/arena', { account: ALICE });
    await settle(10);
    act(() => startTour('arena'));
    await settle(10);
    while (title() !== 'Who plays') {
      await click(button('Next'));
      await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
      await settle();
    }
    expect(document.querySelector('.ligungi-arena__facts')).toBeNull();
    await click(button('Back'));
    expect(title()).toBe('Join');
  });

  it('walks through the puzzles, the analysis board, the Arena and the preferences', async () => {
    server.get('/api/puzzles/next', { id: PUZZLES[0]!.id }).get('/api/puzzles/:id', (_, { id = '' }) => ({ id, rating: 1500, plays: 3, attempt: null }));
    await openSite('/puzzles', { account: ALICE });
    await settle(10);
    await walk('train', ['The goal', 'Play the solution', 'Stuck?', 'Themes and modes', 'More ways to train']);

    await openSite('/analysis');
    await walk('analysis', ['Free board', 'Moves and variations', 'Controls', 'Positions and records']);

    server.get('/api/arena', { current: ARENA, recent: [] });
    await openSite('/arena', { account: ALICE });
    await settle(10);
    await walk('arena', ["This week's Arena", 'How it works', 'Join', 'Players and prizes', 'Who plays']);

    await openSite('/settings');
    await walk('settings', ['Your settings', 'Appearance', 'During a game', 'How moves are written', 'Accessibility']);
  });

  it('follows an element the page draws again, and passes over one it takes away', async () => {
    home();
    await openSite('/', { account: ALICE });
    act(() => startTour('start'));
    await settle();
    expect(title()).toBe('Quick game');
    const lit = stepTarget(TOURS.start.steps[0]!)!;
    const again = lit.cloneNode(true) as HTMLElement;
    vi.spyOn(again, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, 300, 40));
    act(() => lit.replaceWith(again));
    await settle();
    expect(title()).toBe('Quick game');
    expect(find('.ligungi-tour__ring').style.left).toBe('94px');

    again.remove();
    await vi.waitFor(
      async () => {
        await settle(1);
        expect(title()).toBe('Create a game');
      },
      { timeout: 4000 },
    );
  });

  /** The puzzles page, which shows no puzzle until the server answers, with the clock in the test's hands. */
  const slowTour = async () => {
    let answer = (_: object): void => undefined;
    server
      .get('/api/puzzles/next', () => new Promise<object>((resolve) => (answer = resolve)))
      .get('/api/puzzles/:id', (_, { id = '' }) => ({ id, rating: 1500, plays: 3, attempt: null }));
    await openSite('/puzzles', { account: ALICE });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    act(() => startTour('train'));
    const wait = async (ms: number) => {
      await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    };
    await wait(1);
    return { wait, appear: () => answer({ id: PUZZLES[0]!.id }) };
  };

  it('waits for a page that takes long to load, saying so, and starts from its first step', async () => {
    const page = await slowTour();
    await page.wait(800);
    expect(card()).toBeNull();
    await page.wait(4200);
    expect(card()?.textContent).toContain('Loading');
    expect(card()?.querySelector('button')).toBe(document.activeElement);
    page.appear();
    for (let i = 0; i < 20; i++) await page.wait(60);
    expect(title()).toBe('The goal');
  });

  it('says so when the page never shows what the tour points at, and starts over on request', async () => {
    const page = await slowTour();
    await page.wait(16_000);
    expect(card()).toBeNull();
    expect(find('.ligungi-modal').textContent).toContain('The tour could not start');
    page.appear();
    await page.wait(60);
    act(() => findAll<HTMLButtonElement>('.ligungi-modal button').at(-1)!.click());
    for (let i = 0; i < 20; i++) await page.wait(60);
    expect(title()).toBe('The goal');
  });

  it('keeps Tab in the card and gives the focus back when it ends', async () => {
    home();
    await openSite('/', { account: ALICE });
    const opener = find<HTMLElement>('main a, main button');
    act(() => opener.focus());
    act(() => startTour('start'));
    await settle();
    await click(button('Next'));
    expect(card()?.getAttribute('aria-modal')).toBe('true');
    const tab = (shiftKey = false) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true })));
    const stops = [...card()!.querySelectorAll<HTMLElement>('button, a[href]')];
    expect(document.activeElement).toBe(button('Next'));
    tab();
    expect(document.activeElement).toBe(stops[0]);
    tab(true);
    expect(document.activeElement).toBe(stops.at(-1));

    // A step that asks to click something keeps that element within reach, and is no closed dialog.
    await click(button('Next'));
    expect(card()?.hasAttribute('aria-modal')).toBe(false);
    tab(true);
    expect(card()?.contains(document.activeElement)).toBe(true);
    tab();
    expect(document.activeElement).toBe(stepTarget(TOURS.start.steps[2]!));

    tab();
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    await settle();
    expect(document.activeElement).toBe(opener);
  });
});

const navigateTo = async (path: string) => {
  const { navigate } = await import('../../src/core/router.ts');
  navigate(path);
  await settle();
};
