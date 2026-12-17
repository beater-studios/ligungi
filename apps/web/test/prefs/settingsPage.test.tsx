// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, settle } from '../support/site.tsx';
import { ALICE } from '../support/fixtures.ts';
import { prefs, updatePrefs } from '../../src/prefs/prefs.ts';
import { pushState } from '../../src/push.ts';

beforeEach(resetSite);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Picks the option `label` of the setting `name`, as a player clicking it. */
const choose = (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="pref-${name}"]`).find((radio) => radio.closest('label')?.textContent?.trim() === label));
const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const pick = async (id: string, color: string) => {
  await act(() => {
    const input = find<HTMLInputElement>(`#${id}`);
    input.value = color;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
};
const help = (id: string) => find(`#${id}`).closest('.ligungi-setting-row, .ligungi-setting')?.textContent ?? '';

describe('the settings page', () => {
  it('jumps to each group from the index at the top', async () => {
    await openSite('/settings');
    const scrolled: string[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this.id);
    });
    for (const chip of findAll('.ligungi-prefs-index button')) await click(chip);
    expect(scrolled).toEqual(['prefs-appearance', 'prefs-game', 'prefs-record', 'prefs-accessibility']);
  });

  it('saves each choice as it is made', async () => {
    const before = prefs.get();
    await openSite('/settings');
    await choose('notation', 'Machine');
    await click(find('#pref-coordinates'));
    await click(find('#pref-zen'));
    expect(prefs.get()).toMatchObject({ notation: 'machine', coordinates: !before.coordinates, zen: !before.zen });
  });

  it('builds a custom board, warns when its colors are hard to read, and goes back to the defaults', async () => {
    await openSite('/settings');
    expect(document.querySelector('#pref-board-color')).toBeNull();
    await click(findAll<HTMLInputElement>('input[name="pref-boardTheme"]').at(-1));
    expect(prefs.get().boardTheme).toBe('custom');
    expect(button('Back to the default colors')).toBeUndefined();

    await pick('pref-board-color', '#808080');
    await pick('pref-line-color', '#828282');
    expect(prefs.get().customBoard).toMatchObject({ board: '#808080', line: '#828282' });
    expect(findAll('.ligungi-custom-board .ligungi-warnings li').map((item) => item.textContent)).toContain(
      'Lines and coordinates are hard to see: pick colors further apart in lightness.',
    );

    await click(button('Back to the default colors'));
    expect(findAll('.ligungi-custom-board .ligungi-warnings li')).toHaveLength(0);
    expect(button('Back to the default colors')).toBeUndefined();
  });

  it('builds custom piece colors, with their warnings', async () => {
    await openSite('/settings');
    const custom = (name: string) => findAll<HTMLInputElement>(`input[name="${name}"]`).at(-1);
    await click(custom('pref-discPalette'));
    await pick('pref-white-face', '#ffffff');
    await pick('pref-white-ink', '#fefefe');
    expect(findAll('.ligungi-custom-board .ligungi-warnings li').map((item) => item.textContent)).toContain(
      'The symbol of the white pieces has little contrast with the face.',
    );
    await click(button('Back to the default colors'));
    expect(button('Back to the default colors')).toBeUndefined();
  });

  it('offers the kanji typefaces and how the opponent pieces stand only for the styles that use them', async () => {
    await openSite('/settings');
    await click(find('#pref-pieceStyle-kanji'));
    expect(prefs.get().pieceStyle).toBe('kanji');
    const fonts = findAll<HTMLInputElement>('input[name="pref-kanjiFont"]');
    expect(fonts.length).toBeGreaterThan(1);
    await click(fonts.at(-1));
    expect(prefs.get().kanjiFont).toBe('pop');
    expect(findAll('input[name="pref-opponentPieces"]')).toHaveLength(2);
  });

  it('offers the memory training in three steps, with peeking only while something is hidden', async () => {
    await openSite('/settings');
    expect(document.querySelector('#pref-peekPieces')).toBeNull();
    await choose('pieceVisibility', 'Invisible');
    expect(prefs.get().pieceVisibility).toBe('invisible');
    await click(find('#pref-peekPieces'));
    expect(prefs.get().peekPieces).toBe(true);
    await choose('pieceVisibility', 'Shown');
    expect(document.querySelector('#pref-peekPieces')).toBeNull();
  });

  it('turns the movement indicators off for koma pieces, which do not show them', async () => {
    await openSite('/settings');
    expect(find<HTMLInputElement>('#pref-moveGuides').disabled).toBe(false);
    // The first visit has disc pieces; the other shape is koma.
    await click(findAll<HTMLInputElement>('input[name="pref-pieceShape"]').find((radio) => !radio.checked));
    expect(prefs.get().pieceShape).toBe('koma');
    expect(find<HTMLInputElement>('#pref-moveGuides').disabled).toBe(true);
    expect(find<HTMLInputElement>('#pref-moveGuides').checked).toBe(false);
  });

  it('says moves aloud where the player picks, and lets them hear a sample', async () => {
    const said: string[] = [];
    vi.stubGlobal('speechSynthesis', { cancel: () => undefined, speak: (utterance: { text: string }) => said.push(utterance.text) });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        readonly text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
    await openSite('/settings');
    expect(document.querySelector('#pref-speech-online')).toBeNull();
    await choose('spokenMoves', 'All');
    const reviewed = prefs.get().spokenPlaces.includes('review');
    await click(find('#pref-speech-review'));
    expect(prefs.get().spokenPlaces.includes('review')).toBe(!reviewed);
    await click(find('.ligungi-speech-places button'));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/Samurai/);
  });

  it('changes the sounds, playing the new set', async () => {
    const played: string[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.resolve();
    });
    await openSite('/settings');
    const other = findAll<HTMLInputElement>('input[name="pref-soundSet"]').find((radio) => !radio.checked)!;
    const set = other.id.slice('pref-soundSet-'.length);
    await click(other);
    expect(prefs.get().soundSet).toBe(set);
    expect(played).toHaveLength(1);
    expect(played[0]).toContain(`/${set}/Move.`);
  });

  it('turns on the sound on your turn, playing it when picked', async () => {
    const played: string[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.resolve();
    });
    await openSite('/settings');
    expect(prefs.get().turnSound).toBe('off');
    await choose('turnSound', 'In the background');
    expect(prefs.get().turnSound).toBe('background');
    expect(played).toHaveLength(1);
    expect(played[0]).toContain('/sfx/GenericNotify.');
    await choose('turnSound', 'Off');
    expect(prefs.get().turnSound).toBe('off');
    expect(played).toHaveLength(1);
  });
});

