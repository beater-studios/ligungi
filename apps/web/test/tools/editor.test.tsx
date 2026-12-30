// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { initialPosition, parseFen, toFen } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, settle, submit, type } from '../support/site.tsx';
import { updatePrefs } from '../../src/prefs/prefs.ts';

beforeEach(resetSite);
afterEach(() => vi.restoreAllMocks());

const button = (label: string) =>
  findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label || element.getAttribute('aria-label') === label);
/** The board's square at the rulebook's `column-row`. */
const square = (label: string) => find<HTMLButtonElement>(`.ligungi-editor__sq[aria-label^="Square ${label}:"]`);
const squareWith = (contents: string) =>
  findAll<HTMLButtonElement>('.ligungi-editor__sq').find((element) => element.getAttribute('aria-label')?.endsWith(`: ${contents}`));
const fen = () => find<HTMLInputElement>('.ligungi-editor__fen input').value;
const status = () => find('.ligungi-editor__card [role="status"]').textContent ?? '';

describe('the board editor', () => {
  it("starts from the Introductory mode's position, which opens in the analysis or against the computer", async () => {
    await openSite('/editor');
    expect(fen()).toBe(toFen(initialPosition('intro')));
    expect(status()).toBe('Valid position: it can open in the analysis.');
    await click(button('Open in the analysis'));
    expect(window.location.pathname).toBe('/analysis');
    expect(new URLSearchParams(window.location.search).get('fen')).toBe(toFen(initialPosition('intro')));

    await openSite('/editor');
    await click(button('Play the computer'));
    expect(window.location.pathname).toBe('/computer');
  });

  it('stacks the piece picked on a square, and takes the top one off with the eraser or a right click', async () => {
    await openSite('/editor');
    await click(button('Marshals only'));
    expect(status()).toContain('Valid position');
    await click(button('Soldier (Black)'));
    expect(button('Soldier (Black)')?.getAttribute('aria-pressed')).toBe('true');
    await click(square('5-5'));
    await click(square('5-5'));
    await click(button('General (White)'));
    await click(square('5-5'));
    expect(square('5-5').getAttribute('aria-label')).toBe('Square 5-5: Soldier (Black), Soldier (Black), General (White)');
    expect(square('5-5').querySelector('i')?.textContent).toBe('3');

    await click(button('Eraser'));
    await click(square('5-5'));
    expect(square('5-5').getAttribute('aria-label')).toBe('Square 5-5: Soldier (Black), Soldier (Black)');
    await click(square('5-5'));
    await act(() => {
      square('5-5').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(square('5-5').getAttribute('aria-label')).toBe('Square 5-5: empty');
  });

  it('says what keeps a position from being valid, and opens nothing until it is', async () => {
    await openSite('/editor');
    await click(button('Marshals only'));
    await click(button('Eraser'));
    await click(squareWith('Marshal (White)'));
    expect(findAll('.ligungi-warnings li').map((item) => item.textContent)).toEqual(['White: the Marshal is missing from the board.']);
    expect(button('Open in the analysis')?.disabled).toBe(true);
    expect(button('Play the computer')?.disabled).toBe(true);

    await click(button('General (White)'));
    await click(squareWith('Marshal (Black)'));
    expect(status()).toContain('A piece stands on the Marshal');
  });

  it('shows in the hands what a loaded position has beyond its mode, so it can be taken out', async () => {
    // The Introductory mode has no Cannon.
    await openSite(`/editor?fen=${encodeURIComponent('4m4/9/9/9/9/9/9/9/4M4 w C intro p w')}`);
    expect(status()).not.toContain('Valid position');
    expect(button('Add Cannon to the hand')?.disabled).toBe(true);
    await click(button('Take Cannon out of the hand'));
    expect(parseFen(fen()).hands.white.cannon).toBe(0);
  });

  it('fills the hands up to what the mode allows', async () => {
    await openSite('/editor');
    await click(button('Marshals only'));
    const add = button('Add General to the hand')!;
    const remove = button('Take General out of the hand')!;
    expect(remove.disabled).toBe(true);
    await click(add);
    expect(parseFen(fen()).hands.white.general).toBe(1);
    // The mode has one General per side: with it in the hand, there is no room for another.
    expect(button('Add General to the hand')?.disabled).toBe(true);
    await click(button('Take General out of the hand'));
    expect(parseFen(fen()).hands.white.general).toBe(0);
    // Nor with it on the board.
    await click(button('General (White)'));
    await click(square('5-5'));
    expect(button('Add General to the hand')?.disabled).toBe(true);
  });

  it('changes the mode and who moves, and sets up the starting position of a mode that has one', async () => {
    await openSite('/editor');
    await click(button('Marshals only'));
    const mode = find<HTMLSelectElement>('#editor-mode');
    await act(() => {
      mode.value = 'beginner';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    await click(findAll<HTMLInputElement>('input[name="editor-turn"]').find((radio) => radio.closest('label')?.textContent?.includes('Black')));
    expect(parseFen(fen())).toMatchObject({ mode: 'beginner', turn: 'black' });

    await click(button("Mode's starting position"));
    expect(fen()).toBe(toFen(initialPosition('beginner')));
  });

  it('loads a pasted FEN or one from the address, and refuses one it cannot read', async () => {
    const position = toFen(initialPosition('beginner'));
    await openSite(`/editor?fen=${encodeURIComponent(position)}`);
    expect(fen()).toBe(position);

    await openSite('/editor');
    const input = find<HTMLInputElement>('.ligungi-editor__load input');
    await type(input, 'not a position');
    await submit(find('.ligungi-editor__load'));
    expect(find('.ligungi-editor__card .error').textContent).toBe('Invalid FEN.');
    await type(input, position);
    await submit(find('.ligungi-editor__load'));
    expect(fen()).toBe(position);
    expect(input.value).toBe('');
    expect(document.querySelector('.ligungi-editor__card .error')).toBeNull();
  });

  it('copies a link to the position, and says so when the browser refuses', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openSite('/editor');
    await click(button('Copy link'));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/editor?fen=${encodeURIComponent(fen())}`);
    expect(find('.ligungi-editor__card .ligungi-success:not([role])').textContent).toBe('Link copied.');

    writeText.mockImplementation(() => Promise.reject(new Error('denied')));
    await click(button('Copy link'));
    expect(find('.ligungi-editor__card .error').textContent).not.toBe('');
  });
});

describe('the board editor for a screen reader', () => {
  /** Types `text` as a command and gives the reply; the log may then also read out what changed in the position. */
  const command = async (text: string) => {
    const before = findAll('.ligungi-blind__log p').length;
    await type(find<HTMLInputElement>('#blind-command'), text);
    await submit(find('#blind-command').closest('form')!);
    return findAll('.ligungi-blind__log p')[before]?.textContent ?? '';
  };

  it('places and removes pieces on the board and in the hands, clears the board and sets who moves, by typing', async () => {
    updatePrefs({ screenReader: true });
    await openSite('/editor');
    expect(await command('clear')).toBe('Board empty.');
    expect(parseFen(fen()).board.every((tower) => tower.length === 0)).toBe(true);

    expect(await command('white marshal 5-9')).toMatch(/^Placed: white Marshal on /);
    expect(square('5-9').getAttribute('aria-label')).toBe('Square 5-9: Marshal (White)');
    expect(await command('remove 5-9')).toMatch(/^Removed: white Marshal on /);
    expect(await command('remove 5-9')).toMatch(/empty\.$/);

    expect(await command('hands black general')).toBe("Placed: black General, Black's hand.");
    expect(parseFen(fen()).hands.black.general).toBe(1);
    expect(await command('remove hands black general')).toBe("Removed: black General, Black's hand.");
    expect(await command('remove hands black general')).toBe("Black's hand: empty.");

    expect(await command('turn black')).toBe('Black to move.');
    expect(parseFen(fen()).turn).toBe('black');
    expect(await command('turn purple')).toBe('I did not understand. Type h to hear the help.');
    expect(await command('marshal 5-5 5-6')).toBe('I did not understand. Type h to hear the help.');
  });
});
