// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ChallengeView, ReportView, StudyList, StudyListItem, UserSearchResult } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, gameView, me, NO_LOOK, user, userProfile } from '../support/fixtures.ts';
import { failure, text, unreachable, type Handler } from '../support/server.ts';
import { navigate } from '../../src/core/router.ts';
import { socket } from '../../src/core/socket.ts';
import { ENGLISH } from '../../src/i18n/index.ts';

beforeEach(resetSite);
afterEach(() => vi.restoreAllMocks());

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const RETRY = ENGLISH.connection.retry;

/** A route answered when the test says, whatever the order the requests came in. */
const held = () => {
  const waiting = new Map<string, (answer: unknown) => void>();
  const route: Handler = ({ path, query }) => new Promise((resolve) => waiting.set(`${path}?${query}`, resolve));
  const answer = async (address: string, body: unknown) => {
    waiting.get(address)!(body);
    await settle();
  };
  return { route, answer };
};

describe('an answer that comes late', () => {
  it('does not put the profile of the player before over the one open now', async () => {
    const { route, answer } = held();
    server.get('/api/users/:name', route);
    await openSite('/@/bob', { account: ALICE });
    act(() => navigate('/@/carol'));
    await settle();
    await answer('/api/users/carol?', userProfile(user('carol')));
    await answer('/api/users/bob?', userProfile(BOB));
    expect(find('.ligungi-profile__hero').textContent).toContain('carol');
  });

  it('does not put the first text searched over the last one, on the studies page', async () => {
    const { route, answer } = held();
    server.get('/api/studies', route);
    const list = (title: string): StudyList => ({
      studies: [
        { id: title, title, owner: BOB, visibility: 'public', chapters: 1, likes: 0, liked: false, updatedAt: 0, topics: [], modes: [], listedFrom: null },
      ] as unknown as StudyListItem[],
      more: false,
    });
    await openSite('/study');
    await answer('/api/studies?q=&page=1', list('Everything'));
    const search = find<HTMLInputElement>('.ligungi-studies__search');
    await type(search, 'arc');
    await wait(400);
    await type(search, 'archer');
    await wait(400);
    // What was there stays until the new list comes.
    expect(pageText()).toContain('Everything');
    await answer('/api/studies?q=archer&page=1', list('The archer'));
    await answer('/api/studies?q=arc&page=1', list('Any arc'));
    expect(pageText()).toContain('The archer');
    expect(pageText()).not.toContain('Any arc');
  });

  it('does not put a game over the one opened after it on the analysis board', async () => {
    const { route, answer } = held();
    server.get('/api/games/:id', route);
    await openSite('/analysis?game=game0001');
    act(() => navigate('/analysis?game=game0002'));
    await settle();
    await answer('/api/games/game0002?', gameView({ id: 'game0002', mode: 'beginner', status: 'ended', moves: [] }));
    await answer('/api/games/game0001?', failure(404, 'gameNotFound'));
    expect(pageText()).not.toContain(ENGLISH.errors.gameNotFound);
    expect(pageText()).toContain(ENGLISH.modes.beginner);
  });

  it('adds the older games once, though the button was clicked twice', async () => {
    const page = Array.from({ length: 20 }, (_, i) => gameSummary({ id: `game${String(i).padStart(4, '0')}` }));
    const waiting: ((games: unknown) => void)[] = [];
    server
      .get('/api/users/bob', userProfile())
      .get('/api/users/bob/games', (call) => (call.query.has('before') ? new Promise((resolve) => waiting.push(resolve)) : page));
    await openSite('/@/bob', { account: ALICE });
    await click(button('Load more'));
    await click(button('Load more'));
    for (const answer of waiting) answer([gameSummary({ id: 'oldgame1' })]);
    await settle();
    expect(findAll('.ligungi-game-list > li')).toHaveLength(21);
  });

  it('opens with Enter the player of the text typed, not the one still listed', async () => {
    const results = (name: string): UserSearchResult[] => [{ user: user(name), online: true }];
    server.get('/api/users', (call) => results(call.query.get('q') === 'bo' ? 'bob' : 'carol'));
    await openSite('/');
    const input = find<HTMLInputElement>('#clinput input');
    await act(() => input.focus());
    await type(input, 'bo');
    await wait(200);
    await type(input, 'carol');
    await act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await wait(200);
    await settle();
    expect(window.location.pathname).toBe('/@/carol');
  });
});

