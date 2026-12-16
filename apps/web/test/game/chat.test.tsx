// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CHAT_TEXT_MAX, type ChatLine, type ChatView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, gameView } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { loadLanguage } from '../../src/i18n/index.ts';
import { updatePrefs } from '../../src/prefs/prefs.ts';

beforeEach(resetSite);

const GAME = 'abcd1234';
const line = (id: number, overrides: Partial<ChatLine> = {}): ChatLine => ({
  id,
  by: 'black',
  text: `message ${id}`,
  phrase: null,
  at: Date.UTC(2026, 11, 15, 12),
  ...overrides,
});
const chat = (overrides: Partial<ChatView> = {}): ChatView => ({
  game: GAME,
  lines: [],
  access: 'free',
  freeAt: null,
  closesIn: null,
  suspension: null,
  ...overrides,
});
const button = (label: string) =>
  findAll<HTMLButtonElement>('.ligungi-chat button').find((element) => element.textContent === label || element.getAttribute('aria-label') === label);
const lines = () => findAll('.ligungi-chat__log p:not(.ligungi-chat__empty)').map((element) => element.textContent);
const card = () => document.querySelector('.ligungi-chat');

const open = async (view: ChatView | null = chat()) => {
  server.get('/api/games/:id', (_, { id = '' }) => gameView({ id }));
  await openSite(`/${GAME}`, { account: ALICE });
  if (view) server.push({ t: 'chat', chat: view });
  await settle();
};

