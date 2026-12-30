// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { visualSquares } from '@ligungi/board';
import { fromRulebook, parseSquare, toRulebook, type Color, type Square } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, settle } from '../support/site.tsx';
import { updatePrefs } from '../../src/prefs/prefs.ts';

beforeEach(resetSite);
afterEach(() => vi.restoreAllMocks());

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
/** Picks the option `label` of the choice `name`, as a player clicking it. */
const choose = (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label)));
const squares = () => findAll<HTMLButtonElement>('.ligungi-coords__grid button');
const squareButton = (square: Square, orientation: Color = 'white') => squares()[visualSquares(orientation).indexOf(square)]!;
const prompt = () => find('.ligungi-coords__prompt').textContent ?? '';

/** The square the prompt names, in either notation. */
const asked = (): Square => {
  const rulebook = /^(\d)-(\d)$/.exec(prompt());
  return rulebook ? fromRulebook(Number(rulebook[1]), Number(rulebook[2])) : parseSquare(prompt())!;
};

/** Ends the round, as if its 30 seconds were over. */
const timeUp = async () => {
  const now = performance.now();
  vi.spyOn(performance, 'now').mockReturnValue(now + 31_000);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  await settle();
};

describe('the coordinate trainer', () => {
  it('asks for squares by name, counts the right clicks, and keeps the best score of the round', async () => {
    await openSite('/coordinates');
    expect(find('.ligungi-coords__best').textContent).toBe('Best: 0');
    await click(button('Start'));
    expect(prompt()).toMatch(/^\d-\d$/);

    const first = asked();
    await click(squareButton(first));
    expect(find('.ligungi-coords__score').textContent).toBe('Score: 1');
    expect(find('main .ligungi-sr-only[role="status"]').textContent?.trim()).toBe('Right.');
    expect(asked()).not.toBe(first);

    const wrong = visualSquares('white').find((square) => square !== asked())!;
    await click(squareButton(wrong));
    expect(find('.ligungi-coords__score').textContent).toBe('Score: 1');
    expect(squareButton(wrong).classList.contains('is-bad')).toBe(true);
    expect(find('main .ligungi-sr-only[role="status"]').textContent?.trim()).toBe('Wrong.');

    await timeUp();
    expect(find('.ligungi-coords__result').textContent).toContain('1 right. New best!');
    expect(find('.ligungi-coords__best').textContent).toBe('Best: 1');
    expect(JSON.parse(localStorage.getItem('ligungi.coordinates') ?? '{}')).toEqual({ 'find-rulebook': 1 });
    expect(button('Play again')).toBeDefined();
  });

  it('keeps a best score apart for each mode and notation, and only beats it with more', async () => {
    localStorage.setItem('ligungi.coordinates', JSON.stringify({ 'find-machine': 1 }));
    await openSite('/coordinates');
    expect(find('.ligungi-coords__best').textContent).toBe('Best: 0');
    await choose('coords-style', 'Machine');
    expect(find('.ligungi-coords__best').textContent).toBe('Best: 1');

    await click(button('Start'));
    expect(prompt()).toMatch(/^[a-i][1-9]$/);
    await click(squareButton(asked()));
    await timeUp();
    // Matching the best score is not a new best.
    expect(find('.ligungi-coords__result').textContent?.trim()).toBe('1 right.');
    expect(JSON.parse(localStorage.getItem('ligungi.coordinates') ?? '{}')).toEqual({ 'find-machine': 1 });
  });

  it('names a lit square by its column and row, with the board turned for Black', async () => {
    await openSite('/coordinates');
    await choose('coords-mode', 'Name the square');
    await choose('coords-color', 'Black');
    await click(button('Start'));
    expect(prompt()).toBe('Which square is this?');

    const target = visualSquares('black')[squares().findIndex((element) => element.classList.contains('is-target'))]!;
    const { column, row } = toRulebook(target);
    const rows = findAll<HTMLButtonElement>('.ligungi-coords__pick [role="group"]')[1]!.querySelectorAll('button');
    // A row means nothing before the column.
    expect([...rows].every((element) => element.disabled)).toBe(true);

    const pick = async (group: number, value: string) =>
      click([...findAll('.ligungi-coords__pick [role="group"]')[group]!.querySelectorAll('button')].find((element) => element.textContent === value));
    await pick(0, String(column));
    await pick(1, String(row));
    expect(find('.ligungi-coords__score').textContent).toBe('Score: 1');

    const next = visualSquares('black')[squares().findIndex((element) => element.classList.contains('is-target'))]!;
    const wrongColumn = String((toRulebook(next).column % 9) + 1);
    await pick(0, wrongColumn);
    await pick(1, String(toRulebook(next).row));
    expect(find('.ligungi-coords__score').textContent).toBe('Score: 1');
  });

  it('can hide the coordinates on the edge of the board', async () => {
    await openSite('/coordinates');
    expect(document.querySelector('.ligungi-coords__columns')).not.toBeNull();
    await click(find('#coords-labels'));
    expect(document.querySelector('.ligungi-coords__columns')).toBeNull();
    expect(find('.ligungi-coords__board').classList.contains('has-labels')).toBe(false);
  });

  it('for a screen reader, says where each square stands and moves along the board with the arrow keys', async () => {
    updatePrefs({ screenReader: true });
    await openSite('/coordinates');
    await click(button('Start'));
    expect(squares()[10]!.getAttribute('aria-label')).toBe('column 2 from the left, row 2 from the top');
    expect(squares().filter((element) => element.tabIndex === 0)).toHaveLength(1);

    const press = async (index: number, key: string) => {
      await act(() => {
        squares()[index]!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });
      await settle();
    };
    await press(0, 'ArrowRight');
    expect(squares()[1]!.tabIndex).toBe(0);
    await press(1, 'ArrowDown');
    expect(squares()[10]!.tabIndex).toBe(0);
    // Off the edge of the board, the focus stays.
    await press(10, 'ArrowLeft');
    await press(9, 'ArrowLeft');
    expect(squares()[9]!.tabIndex).toBe(0);

    await timeUp();
    vi.restoreAllMocks();
    await choose('coords-mode', 'Name the square');
    await click(button('Play again'));
    expect(prompt()).toMatch(/^Which square is this\? The marked square is at column \d from the left, row \d from the top\.$/);
  });
});