describe('something that does not load', () => {
  it('is told on the page, with a button to ask again', async () => {
    server.get('/api/users/bob', unreachable);
    await openSite('/@/bob', { account: ALICE });
    expect(find('.ligungi-load-error').textContent).toContain(ENGLISH.connection.pageText);
    server.get('/api/users/bob', userProfile());
    await click(button(RETRY));
    expect(find('.ligungi-profile__hero').textContent).toContain('bob');
    // The parts of the profile that failed say it in their place, not that there is nothing.
    expect(find('.ligungi-profile__games').textContent).not.toContain('No finished games yet.');
  });

  it('is asked again when the connection returns', async () => {
    server.get('/api/games/abcd1234', unreachable).get('/api/games/:id/bookmark', { bookmarked: false, note: '' });
    await openSite('/abcd1234', { account: ALICE });
    expect(find('h1').textContent).toBe(ENGLISH.connection.loadFailed);
    server.get('/api/games/abcd1234', gameView());
    await act(() => socket.reconnect());
    await settle();
    expect(document.querySelector('.ligungi-load-error')).toBeNull();
    expect(pageText()).toContain('bob');
  });

  it('does not take for an answer a page sent in place of one', async () => {
    server.get('/api/games/abcd1234', text('<!doctype html><title>Sign in to the network</title>'));
    await openSite('/abcd1234', { account: ALICE });
    expect(find('.ligungi-load-error').textContent).toContain(ENGLISH.connection.pageText);
  });

  it('gives way to the game when the socket brings it', async () => {
    server.get('/api/games/abcd1234', failure(502, 'internal')).get('/api/games/:id/bookmark', { bookmarked: false, note: '' });
    await openSite('/abcd1234', { account: ALICE });
    server.push({ t: 'game', game: gameView() });
    await settle();
    expect(document.querySelector('.ligungi-load-error')).toBeNull();
    expect(pageText()).toContain('bob');
  });

  it('shows the older games already there when more of them fail', async () => {
    const page = Array.from({ length: 20 }, (_, i) => gameSummary({ id: `game${String(i).padStart(4, '0')}` }));
    server
      .get('/api/users/bob', userProfile())
      .get('/api/users/bob/games', (call) => (call.query.has('before') ? failure(500, 'internal', 'Server error') : page));
    await openSite('/@/bob', { account: ALICE });
    await click(button('Load more'));
    expect(findAll('.ligungi-game-list > li')).toHaveLength(20);
    expect(find('.ligungi-profile__games .error').textContent).not.toBe('');
    expect(button('Load more')).toBeDefined();
  });
});

