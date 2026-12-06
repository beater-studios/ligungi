// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, openSite, resetSite, server } = await import('../support/site.tsx');
const { settle } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);

const correspondence = (overrides: Partial<GameView> = {}) =>
  gameView({ mode: 'beginner', rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 2 * 86_400_000, canAbort: false, ...overrides });

describe('confirming a move made on the board', () => {
  it('waits for Confirm in a correspondence game, and Cancel sends nothing', async () => {
    server.get('/api/games/:id', correspondence());
    await openSite('/abcd1234', { account: ALICE });

    await playOnBoard('d1d2');
    expect(find('.ligungi-confirm-move').textContent).toContain('Confirm the move?');
    expect(board.movable).toBeNull();
    expect(server.sent('move')).toEqual([]);
    await click(find('.ligungi-confirm-move button.no'));
    expect(document.querySelector('.ligungi-confirm-move')).toBeNull();
    expect(server.sent('move')).toEqual([]);

    await playOnBoard('d1d2');
    await click(find('.ligungi-confirm-move button.yes'));
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('takes Enter to confirm and Escape to cancel', async () => {
    server.get('/api/games/:id', correspondence());
    await openSite('/abcd1234', { account: ALICE });
    await playOnBoard('d1d2');
    await act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle();
    expect(document.querySelector('.ligungi-confirm-move')).toBeNull();
    await playOnBoard('d1d2');
    await act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('sends at once in a live game, unless the player asks to confirm every move', async () => {
    server.get('/api/games/:id', gameView({ mode: 'beginner', canAbort: false }));
    await openSite('/abcd1234', { account: ALICE });
    await playOnBoard('d1d2');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);

    updatePrefs({ confirmMove: 'always' });
    await settle();
    await playOnBoard('d1d2');
    expect(find('.ligungi-confirm-move')).toBeTruthy();
    expect(server.sent('move')).toHaveLength(1);
  });
});
