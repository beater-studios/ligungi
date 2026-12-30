// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, gameView } from '../support/fixtures.ts';

const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(async () => {
  await resetSite();
  updatePrefs({ screenReader: true });
});

/** Opens the game `view` as Alice (White), the server answering with it. */
const openGame = async (view: GameView) => {
  server.get('/api/games/:id', view);
  await openSite(`/${view.id}`, { account: ALICE });
};

/** The game as the server sends it again over the socket. */
const update = async (view: GameView) => {
  server.push({ t: 'game', game: view });
  await settle();
};

const log = () => findAll('.ligungi-blind__log p').map((entry) => entry.textContent ?? '');

/** Types `text` in the panel's field and returns what the panel said back. */
const command = async (text: string): Promise<string[]> => {
  const before = log().length;
  await type(find<HTMLInputElement>('#blind-command'), text);
  await submit(find('#blind-command').closest('form')!);
  return log().slice(before);
};

/** A Beginner game (no draft, so the first move is a move on the board), White to move. */
const beginner = (overrides: Partial<GameView> = {}) => gameView({ mode: 'beginner', canAbort: false, ...overrides });

/** The keyboard board's button for a square, found by how it is read (`5-9`). */
const square = (name: string) =>
  findAll<HTMLButtonElement>('.ligungi-blind__square').find(
    (button) => button.getAttribute('aria-label')?.startsWith(`${name}:`) || button.getAttribute('aria-label')?.startsWith(`${name},`),
  );
