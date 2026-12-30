// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ChallengeView, GameSettings, NoticeView, UserSearchResult } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, settle, type } from '../support/site.tsx';
import { ALICE, BOB, gameSummary, player, user, NO_LOOK } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { socket } from '../../src/core/socket.ts';
import { watchIncoming } from '../../src/game/challenges.ts';
import { prefs, updatePrefs } from '../../src/prefs/prefs.ts';

beforeEach(resetSite);
afterEach(() => vi.restoreAllMocks());

// The bell follows what the server sends over the socket from the moment the app starts.
watchIncoming();

const button = (label: string) =>
  findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label || element.getAttribute('aria-label') === label);
const wait = async (ms: number) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
  await settle();
};

describe('the menus in the header', () => {
  it('close on Escape while hovered and open on hover again once the pointer comes back', async () => {
    await openSite('/');
    const nav = find('#topnav');
    expect(nav.classList.contains('hover')).toBe(true);
    await act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(nav.classList.contains('hover')).toBe(false);
    await act(() => {
      nav.dispatchEvent(new MouseEvent('mouseenter'));
    });
    expect(nav.classList.contains('hover')).toBe(true);
  });
});

describe('the player search in the header', () => {
  const input = () => find<HTMLInputElement>('#clinput input');
  const results = () => findAll('.ligungi-search__results [role="option"]');
  const key = async (name: string) => {
    await act(() => {
      input().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    });
    await settle();
  };

  it('looks players up as the name is typed, from two letters on', async () => {
    server.get('/api/users', (call) =>
      call.query.get('q') === 'bo'
        ? ([
            { user: BOB, online: true },
            { user: user('bobby'), online: false },
          ] satisfies UserSearchResult[])
        : [],
    );
    await openSite('/');
    await act(() => input().focus());
    await type(input(), 'b');
    await wait(200);
    expect(server.callsTo('/api/users')).toEqual([]);

    await type(input(), 'bo');
    await wait(200);
    expect(server.callsTo('/api/users')).toHaveLength(1);
    expect(results().map((option) => option.textContent)).toEqual(['bob', 'bobby']);
    expect(results()[0]!.className).toContain('online');
    expect(results()[0]!.getAttribute('href')).toBe('/@/bob');
    // The keys stay in the field: the option they are on is named to a screen reader from there.
    const pointed = () => document.getElementById(input().getAttribute('aria-activedescendant') ?? '');
    expect(input().getAttribute('role')).toBe('combobox');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(pointed()).toBe(results()[0]);
    expect(results()[0]!.getAttribute('aria-selected')).toBe('true');

    await key('ArrowDown');
    expect(pointed()).toBe(results()[1]);
    expect(results()[1]!.getAttribute('aria-selected')).toBe('true');
    await key('ArrowDown');
    expect(results()[0]!.getAttribute('aria-selected')).toBe('true');
    await key('ArrowUp');
    await key('Enter');
    expect(window.location.pathname).toBe('/@/bobby');
  });

  it('says when nobody matches, and closes with Escape or a click elsewhere', async () => {
    server.get('/api/users', []);
    await openSite('/');
    await act(() => input().focus());
    await type(input(), 'zz');
    await wait(200);
    expect(find('.ligungi-search [role="status"]').textContent).toBe('No players found.');
    expect(input().getAttribute('aria-expanded')).toBe('false');
    expect(document.body.classList.contains('clinput')).toBe(true);

    await key('Escape');
    expect(document.querySelector('.ligungi-search__results')).toBeNull();
    expect(document.body.classList.contains('clinput')).toBe(false);

    await act(() => input().focus());
    expect(document.querySelector('.ligungi-search__results')).not.toBeNull();
    await click(find('main'));
    expect(document.querySelector('.ligungi-search__results')).toBeNull();
  });
});