describe('an action the server refuses', () => {
  const challenge: ChallengeView = {
    id: 'chal1234',
    settings: {
      mode: 'advanced',
      rated: false,
      timeControl: { initial: 600, increment: 5 },
      daysPerMove: null,
      color: 'random',
      freeDraft: false,
      doneWithLast: false,
      fullDraft: false,
      afterDraft: 'first',
      blindDraft: false,
      partialBetrayal: false,
      randomFirst: false,
    },
    challenger: { name: 'bob', user: BOB, rating: 1500, provisional: false, look: NO_LOOK },
    destination: null,
    mine: false,
    status: 'open',
    gameId: null,
  };

  it('leaves the challenge open to try again', async () => {
    server.get('/api/challenges/chal1234', challenge).post('/api/challenges/chal1234/accept', unreachable);
    await openSite('/challenge/chal1234', { account: ALICE });
    await click(button(ENGLISH.challenge.accept));
    expect(find('.ligungi-challenge__card [role="alert"]').textContent).toBe(ENGLISH.connection.pageText);
    server.post('/api/challenges/chal1234/accept', { gameId: 'abcd1234' }).get('/api/games/abcd1234', gameView());
    await click(button(ENGLISH.challenge.accept));
    expect(window.location.pathname).toBe('/abcd1234');
  });

  it('says when a challenge could not be canceled', async () => {
    server.get('/api/challenges/chal1234', { ...challenge, mine: true }).delete('/api/challenges/chal1234', unreachable);
    await openSite('/challenge/chal1234', { account: ALICE });
    await click(button(ENGLISH.challenge.cancel));
    expect(find('.ligungi-challenge__card [role="alert"]').textContent).toBe(ENGLISH.connection.pageText);
  });

  it('says when signing out failed, still signed in', async () => {
    server.post('/api/logout', unreachable);
    await openSite('/learn', { account: ALICE });
    await click(find('.dasher .toggle'));
    await click(button('Sign out'));
    expect(find('.ligungi-dasher [role="alert"]').textContent).toBe(ENGLISH.connection.pageText);
    expect(find('#user_tag').textContent).toBe('alice');
    expect(window.location.pathname).toBe('/learn');
  });

  it('says why the data of the account was not downloaded, instead of saving the refusal', async () => {
    const saved = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: saved, revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    server.get('/api/account/export', failure(429, 'tooManyAttempts'));
    await openSite('/account/data', { account: ALICE });
    await click(find('.ligungi-account__download'));
    expect(pageText()).toContain(ENGLISH.errors.tooManyAttempts);
    expect(saved).not.toHaveBeenCalled();

    server.get('/api/account/export', { user: 'alice' });
    await click(find('.ligungi-account__download'));
    expect(saved).toHaveBeenCalledOnce();
    expect(pageText()).not.toContain(ENGLISH.errors.tooManyAttempts);
  });

  it('says when the browser does not keep the preferences', async () => {
    await openSite('/settings');
    expect(pageText()).toContain(ENGLISH.settings.saved);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const { updatePrefs } = await import('../../src/prefs/prefs.ts');
    act(() => updatePrefs({ theme: 'dark' }));
    expect(pageText()).toContain(ENGLISH.settings.notSaved);
    vi.restoreAllMocks();
    act(() => updatePrefs({ theme: 'light' }));
    expect(pageText()).toContain(ENGLISH.settings.saved);
  });
});

describe('the reports of the moderators', () => {
  const report = (id: string): ReportView => ({
    id,
    reporter: ALICE,
    target: BOB,
    gameId: null,
    blurs: null,
    studyId: null,
    chapterId: null,
    chapterPath: null,
    reason: 'cheating',
    chat: null,
    details: `Details of ${id}`,
    createdAt: Date.UTC(2026, 11, 1),
    status: 'open',
    resolution: null,
    closedBy: null,
    closedAt: null,
  });

  it('keeps what is being written about one while another is closed', async () => {
    let open = [report('rep00001'), report('rep00002')];
    server
      .get('/api/mod/reports', () => new Promise((resolve) => setTimeout(resolve, 20, open)))
      .post('/api/mod/reports/rep00001/close', () => {
        open = open.slice(1);
        return { ok: true };
      });
    await openSite('/mod', { account: user('mod'), moderator: true });
    // As from a real server, the list takes a moment, and the page is drawn meanwhile.
    await wait(30);
    await type(find<HTMLInputElement>('#resolution-rep00002'), 'Half a sentence');
    await type(find<HTMLInputElement>('#resolution-rep00001'), 'Warned.');
    await submit(find('#resolution-rep00001').closest('form')!);
    await wait(30);
    expect(findAll('.ligungi-report')).toHaveLength(1);
    expect(find<HTMLInputElement>('#resolution-rep00002').value).toBe('Half a sentence');
  });
});

describe('the account on a page opened before the server answered', () => {
  it('is the one the server says, with its clock', async () => {
    const { serverNow } = await import('../../src/core/serverClock.ts');
    const { loadSession } = await import('../../src/core/session.ts');
    server.get('/api/me', () => me(ALICE, { now: Date.now() + 86_400_000 }));
    await loadSession();
    expect(serverNow() - Date.now()).toBeGreaterThan(86_000_000);
    server.get('/api/me', () => me(null));
    await loadSession();
    expect(Math.abs(serverNow() - Date.now())).toBeLessThan(1000);
  });
});