const keyOn = async (element: Element, key: string) => {
  await act(() => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  await settle();
};

describe('the screen reader mode in a game', () => {
  it('takes the place of the typed move field, with the cursor in it', async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(beginner());
    expect(document.querySelector('.ligungi-keyboard-move')).toBeNull();
    expect(document.activeElement).toBe(find('#blind-command'));
    // The board stays on screen for anyone helping, hidden from the screen reader.
    expect(find('.round__app__board').getAttribute('aria-hidden')).toBe('true');
  });

  it('answers questions about the position, the clocks and the help', async () => {
    await openGame(beginner());
    expect((await command('p'))[0]).toMatch(/^White to move\. White: General on 6-9; Marshal on 5-9;/);
    expect(await command('c 5-9')).toEqual(['5-9: white Marshal.']);
    expect(await command('c 5-5')).toEqual(['5-5: empty.']);
    expect(await command('m')).toEqual([
      "White's hand: Major General 2, Lancer 2, Knight 1, Ninja 1, and Soldier 1. Black's hand: Major General 2, Lancer 2, Knight 1, Ninja 1, and Soldier 1.",
    ]);
    expect((await command('l 6-9'))[0]).toMatch(/^White General on 6-9: moves to 6-8/);
    expect(await command('u')).toEqual(['No move yet.']);
    expect(await command('r')).toEqual(['White, alice: 5:00. Black, bob: 5:00.']);
    expect(await command('g')).toEqual(['This page has no goal.']);
    expect(await command('xyz')).toEqual(['I did not understand. Type h to hear the help.']);
    const help = await command('h');
    expect(help).toHaveLength(6);
    expect(help[0]).toMatch(/^To play, type the destination square and the piece/);
    // An empty field says nothing.
    expect(await command('  ')).toEqual([]);
  });

  it('plays a typed move that matches one legal move, and lists them numbered when several match', async () => {
    await openGame(beginner());
    expect(await command('samurai 1-1')).toEqual(['No legal move matches that.']);
    const options = await command('4-7');
    expect(options[0]).toBe('7 moves match. Type the number:');
    expect(options[6]).toBe('6: White: Lancer from 5-8 to 4-7, stacked on the white Samurai, tier 2.');
    expect(await command('9')).toEqual(['I did not understand. Type h to hear the help.']);
    await command('6');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'e2f3=', ply: 0 }]);
  });

  it('plays a move typed in the machine notation at once', async () => {
    await openGame(beginner());
    expect(await command('d1d2')).toEqual([]);
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it("says when it is not the player's turn", async () => {
    await openGame(beginner({ moves: ['d1d2'] }));
    expect(await command('d9d8')).toEqual(['It is not your turn.']);
    expect(await command('done')).toEqual(['It is not your turn.']);
    expect(server.sent('move')).toEqual([]);
  });

  it('ends the draft with done', async () => {
    await openGame(gameView({ moves: ['M*e1', 'M*e9'], canAbort: false }));
    await command('done');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'done', ply: 2 }]);
  });

  it('announces the moves as they come, a takeback, and a whole game loaded at once', async () => {
    await openGame(beginner());
    await update(beginner({ moves: ['d1d2'] }));
    expect(log().at(-1)).toBe('White: General from 6-9 to 6-8.');
    await update(beginner({ moves: ['d1d2', 'f9f8'] }));
    expect(log().at(-1)).toBe('Black: General from 4-1 to 4-2.');
    expect(await command('u')).toEqual(['Black: General from 4-1 to 4-2.']);

    await update(beginner({ moves: ['d1d2'] }));
    expect(log().at(-1)).toBe('Move taken back.');
    await update(beginner({ moves: [] }));
    expect(log().at(-1)).toBe('Start, before the first move.');

    const before = log().length;
    await update(beginner({ moves: ['d1d2', 'f9f8', 'e1d1', 'a7a6', 'd1e1'] }));
    // Only the last move is read, not all five.
    expect(log().slice(before)).toEqual(['5 moves loaded. The last one:', 'White: Marshal from 6-9 to 5-9.']);
  });

  it('steps through the moves, and goes back to the current one when a move is typed on an earlier one', async () => {
    await openGame(beginner({ moves: ['d1d2', 'f9f8'] }));
    expect(await command('<')).toEqual(['Move 1. White: General from 6-9 to 6-8.']);
    expect(await command('start')).toEqual(['Start, before the first move.']);
    expect(await command('>')).toEqual(['Move 1. White: General from 6-9 to 6-8.']);
    expect(await command('>')).toEqual(['Current move.']);
    await command('<');
    expect(await command('end')).toEqual(['Current move.']);

    await command('<');
    expect(await command('d1e1')).toEqual(['You were looking at an earlier move. Back to the current one: type the move again.', 'Current move.']);
    expect(server.sent('move')).toEqual([]);
    expect(findAll('.rmoves z7yx').map((move) => move.classList.contains('a1t'))).toEqual([false, true]);
  });

  it('offers a draw, and resigns only when the command is typed twice in a row', async () => {
    await openGame(beginner({ moves: ['d1d2', 'f9f8'] }));
    await command('draw');
    expect(server.sent('draw')).toEqual([{ t: 'draw', game: 'abcd1234', action: 'offer' }]);

    expect(await command('resign')).toEqual(['To confirm, type resign again.']);
    await command('p');
    expect(await command('resign')).toEqual(['To confirm, type resign again.']);
    expect(server.sent('resign')).toEqual([]);
    await command('resign');
    expect(server.sent('resign')).toEqual([{ t: 'resign', game: 'abcd1234' }]);
  });

  it('asks again to confirm resigning after a move, whoever played it', async () => {
    await openGame(beginner({ moves: ['d1d2', 'f9f8'] }));
    await command('resign');
    await update(beginner({ moves: ['d1d2', 'f9f8', 'e1d1'] }));
    expect(await command('resign')).toEqual(['To confirm, type resign again.']);
    await update(beginner({ moves: ['d1d2', 'f9f8', 'e1d1', 'a7a6'] }));
    await click(square('6-9'));
    await click(square('5-9'));
    expect(await command('resign')).toEqual(['To confirm, type resign again.']);
    expect(server.sent('resign')).toEqual([]);
  });

  it('forgets the numbered moves once another position is shown', async () => {
    updatePrefs({ screenReader: true });
    await openSite('/analysis?mode=beginner');
    expect((await command('4-7'))[0]).toBe('7 moves match. Type the number:');
    await openSite(`/analysis?fen=${encodeURIComponent('4m4/9/9/9/9/9/9/9/4M4 w - beginner p w')}`);
    expect(await command('6')).toEqual(['I did not understand. Type h to hear the help.']);
    expect(findAll('.tview2 move')).toHaveLength(0);
  });

  it('does not write the board again for each line it says', async () => {
    await openGame(beginner());
    const board = find('.ligungi-blind__square').parentElement!.parentElement!;
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(board, { subtree: true, childList: true, attributes: true, characterData: true });
    await type(find<HTMLInputElement>('#blind-command'), 'p');
    await command('c 5-9');
    expect(changes).toEqual([]);
    observer.disconnect();
  });

  it("reads the opponent's draw offer and the result, after which draw and resign are gone", async () => {
    const view = beginner({ moves: ['d1d2', 'f9f8'] });
    await openGame(view);
    await update({ ...view, drawOffer: 'black' });
    expect(log().at(-1)).toBe('Your opponent offers a draw');
    await command('draw');
    expect(server.sent('draw')).toEqual([{ t: 'draw', game: 'abcd1234', action: 'accept' }]);

    await update({ ...view, status: 'ended', outcome: { winner: null, reason: 'agreement' }, endedAt: Date.UTC(2026, 11, 5, 12, 10) });
    expect(log().at(-1)).toBe('Draw by agreement');
    expect(await command('draw')).toEqual(['This command does not exist on this page.']);
    expect(await command('resign')).toEqual(['This command does not exist on this page.']);
  });

  it('warns once when the last 20 seconds of the player start', async () => {
    const view = beginner({ moves: ['d1d2', 'f9f8'], clock: { white: 15_000, black: 300_000, running: 'white' } });
    await openGame(view);
    expect(log().filter((entry) => entry === 'Your last 20 seconds.')).toHaveLength(1);
    // The clocks again from the server, still under 20 seconds: not said twice.
    await update({ ...view, clock: { white: 14_000, black: 300_000, running: 'white' } });
    expect(log().filter((entry) => entry === 'Your last 20 seconds.')).toHaveLength(1);
  });

  it('says when the game has no clock', async () => {
    await openGame(beginner({ rated: false, timeControl: null, clock: null }));
    expect(await command('r')).toEqual(['This game has no clock.']);
  });
});