describe('the menu under the player name', () => {
  const open = () => click(find('.dasher .toggle'));
  const links = () => findAll<HTMLAnchorElement>('.ligungi-dasher .links a').map((link) => link.getAttribute('href'));
  // Outside every date the menu gains a link on: the holidays, and the year in review (which a moderator sees before it opens).
  const ORDINARY_DAY = Date.UTC(2026, 11, 15);
  const pinDate = (now: number) => {
    // Only the date: timeouts keep running, so the page still settles.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  };
  afterEach(() => vi.useRealTimers());

  it('links to the profile, friends, settings and account, and signs out', async () => {
    pinDate(ORDINARY_DAY);
    server.post('/api/logout', { ok: true });
    await openSite('/learn', { account: ALICE });
    expect(find('#user_tag').textContent).toBe('alice');
    await open();
    expect(links()).toEqual(['/@/alice', '/friends', '/settings', '/account']);
    await click(button('Sign out'));
    expect(server.callsTo('/api/logout', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/');
    expect(document.querySelector('#user_tag')).toBeNull();
  });

  it('adds the moderation page for a moderator, and offers a visitor only the settings', async () => {
    pinDate(ORDINARY_DAY);
    await openSite('/learn', { account: ALICE, moderator: true });
    await open();
    expect(links()).toContain('/mod');

    await resetSite();
    await openSite('/learn');
    await open();
    expect(links()).toEqual(['/settings']);
  });

  it('offers the year in review first in January, to a visitor too, and no longer in February', async () => {
    pinDate(Date.UTC(2027, 0, 15));
    await openSite('/learn', { account: ALICE, wrapped: { own: true, look: NO_LOOK } });
    await open();
    expect(links()).toEqual(['/wrapped', '/@/alice', '/friends', '/settings', '/account']);
    expect(find('.ligungi-dasher .links a').textContent).toBe('Your 2026 on ligungi');

    await resetSite();
    await openSite('/learn');
    await open();
    expect(links()).toEqual(['/wrapped', '/settings']);
    expect(find('.ligungi-dasher .links a').textContent).toBe('Wrapped 2026');

    vi.setSystemTime(Date.UTC(2027, 1, 1));
    await resetSite();
    await openSite('/learn');
    await open();
    expect(links()).toEqual(['/settings']);
  });

  it('changes the theme, board and pieces from its submenus, each with a way back', async () => {
    await openSite('/learn');
    await open();
    await click(findAll('.ligungi-dasher .sub')[1]);
    await click(findAll<HTMLButtonElement>('.ligungi-dasher .langs [role="group"] button').find((element) => element.getAttribute('aria-pressed') === 'false'));
    expect(prefs.get().theme).toBe('light');
    await click(find('.ligungi-dasher .head'));
    expect(findAll('.ligungi-dasher .sub')).toHaveLength(4);

    await click(findAll('.ligungi-dasher .sub')[2]);
    expect(find('.ligungi-dasher__more').getAttribute('href')).toBe('/settings');
    const boards = findAll<HTMLButtonElement>('.ligungi-dasher .langs [role="group"] button');
    await click(boards.at(-1));
    expect(boards.at(-1)!.getAttribute('aria-pressed')).toBe('true');
    expect(prefs.get().boardTheme).toBe('custom');
    await click(find('.ligungi-dasher .head'));

    await click(findAll('.ligungi-dasher .sub')[3]);
    const before = prefs.get();
    const groups = findAll('.ligungi-dasher .langs [role="group"]');
    for (const group of groups)
      await click([...group.querySelectorAll<HTMLButtonElement>('button')].find((element) => element.getAttribute('aria-pressed') === 'false'));
    const after = prefs.get();
    expect([after.pieceShape !== before.pieceShape, after.pieceStyle !== before.pieceStyle]).toEqual([true, true]);
  });

  it('switches the language once its messages are in', async () => {
    await openSite('/learn');
    await open();
    await click(findAll('.ligungi-dasher .sub')[0]);
    await click(find('.ligungi-dasher .langs button[lang^="pt"]'));
    // The messages load before the switch, slower on a busy machine: waiting for it keeps it out of the next test.
    await vi.waitFor(() => expect(prefs.get().lang).toBe('pt'), { timeout: 3000 });
    await settle();
    expect(find('.ligungi-dasher .head').textContent).toBe('Idioma');
  });

  it('stays in the last language picked, whichever loads first', async () => {
    const messages = await import('../../src/i18n/messages.ts');
    const { setLanguage } = await import('../../src/i18n/index.ts');
    const waiting: ((loaded: boolean) => void)[] = [];
    const load = vi.spyOn(messages, 'loadLanguage').mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
    const first = setLanguage('es');
    const last = setLanguage('en');
    waiting[1]!(true);
    await last;
    waiting[0]!(true);
    await first;
    expect(prefs.get().lang).toBe('en');
    load.mockRestore();
  });

  it('keeps the language, and says so, when the messages of the other one cannot be loaded', async () => {
    const messages = await import('../../src/i18n/messages.ts');
    const load = vi.spyOn(messages, 'loadLanguage').mockResolvedValue(false);
    await openSite('/learn');
    await open();
    await click(findAll('.ligungi-dasher .sub')[0]);
    await click(find('.ligungi-dasher .langs button[lang^="es"]'));
    expect(prefs.get().lang).not.toBe('es');
    expect(find('.ligungi-dasher [role="alert"]').textContent).toBe(messages.ENGLISH.settings.languageFailed);
    load.mockRestore();
  });
});

describe('the notification bell', () => {
  const settings: GameSettings = {
    mode: 'advanced',
    rated: true,
    timeControl: { initial: 600, increment: 5 },
    daysPerMove: null,
    color: 'white',
    freeDraft: false,
    doneWithLast: false,
    fullDraft: false,
    afterDraft: 'first',
    blindDraft: false,
    partialBetrayal: false,
    randomFirst: false,
  };
  const challenge = (id: string, overrides: Partial<ChallengeView> = {}): ChallengeView => ({
    id,
    settings,
    challenger: { name: 'bob', user: BOB, rating: 1600, provisional: false, look: NO_LOOK },
    destination: { name: 'alice', user: ALICE, rating: 1500, provisional: false, look: NO_LOOK },
    mine: false,
    status: 'open',
    gameId: null,
    ...overrides,
  });
  const notice = (id: number, overrides: Partial<NoticeView> = {}): NoticeView => ({
    id,
    kind: 'follow',
    actor: 'bob',
    subject: null,
    ref: null,
    createdAt: Date.now() - 60_000,
    read: false,
    ...overrides,
  });
  const bell = () => find<HTMLButtonElement>('.ligungi-challenges .toggle');

  /** A browser that allows the site's notifications, with the page in the background; it keeps what was shown. */
  const shown: { title: string; body: string | undefined; tag: string | undefined }[] = [];
  const background = () => {
    shown.length = 0;
    class FakeNotification {
      static permission = 'granted';
      onclose: (() => void) | null = null;
      onclick: (() => void) | null = null;
      constructor(title: string, options: NotificationOptions) {
        shown.push({ title, body: options.body, tag: options.tag });
      }
      close() {}
    }
    vi.stubGlobal('Notification', FakeNotification);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    updatePrefs({ notifications: true });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('counts the challenges, the games waiting for a move and the unread notices', async () => {
    await openSite('/learn', { account: ALICE });
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
    server.push({ t: 'incoming', challenges: [challenge('chal0001')] });
    server.push({
      t: 'turns',
      games: [gameSummary({ id: 'corr0001', status: 'started', outcome: null, endedAt: null, turn: 'white', daysPerMove: 3, deadlineIn: 3_600_000 })],
    });
    server.push({ t: 'notices', notices: [notice(1), notice(2, { kind: 'gameVoided', actor: null, ref: 'game0001', read: true })] });
    await settle();
    expect(bell().getAttribute('aria-label')).toBe('Notifications (3)');

    await click(bell());
    const list = find('.ligungi-bell');
    expect(list.textContent).toContain('3 new');
    expect(list.textContent).toContain('Your turn against bob');
    expect(find('.ligungi-bell__urgent').textContent).toMatch(/^(1:00:00|59:5\d) left$/);
    expect(find('.ligungi-bell__item--challenge').textContent).toContain('You play Black');
    expect(findAll('.ligungi-bell__item--notice')).toHaveLength(2);
    expect(find('.ligungi-bell__item--notice.is-unread a').getAttribute('href')).toBe('/@/bob');
    expect(find('.ligungi-bell__item--notice:not(.is-unread) a').getAttribute('href')).toBe('/game0001');

    // Closing the list marks the notices as read.
    server.post('/api/notices/read', { ok: true });
    await click(bell());
    expect(server.callsTo('/api/notices/read', 'POST')).toHaveLength(1);
  });

  it('tells of the Swiss: the reminder, each round and the result, each with its page', async () => {
    await openSite('/learn', { account: ALICE });
    server.push({
      t: 'notices',
      notices: [
        notice(3, { kind: 'swissResult', actor: null, subject: '2/9', ref: 'swiss001' }),
        notice(2, { kind: 'swissRound', actor: null, subject: '3', ref: 'game0003' }),
        notice(1, { kind: 'swissSoon', actor: null, ref: 'swiss001' }),
      ],
    });
    await settle();
    await click(bell());
    const items = findAll('.ligungi-bell__item--notice');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('You finished 2nd of 9 in the Swiss tournament.'),
      expect.stringContaining('Round 3 of the Swiss tournament: your game has started.'),
      expect.stringContaining('The Swiss tournament starts in 10 minutes.'),
    ]);
    expect(items.map((item) => item.querySelector('a')?.getAttribute('href'))).toEqual(['/swiss/swiss001', '/game0003', '/swiss/swiss001']);
  });

  it('names the opponent of a blind draft being built, where the game waits on both players', async () => {
    await openSite('/learn', { account: BOB });
    server.push({
      t: 'turns',
      games: [gameSummary({ id: 'blind001', status: 'started', outcome: null, endedAt: null, turn: 'white', waitingOn: ['white', 'black'], daysPerMove: 3 })],
    });
    await settle();
    await click(bell());
    expect(find('.ligungi-bell').textContent).toContain('Your turn against alice');
  });

  it('accepts a challenge and opens its game, or declines it, and says why when that fails', async () => {
    server
      .post('/api/challenges/:id/accept', { gameId: 'newgame1' })
      .post('/api/challenges/:id/decline', failure(404, 'challengeNotFound', 'Challenge not found'));
    await openSite('/learn', { account: ALICE });
    server.push({ t: 'incoming', challenges: [challenge('chal0002', { settings: { ...settings, color: 'random', freeDraft: true, rated: false } })] });
    await settle();
    await click(bell());
    expect(find('.ligungi-bell__item--challenge').textContent).toContain('Colors drawn at the start');
    await click(button('Decline'));
    expect(server.callsTo('/api/challenges/chal0002/decline', 'POST')).toHaveLength(1);
    expect(find('.ligungi-bell .error').textContent).toBe('Challenge not found.');

    await click(button('Accept'));
    expect(window.location.pathname).toBe('/newgame1');
    // Going to another page closes the list.
    expect(document.querySelector('.ligungi-bell')).toBeNull();
  });

  it('says so when there is nothing', async () => {
    await openSite('/learn', { account: BOB });
    server.push({ t: 'incoming', challenges: [] });
    server.push({ t: 'turns', games: [] });
    server.push({ t: 'notices', notices: [] });
    await settle();
    await click(bell());
    expect(find('.ligungi-bell__empty').textContent).toBe('No notifications.');
    // With nothing unread, closing the list tells the server nothing.
    await click(bell());
    expect(server.callsTo('/api/notices/read')).toEqual([]);
  });

  it('notifies, with the page in the background, only what arrives after the first list', async () => {
    background();
    await openSite('/learn', { account: user('carol') });
    server.push({ t: 'incoming', challenges: [challenge('chal0003')] });
    server.push({
      t: 'turns',
      games: [gameSummary({ id: 'corr0002', status: 'started', outcome: null, endedAt: null, turn: 'white', daysPerMove: 3, deadlineIn: null })],
    });
    server.push({ t: 'notices', notices: [notice(5)] });
    await settle();
    expect(shown).toEqual([]);

    server.push({ t: 'incoming', challenges: [challenge('chal0003'), challenge('chal0004', { challenger: { ...player(user('dave')), rating: 1500 } })] });
    server.push({
      t: 'turns',
      games: [
        gameSummary({ id: 'corr0002', status: 'started', outcome: null, endedAt: null, turn: 'white', daysPerMove: 3, deadlineIn: null }),
        gameSummary({ id: 'corr0003', status: 'started', outcome: null, endedAt: null, turn: 'white', daysPerMove: 3, deadlineIn: null }),
      ],
    });
    server.push({ t: 'notices', notices: [notice(6, { kind: 'arenaResult', actor: null, subject: '1/12/trophy', ref: 'arena001' }), notice(5)] });
    await settle();
    expect(shown.map((entry) => entry.tag)).toEqual(['challenge:chal0004', 'turn:corr0003', 'notice:6']);
    expect(shown[0]!.title).toBe('dave challenged you');
    expect(shown[1]!.title).toBe('Your turn against bob');
  });

  it('leaves out a kind of notice this page does not know yet, as after a deploy', async () => {
    await openSite('/learn', { account: ALICE });
    server.push({ t: 'notices', notices: [notice(8, { kind: 'somethingNew' as NoticeView['kind'] }), notice(7)] });
    await settle();
    expect(bell().getAttribute('aria-label')).toBe('Notifications (1)');
    await click(bell());
    expect(findAll('.ligungi-bell__item--notice')).toHaveLength(1);
  });

  it('starts over when another account signs in on the same browser', async () => {
    await openSite('/learn', { account: user('erin') });
    server.push({ t: 'incoming', challenges: [challenge('chal0005')] });
    await settle();
    expect(bell().getAttribute('aria-label')).toBe('Notifications (1)');
    await openSite('/learn', { account: user('frank') });
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
  });
});

describe('a lost connection', () => {
  it('shows at once, and is told to a screen reader only when it lasts', async () => {
    await openSite('/learn');
    const told = () => find('#top .ligungi-sr-only[role="status"]').textContent;
    expect(document.querySelector('.ligungi-reconnecting')).toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await act(() => socket.status.set('closed'));
      expect(find('.ligungi-reconnecting').getAttribute('aria-hidden')).toBe('true');
      expect(told()).toBe('');
      await act(() => void vi.advanceTimersByTime(3000));
      expect(told()).toBe('Reconnecting');
    } finally {
      await act(() => socket.status.set('open'));
      vi.useRealTimers();
    }
    expect(told()).toBe('');
  });
});

describe('the time left in the bell', () => {
  it('goes down while the page stays open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      await openSite('/learn', { account: ALICE });
      server.push({
        t: 'turns',
        games: [gameSummary({ id: 'corr0001', status: 'started', outcome: null, endedAt: null, turn: 'white', daysPerMove: 3, deadlineIn: 7_200_000 })],
      });
      await settle();
      await click(findAll<HTMLButtonElement>('button').find((element) => element.getAttribute('aria-label')?.startsWith('Notifications')));
      expect(find('.ligungi-bell__urgent').textContent).toBe('2:00:00 left');
      await act(() => void vi.advanceTimersByTime(3_600_000));
      expect(find('.ligungi-bell__urgent').textContent).toBe('1:00:00 left');
    } finally {
      vi.useRealTimers();
    }
  });
});