describe('the game chat', () => {
  it('is only there once the server says the viewer has one', async () => {
    await open(null);
    expect(card()).toBeNull();
    server.push({ t: 'chat', chat: chat({ game: 'other123' }) });
    await settle();
    expect(card()).toBeNull();
    server.push({ t: 'chat', chat: chat() });
    await settle();
    expect(find('.ligungi-chat__empty').textContent).toContain('Only you and your opponent read this chat');
  });

  it('shows messages as plain text, phrases in the language of the reader, and each message once', async () => {
    await open(chat({ lines: [line(1, { text: 'see https://example.com <b>now</b>' }), line(2, { by: 'white', text: null, phrase: 'goodLuck' })] }));
    expect(lines()).toEqual(['bob see https://example.com <b>now</b>', 'alice Good luck']);
    expect(document.querySelector('.ligungi-chat__log a')).toBeNull();
    server.push({ t: 'chatLine', game: GAME, line: line(3) });
    server.push({ t: 'chatLine', game: GAME, line: line(3) });
    server.push({ t: 'chatLine', game: 'other123', line: line(4) });
    await settle();
    expect(lines()).toHaveLength(3);
    await loadLanguage('pt');
    await act(async () => updatePrefs({ lang: 'pt' }));
    await settle();
    expect(lines()[1]).toBe('alice Boa sorte');
  });

  it('sends what is typed and the phrases, and says why a message was refused, keeping it', async () => {
    let refused = false;
    server.post('/api/games/:id/chat', (call) =>
      refused ? failure(429, 'tooManyAttempts') : line(9, { by: 'white', text: null, ...(call.body as Partial<ChatLine>) }),
    );
    await open();
    const field = find<HTMLInputElement>('#chat-text');
    expect(field.maxLength).toBe(CHAT_TEXT_MAX);
    expect(button('Send')?.disabled).toBe(true);
    await submit(find('.ligungi-chat__form'));
    expect(server.callsTo(`/api/games/${GAME}/chat`, 'POST')).toEqual([]);

    await type(field, 'Hello!');
    await submit(find('.ligungi-chat__form'));
    expect(server.callsTo(`/api/games/${GAME}/chat`, 'POST')[0]?.body).toEqual({ text: 'Hello!' });
    expect(lines()).toEqual(['alice Hello!']);
    expect(field.value).toBe('');

    await click(button('Good game'));
    expect(server.callsTo(`/api/games/${GAME}/chat`, 'POST')[1]?.body).toEqual({ phrase: 'goodGame' });

    refused = true;
    await type(field, 'Again');
    await submit(find('.ligungi-chat__form'));
    expect(find('.ligungi-chat [role="alert"]').textContent).toContain('Too many');
    expect(field.value).toBe('Again');
  });

  it('gives a young account only the phrases, with the day it can write', async () => {
    await open(chat({ access: 'phrases', freeAt: Date.UTC(2026, 11, 20, 12) }));
    expect(document.querySelector('#chat-text')).toBeNull();
    expect(button("I'm new here")).toBeDefined();
    expect(find('.ligungi-chat__note').textContent).toMatch(/You can write your own messages from .*2026/);
  });

  it('asks an account with no age check on record for its date of birth', async () => {
    let valid = false;
    server.post('/api/account/age', () => (valid ? { ok: true } : failure(400, 'invalidBirthDate')));
    await open(chat({ access: 'age' }));
    expect(document.querySelector('.ligungi-chat__log')).toBeNull();
    expect(button('Thanks')).toBeUndefined();
    await type(find<HTMLInputElement>('#chat-birth-date'), '2015-01-01');
    await submit(find('.ligungi-chat form'));
    expect(server.callsTo('/api/account/age', 'POST')[0]?.body).toEqual({ birthDate: '2015-01-01' });
    expect(find('.ligungi-chat [role="alert"]').textContent).toBe('Enter a valid date of birth.');
    valid = true;
    await submit(find('.ligungi-chat form'));
    server.push({ t: 'chat', chat: chat() });
    await settle();
    expect(find('#chat-text')).toBeTruthy();
  });

  it.each(['before', 'after'])('tells a player under 18 that the chat is now off, when the socket says so %s the answer', async (order) => {
    const off = () => server.push({ t: 'chat', chat: chat({ access: 'off' }) });
    server.post('/api/account/age', () => {
      if (order === 'before') off();
      return failure(403, 'tooYoungForChat');
    });
    await open(chat({ access: 'age' }));
    await type(find<HTMLInputElement>('#chat-birth-date'), '2015-01-01');
    await submit(find('.ligungi-chat form'));
    if (order === 'after') off();
    await settle();
    expect(find('.ligungi-chat [role="alert"]').textContent).toContain('it is now off in your account');
    expect(document.querySelector('#chat-birth-date')).toBeNull();
    server.push({ t: 'chat', chat: chat({ access: 'age' }) });
    await settle();
    expect(find('#chat-birth-date')).toBeTruthy();
  });

  it('mutes and shows again', async () => {
    server.post('/api/games/:id/chat/mute', (call) =>
      (call.body as { muted: boolean }).muted ? chat({ access: 'muted' }) : chat({ lines: [line(1), line(2)] }),
    );
    await open(chat({ lines: [line(1)] }));
    await click(button('Mute'));
    expect(server.callsTo(`/api/games/${GAME}/chat/mute`, 'POST')[0]?.body).toEqual({ muted: true });
    expect(document.querySelector('.ligungi-chat__log')).toBeNull();
    expect(find('.ligungi-chat').textContent).toContain('You muted this chat.');
    await click(button('Show the chat'));
    expect(lines()).toHaveLength(2);
  });

  it('says why the player cannot write', async () => {
    await open(chat({ access: 'opponentOff' }));
    const note = () => find('.ligungi-chat__note').textContent;
    expect(note()).toBe('Your opponent does not use the chat.');
    const show = async (view: ChatView) => {
      server.push({ t: 'chat', chat: view });
      await settle();
    };
    await show(chat({ access: 'suspended', suspension: { until: Date.UTC(2026, 11, 20, 12), reason: 'insults' } }));
    expect(note()).toMatch(/^The moderators turned off your chat until .*2026\. Reason: insults\. To contest it, use the contact page\.$/);
    await show(chat({ access: 'suspended', suspension: { until: null, reason: 'insults' } }));
    expect(note()).toContain('for good');
    await show(chat({ access: 'closed', lines: [line(1)] }));
    expect(note()).toBe('This chat is closed.');
    expect(button('Mute')).toBeUndefined();
    // Nothing to show: a finished game without messages, or the chat turned off in the account.
    await show(chat({ access: 'closed' }));
    expect(card()).toBeNull();
    await show(chat({ access: 'off' }));
    expect(card()).toBeNull();
  });

  it('closes by itself once its time after the game is up', async () => {
    await open(chat({ lines: [line(1)], closesIn: 300 }));
    expect(find('#chat-text')).toBeTruthy();
    await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
    await settle();
    expect(document.querySelector('#chat-text')).toBeNull();
    expect(find('.ligungi-chat__note').textContent).toBe('This chat is closed.');
  });

  describe('new messages', () => {
    afterEach(() => vi.unstubAllGlobals());
    let show: (visible: boolean) => Promise<void>;
    /** A page where the chat is off screen until `show(true)`, as below the board on a phone. */
    beforeEach(() => {
      let report: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(callback: NonNullable<typeof report>) {
            report = callback;
          }
          observe() {
            report?.([{ isIntersecting: false }]);
          }
          disconnect() {}
        },
      );
      show = async (visible) => {
        await act(async () => report?.([{ isIntersecting: visible }]));
        await settle();
      };
    });
    const badge = () => document.querySelector<HTMLButtonElement>('.ligungi-ruser__messages');

    it("are counted beside the opponent's name until the chat is on screen", async () => {
      await open(chat({ lines: [line(1), line(2, { by: 'white' })] }));
      expect(badge()?.textContent).toBe('1');
      server.push({ t: 'chatLine', game: GAME, line: line(3) });
      await settle();
      expect(badge()?.textContent).toBe('2');
      expect(badge()?.getAttribute('aria-label')).toBe('2 new messages: go to the chat');
      expect(badge()?.closest('.ruser')?.textContent).toContain('bob');

      await click(badge());
      expect(document.activeElement).toBe(find('.ligungi-chat__log'));
      await show(true);
      expect(badge()).toBeNull();
      // What comes while it is on screen is seen at once; scrolled away again, only what comes after is new.
      server.push({ t: 'chatLine', game: GAME, line: line(4) });
      await settle();
      await show(false);
      expect(badge()).toBeNull();
      server.push({ t: 'chatLine', game: GAME, line: line(5) });
      await settle();
      expect(badge()?.textContent).toBe('1');
    });

    it('stay read when the page is opened again, and one written meanwhile is new', async () => {
      await open(chat({ lines: [line(1)] }));
      await show(true);
      await openSite('/about', { account: ALICE });
      await open(chat({ lines: [line(1), line(2)] }));
      expect(badge()?.textContent).toBe('1');
    });

    it("count nothing of the player's own, nor in a muted chat", async () => {
      await open(chat({ lines: [line(1, { by: 'white' })] }));
      expect(badge()).toBeNull();
      server.push({ t: 'chat', chat: chat({ access: 'muted' }) });
      await settle();
      expect(badge()).toBeNull();
    });
  });

  it('keeps a muted chat muted when its time is up, so it can still be read', async () => {
    server.post('/api/games/:id/chat/mute', chat({ access: 'closed', lines: [line(1)] }));
    await open(chat({ access: 'muted', closesIn: 300 }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
    await settle();
    await click(button('Show the chat'));
    expect(lines()).toEqual(['bob message 1']);
    expect(find('.ligungi-chat__note').textContent).toBe('This chat is closed.');
  });

  it('tells who reports the opponent that the chat goes along', async () => {
    await open();
    await click(find('.ligungi-report-flag'));
    expect(document.body.textContent).toContain('The chat of this game goes to the moderators with the report.');
  });

  it.each(['free', 'phrases', 'age', 'muted'] as const)('passes the accessibility check (%s)', async (access) => {
    await open(chat({ access, lines: access === 'muted' ? [] : [line(1)], freeAt: access === 'phrases' ? Date.UTC(2026, 11, 20) : null }));
    const result = await axe.run(find('.ligungi-chat'), { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
  });
});