describe('the keyboard board of the screen reader mode', () => {
  it('moves between the squares with the arrow keys, one tab stop for the whole board', async () => {
    await openGame(beginner());
    const focusable = () => findAll('.ligungi-blind__square').filter((button) => button.tabIndex === 0);
    expect(focusable()).toHaveLength(1);
    const start = focusable()[0]!;
    expect(start.getAttribute('aria-label')).toMatch(/^9-9:/);
    await keyOn(start, 'ArrowLeft');
    expect(focusable()[0]).toBe(start);
    await keyOn(start, 'ArrowRight');
    expect(focusable()[0]!.getAttribute('aria-label')).toMatch(/^8-9:/);
    expect(document.activeElement).toBe(focusable()[0]);
    await keyOn(focusable()[0]!, 'ArrowUp');
    expect(focusable()[0]!.getAttribute('aria-label')).toMatch(/^8-8:/);
    await keyOn(focusable()[0]!, 'ArrowDown');
    expect(focusable()[0]!.getAttribute('aria-label')).toMatch(/^8-9:/);
  });

  it('picks a piece and then its destination, and cancels with Escape', async () => {
    await openGame(beginner());
    await click(square('6-9'));
    expect(log().at(-1)).toBe('White General on 6-9 picked. Now the destination.');
    expect(square('6-9')!.getAttribute('aria-pressed')).toBe('true');
    expect(square('6-8')!.getAttribute('aria-label')).toBe('6-8: empty. possible destination.');
    expect(square('6-8')!.classList.contains('is-target')).toBe(true);

    await keyOn(square('6-9')!, 'Escape');
    expect(log().at(-1)).toBe('Choice cancelled.');
    expect(findAll('.ligungi-blind__square.is-target')).toHaveLength(0);

    // A square without a piece to pick is read.
    await click(square('5-5'));
    expect(log().at(-1)).toBe('5-5: empty.');

    await click(square('6-9'));
    await click(square('6-8'));
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('drops a piece from the hand', async () => {
    await openGame(beginner());
    const ninja = findAll<HTMLButtonElement>('.ligungi-blind__hand button').find((button) => button.textContent === 'Ninja 1');
    await click(ninja);
    expect(log().at(-1)).toBe('Ninja from the hand picked. Now the square.');
    expect(ninja!.getAttribute('aria-pressed')).toBe('true');
    await click(square('9-9'));
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'Y*a1', ply: 0 }]);
  });

  it("offers nothing to pick on the opponent's turn", async () => {
    await openGame(beginner({ moves: ['d1d2'] }));
    expect(document.querySelector('.ligungi-blind__hand')).toBeNull();
    await click(square('5-9'));
    expect(log().at(-1)).toBe('5-9: white Marshal.');
  });
});