describe('browser notifications in the settings', () => {
  /** A browser that has not been asked yet and gives `answer` when asked; it keeps what it showed. */
  const browser = (answer: NotificationPermission) => {
    const shown: string[] = [];
    class FakeNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = () => {
        FakeNotification.permission = answer;
        return Promise.resolve(answer);
      };
      onclose: (() => void) | null = null;
      onclick: (() => void) | null = null;
      constructor(title: string) {
        shown.push(title);
      }
      close() {}
    }
    vi.stubGlobal('Notification', FakeNotification);
    // The page reads the permission again when the window gets the focus.
    window.dispatchEvent(new Event('focus'));
    return shown;
  };

  it('asks for permission and shows a sample when turned on', async () => {
    const shown = browser('granted');
    await openSite('/settings');
    await click(find('#pref-notifications'));
    await settle();
    expect(shown).toEqual(['Browser notifications']);
    expect(prefs.get().notifications).toBe(true);
    expect(find<HTMLInputElement>('#pref-notifications').checked).toBe(true);
    await click(find('#pref-notifications'));
    expect(prefs.get().notifications).toBe(false);
  });

  it('says so when the browser blocks them, showing them off even if they were on before', async () => {
    browser('denied');
    updatePrefs({ notifications: true });
    await openSite('/settings');
    expect(find<HTMLInputElement>('#pref-notifications').checked).toBe(false);
    await click(find('#pref-notifications'));
    await settle();
    expect(prefs.get().notifications).toBe(false);
    expect(help('pref-notifications')).toContain('blocking notifications');
  });

  it('cannot be turned on where the browser has none', async () => {
    vi.stubGlobal('Notification', undefined);
    window.dispatchEvent(new Event('focus'));
    await openSite('/settings');
    expect(find<HTMLInputElement>('#pref-notifications').disabled).toBe(true);
    expect(help('pref-notifications')).toContain('does not show notifications');
  });
});

describe('notifications with the site closed, in the settings', () => {
  it('are hidden until known and where the server has none', async () => {
    pushState.set('loading');
    await openSite('/settings', { account: ALICE });
    expect(document.querySelector('#pref-push')).toBeNull();
    pushState.set('unavailable');
    await settle();
    expect(document.querySelector('#pref-push')).toBeNull();
  });

  it('ask a visitor to sign in, and say why a browser cannot have them', async () => {
    pushState.set('off');
    await openSite('/settings');
    expect(find<HTMLInputElement>('#pref-push').disabled).toBe(true);
    expect(help('pref-push')).toContain('Sign in to get them on this device.');

    pushState.set('unsupported');
    await settle();
    expect(help('pref-push')).toContain('add ligungi to the Home Screen');
    pushState.set('denied');
    await settle();
    expect(help('pref-push')).toContain('blocking notifications');
  });

  it('show as on for a signed-in player whose device has them', async () => {
    pushState.set('on');
    await openSite('/settings', { account: ALICE });
    expect(find<HTMLInputElement>('#pref-push').checked).toBe(true);
    expect(find<HTMLInputElement>('#pref-push').disabled).toBe(false);
    expect(help('pref-push')).toContain('even with the site closed');
  });
});
