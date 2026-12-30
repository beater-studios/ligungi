// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ExplorerView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, resetSite, server, settle } = await import('../support/site.tsx');
const { failure } = await import('../support/server.ts');

beforeEach(resetSite);

const view = (...moves: string[]): ExplorerView => ({
  fen: '',
  total: { games: 10, white: 5, draws: 1, black: 4, rating: 1500 },
  moves: moves.map((move) => ({ move, games: 5, white: 3, draws: 0, black: 2, rating: 1500 })),
  updatedAt: Date.UTC(2026, 11, 1),
});

const rows = () => findAll<HTMLTableRowElement>('.ligungi-explorer__table tbody tr');
const steps = () => findAll('.ligungi-explorer__step').length;

describe('the draft explorer', () => {
  it('takes one step per position: the rows of the one before cannot be picked while the next ones come', async () => {
    let answer: (view: ExplorerView) => void = () => undefined;
    server.get('/api/explorer', view('M*e1', 'M*d1'));
    await openSite('/explorer');
    expect(rows()).toHaveLength(2);
    const text = rows().map((row) => row.cells[0]!.textContent);

    server.get('/api/explorer', () => new Promise((resolve) => (answer = resolve)));
    await click(rows()[0]);
    expect(steps()).toBe(1);
    // Still there, as they read before, but out of reach.
    expect(rows().map((row) => row.cells[0]!.textContent)).toEqual(text);
    expect(find('.ligungi-explorer__waiting').getAttribute('aria-busy')).toBe('true');
    const after = board.fen;
    await click(rows()[1]);
    await act(() => void rows()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(steps()).toBe(1);
    expect(board.fen).toBe(after);

    await act(() => answer(view('M*e9')));
    await settle();
    expect(rows()).toHaveLength(1);
    expect(document.querySelector('.ligungi-explorer__waiting')).toBeNull();
  });

  it('goes on only with a move the position allows', async () => {
    server.get('/api/explorer', view('M*e9'));
    await openSite('/explorer');
    // A move of the other side, which a list out of step with the board could hold.
    await click(rows()[0]);
    expect(steps()).toBe(0);
    await playOnBoard('M*e1');
    expect(steps()).toBe(1);
    await click(rows()[0]);
    expect(steps()).toBe(2);
  });

  it('says what failed, and asks again', async () => {
    server.get('/api/explorer', failure(503, 'internal'));
    await openSite('/explorer');
    expect(find('.ligungi-load-error').getAttribute('role')).toBe('alert');
    server.get('/api/explorer', view('M*e1'));
    await click(find('.ligungi-load-error button'));
    expect(rows()).toHaveLength(1);
  });
});
