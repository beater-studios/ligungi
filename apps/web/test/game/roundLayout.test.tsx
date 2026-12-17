// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ClockView, GameView, TimeControl } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, gameView } from '../support/fixtures.ts';

const { prefs, updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Opens the game `view` as Alice (White), the server answering with it. */
const openGame = async (view: GameView) => {
  server.get('/api/games/:id', view);
  await openSite(`/${view.id}`, { account: ALICE });
};

/** A Beginner game (no draft, so the first move is a move on the board), White to move. */
const beginner = (overrides: Partial<GameView> = {}) => gameView({ mode: 'beginner', canAbort: false, ...overrides });

const press = async (key: string, target: EventTarget = document.body, options: KeyboardEventInit = {}) => {
  await act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
  });
  await settle();
};

/** Which move of the list is shown, by its index; -1 for the start. */
const shownMove = () => findAll('.rmoves z7yx:not(.empty)').findIndex((move) => move.classList.contains('a1t'));
const button = (title: string) => find<HTMLButtonElement>(`.rbuttons button[title="${title}"]`);

/** The sound files the page played, by name (`LowTime`, `CountDown5`). */
const sounds = () => {
  const played: string[] = [];
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.src.split('/').pop()!.split('.')[0]!);
    return Promise.resolve();
  });
  return played;
};

describe('the zen mode of a game', () => {
  it('turns on from its button and the Z key, and off from its exit button, sizing the board to what is under it', async () => {
    const observed: Element[] = [];
    let disconnected = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly callback: () => void;
        constructor(callback: () => void) {
          this.callback = callback;
        }
        observe(element: Element) {
          observed.push(element);
          this.callback();
        }
        disconnect() {
          disconnected++;
        }
      },
    );
    await openGame(beginner());
    Object.defineProperty(find('.round__underboard'), 'offsetHeight', { value: 120 });

    await click(find('.rbuttons button[aria-label="Zen mode"]'));
    expect(prefs.get().zen).toBe(true);
    expect(document.body.classList.contains('ligungi-zen')).toBe(true);
    // The board fills the window less the height of what is under it.
    expect(observed).toEqual([find('.round__underboard')]);
    expect(document.body.style.getPropertyValue('--ligungi-zen-under')).toBe('120px');

    await click(find('.ligungi-zen-exit'));
    expect(prefs.get().zen).toBe(false);
    expect(document.body.classList.contains('ligungi-zen')).toBe(false);
    expect(document.querySelector('.ligungi-zen-exit')).toBeNull();
    expect(disconnected).toBe(1);
    expect(document.body.style.getPropertyValue('--ligungi-zen-under')).toBe('');

    await press('z');
    expect(prefs.get().zen).toBe(true);
    await press('Z');
    expect(prefs.get().zen).toBe(false);
  });

  it('leaves Z alone when its shortcut is turned off in the settings', async () => {
    updatePrefs({ zenKey: false });
    await openGame(beginner());
    await press('z');
    expect(prefs.get().zen).toBe(false);
  });

  it('ignores Z with a modifier or while typing', async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(beginner());
    await press('z', document.body, { ctrlKey: true });
    await press('z', document.body, { metaKey: true });
    await press('z', find('.ligungi-keyboard-move input'));
    expect(prefs.get().zen).toBe(false);
  });

  it('leaves the zen mode when the page closes', async () => {
    updatePrefs({ zen: true });
    await openGame(beginner());
    expect(document.body.classList.contains('ligungi-zen')).toBe(true);
    await resetSite();
    expect(document.body.classList.contains('ligungi-zen')).toBe(false);
  });
});

describe('the move list of a game', () => {
  it('steps through the moves with its buttons and the arrow keys, but not while typing', async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(beginner({ moves: ['d1d2', 'f9f8', 'e1d1'] }));
    expect(shownMove()).toBe(2);
    expect(button('Next').disabled).toBe(true);

    await click(button('Previous'));
    expect(shownMove()).toBe(1);
    await click(button('Next'));
    expect(shownMove()).toBe(2);

    await press('ArrowLeft');
    expect(shownMove()).toBe(1);
    await press('Home');
    expect(shownMove()).toBe(-1);
    expect(button('Previous').disabled).toBe(true);
    await press('ArrowRight');
    expect(shownMove()).toBe(0);
    await press('End');
    expect(shownMove()).toBe(2);
    await press('ArrowUp');
    expect(shownMove()).toBe(-1);
    await press('ArrowDown');
    expect(shownMove()).toBe(2);

    await press('ArrowLeft', find('.ligungi-keyboard-move input'));
    expect(shownMove()).toBe(2);
    await click(findAll('.rmoves z7yx:not(.empty)')[0]);
    expect(shownMove()).toBe(0);
  });

  it('brings the board back to the current move when a move is typed on an earlier one', async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(beginner({ moves: ['d1d2', 'f9f8'] }));
    await press('Home');
    await type(find<HTMLInputElement>('.ligungi-keyboard-move input'), 'e1e2');
    await submit(find('.ligungi-keyboard-move'));
    expect(shownMove()).toBe(1);
    expect(server.sent('move')).toEqual([]);
  });
});

describe('the kanji on the game screen', () => {
  it('are marked as Japanese in the rulebook notation, so a screen reader reads them as such', async () => {
    updatePrefs({ notation: 'rulebook' });
    await openGame(beginner({ moves: ['d1d2', 'f9f8'] }));
    const marked = findAll('.rmoves z7yx span[lang="ja"]');
    expect(marked).toHaveLength(2);
    expect(marked.every((span) => /^[\u4e00-\u9fff]+$/.test(span.textContent ?? ''))).toBe(true);
    // The move number and squares stay in the page's language.
    expect(findAll('.rmoves z7yx')[0]!.textContent).toMatch(/^\d-\d-\d/);
  });
});

describe('the clocks of a game', () => {
  const byoyomi = (periods: number): TimeControl => ({ initial: 300, increment: 0, byoyomi: 30, periods });
  const clockGame = (timeControl: TimeControl, clock: ClockView) => beginner({ moves: ['d1d2', 'f9f8'], timeControl, clock });
  const clockOf = (color: 'white' | 'black') => find(`.rclock-${color}`);

  it('shows the main time of a byo-yomi clock with the periods to come', async () => {
    await openGame(clockGame(byoyomi(3), { white: 390_000, black: 30_000 + 90_000, running: null }));
    expect(clockOf('white').querySelector('.time')?.textContent).toBe('5:00');
    expect(clockOf('white').querySelector('.ligungi-byoyomi__periods')?.textContent).toBe('+3×30s');
    expect(clockOf('white').classList.contains('ligungi-byoyomi')).toBe(true);
    expect(clockOf('black').querySelector('.time')?.textContent).toBe('0:30');
    expect(clockOf('black').classList.contains('emerg')).toBe(false);
  });

  it('shows the period and how many are left once the main time is over, in warning color at its end', async () => {
    await openGame(clockGame(byoyomi(1), { white: 25_000, black: 5_000, running: null }));
    expect(clockOf('white').querySelector('.time')?.textContent).toBe('0:25');
    expect(clockOf('white').querySelector('.ligungi-byoyomi__periods')?.textContent).toBe('×1');
    expect(clockOf('white').querySelector('.ligungi-byoyomi__periods')?.getAttribute('title')).toBe('Last period');
    expect(clockOf('white').classList.contains('emerg')).toBe(false);
    expect(clockOf('black').classList.contains('emerg')).toBe(true);
  });

  it('beeps once when the last ten seconds of the player period start', async () => {
    const played = sounds();
    await openGame(clockGame(byoyomi(2), { white: 40_000, black: 60_000, running: 'white' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(played.filter((name) => name === 'LowTime')).toEqual(['LowTime']);
  });

  it("counts the player's last seconds aloud, or with the countdown sounds", async () => {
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
    updatePrefs({ byoyomiCount: 'voice' });
    await openGame(clockGame(byoyomi(2), { white: 35_000, black: 60_000, running: 'white' }));
    expect(said).toEqual(['5']);

    await resetSite();
    const played = sounds();
    updatePrefs({ byoyomiCount: 'sounds' });
    await openGame(clockGame(byoyomi(2), { white: 34_500, black: 60_000, running: 'white' }));
    expect(played.filter((name) => name.startsWith('CountDown'))).toEqual(['CountDown5']);
  });

  it("stays quiet on the opponent's low time and before the warning", async () => {
    const played = sounds();
    await openGame(clockGame(byoyomi(2), { white: 50_000, black: 35_000, running: 'black' }));
    expect(clockOf('black').classList.contains('emerg')).toBe(true);
    await resetSite();
    await openGame(clockGame(byoyomi(2), { white: 55_000, black: 60_000, running: 'white' }));
    expect(clockOf('white').classList.contains('emerg')).toBe(false);
    await resetSite();
    await openGame(clockGame({ initial: 300, increment: 3 }, { white: 200_000, black: 10_000, running: 'black' }));
    expect(clockOf('black').classList.contains('emerg')).toBe(true);
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(played.filter((name) => name === 'LowTime')).toEqual([]);
  });

  it('warns in the last half of a period shorter than twenty seconds', async () => {
    const short: TimeControl = { initial: 60, increment: 0, byoyomi: 10, periods: 1 };
    await openGame(clockGame(short, { white: 6_000, black: 4_000, running: null }));
    expect(clockOf('white').classList.contains('emerg')).toBe(false);
    expect(clockOf('black').classList.contains('emerg')).toBe(true);
  });

  it('beeps once when the last 20 seconds of a plain clock start, only for the player', async () => {
    const played = sounds();
    await openGame(clockGame({ initial: 300, increment: 3 }, { white: 15_000, black: 10_000, running: 'white' }));
    expect(clockOf('white').classList.contains('emerg')).toBe(true);
    expect(clockOf('black').classList.contains('emerg')).toBe(true);
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(played.filter((name) => name === 'LowTime')).toEqual(['LowTime']);
  });
});

describe('who starts a game', () => {
  it('says so in the game card when the draw gave Black the first move, and nothing when White starts', async () => {
    await openGame(beginner({ firstPlayer: 'black' }));
    expect(find('.ligungi-game-info').textContent).toContain('Black starts: who starts was drawn.');
    await resetSite();
    await openGame(beginner());
    expect(find('.ligungi-game-info').textContent).not.toContain('Black starts');
  });
});

describe('the memory training in a game', () => {
  /** White stacked a Lancer on c7, checking the black Marshal. */
  const CHECK = ['d3c4', 'J*c9', 'N*f2', 'Y*g7', 'N*c4', 'b8a8', 'P*a2', 'R*f8', 'c4c7='];
  const checked = (overrides: Partial<GameView> = {}) => beginner({ rated: false, moves: CHECK, ...overrides });
  const board = () => find('.main-board .gg-wrap');
  const hover = async (square: string) => {
    const target = findAll('.gg-sq').find((node) => node.dataset.square === square)!;
    await act(() => {
      const event = new MouseEvent('pointerover', { bubbles: true });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      target.dispatchEvent(event);
    });
    await settle();
  };
  const tower = () => findAll('.gg-sq').find((node) => node.querySelector('.gg-height'))!.dataset.square!;

  it('says the check beside the name on an invisible board, marks no square and keeps the height of a tower to itself', async () => {
    updatePrefs({ pieceVisibility: 'invisible' });
    await openGame(checked());
    expect(board().classList.contains('gg-invisible-pieces')).toBe(true);
    expect(document.querySelector('.gg-check')).toBeNull();
    expect(find('.ruser-top .ligungi-in-check').textContent).toBe('In check');
    expect(document.querySelector('.ruser-bottom .ligungi-in-check')).toBeNull();
    expect(findAll('.gg-hand-piece').length).toBeGreaterThan(0);
    await hover(tower());
    expect(find('.ligungi-tower h2').textContent).toBe('Piece');
    expect(find('.ligungi-tower').textContent).toContain('Hidden pieces');
  });

  it('leaves the check on the board when only the colors show', async () => {
    updatePrefs({ pieceVisibility: 'color' });
    await openGame(checked());
    expect(board().classList.contains('gg-hidden-pieces')).toBe(true);
    expect(document.querySelector('.gg-check')).not.toBeNull();
    expect(document.querySelector('.ligungi-in-check')).toBeNull();
    await hover(tower());
    expect(find('.ligungi-tower h2').textContent).toBe('Tower of 2');
  });

  it('leaves a spectator at least the colors, as they did not follow the game from the start', async () => {
    updatePrefs({ pieceVisibility: 'invisible' });
    await openGame(checked({ you: null }));
    expect(board().classList.contains('gg-hidden-pieces')).toBe(true);
    expect(board().classList.contains('gg-invisible-pieces')).toBe(false);
  });

  it('never applies to a rated game', async () => {
    updatePrefs({ pieceVisibility: 'invisible' });
    await openGame(checked({ rated: true }));
    expect(board().classList.contains('gg-hidden-pieces')).toBe(false);
    expect(document.querySelector('.gg-check')).not.toBeNull();
    expect(document.querySelector('.ligungi-in-check')).toBeNull();
  });
});
