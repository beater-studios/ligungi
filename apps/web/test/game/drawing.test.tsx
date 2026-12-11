// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { initialPosition, legalMoves, moveToString } from '@ligungi/engine';
import type { GameView } from '@ligungi/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, drawOnBoard, playOnBoard, pressBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, resetSite, server } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { toggleShape } = await import('../../src/game/drawing.ts');

beforeEach(resetSite);
afterEach(() => vi.unstubAllGlobals());

const openGame = async (view: GameView) => {
  server.get('/api/games/:id', view);
  await openSite(`/${view.id}`, { account: ALICE });
};

/** A Beginner game (no draft) with two moves played, Alice (White) to move. */
const game = () => gameView({ mode: 'beginner', canAbort: false, moves: ['d1d2', 'f9f8'] });

/** A screen whose main pointer is a finger, which has no right button to draw with. */
const touchScreen = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

const RED_ARROW = { kind: 'arrow', from: 10, to: 19, color: 'red' } as const;
const GREEN_SQUARE = { kind: 'square', square: 40, color: 'green' } as const;

describe('drawing a shape again', () => {
  it('erases it in the same color and recolors it in another', () => {
    expect(toggleShape([], RED_ARROW)).toEqual([RED_ARROW]);
    expect(toggleShape([RED_ARROW], RED_ARROW)).toEqual([]);
    expect(toggleShape([RED_ARROW, GREEN_SQUARE], { ...GREEN_SQUARE, color: 'blue' })).toEqual([RED_ARROW, { ...GREEN_SQUARE, color: 'blue' }]);
    // The reverse arrow is another arrow.
    expect(toggleShape([RED_ARROW], { ...RED_ARROW, from: 19, to: 10 })).toHaveLength(2);
  });
});

describe('the drawings on a game board', () => {
  it('show what the player draws, and go away with a press to play or when another move is shown', async () => {
    await openGame(game());
    await drawOnBoard(RED_ARROW);
    await drawOnBoard(GREEN_SQUARE);
    expect(board.shapes).toEqual([RED_ARROW, GREEN_SQUARE]);
    await drawOnBoard(RED_ARROW);
    expect(board.shapes).toEqual([GREEN_SQUARE]);

    await pressBoard();
    expect(board.shapes).toEqual([]);

    await drawOnBoard(RED_ARROW);
    await click(find('.rbuttons button[title="Previous"]'));
    expect(board.shapes).toEqual([]);
    // Drawings stay on this screen: nothing goes to the server.
    expect(server.sent('move')).toEqual([]);
  });

  it('offer drawing with taps on a touch screen only', async () => {
    await openGame(game());
    expect(findAll('.rbuttons button[title="Draw with taps"]')).toHaveLength(0);
    expect(board.drawMode).toBe(false);
  });

  it('turn taps into drawing with the pencil, on a touch screen', async () => {
    touchScreen();
    await openGame(game());
    const pencil = find<HTMLButtonElement>('.rbuttons button[title="Draw with taps"]');
    expect(pencil.getAttribute('aria-pressed')).toBe('false');
    await click(pencil);
    expect(pencil.getAttribute('aria-pressed')).toBe('true');
    expect(board.drawMode).toBe(true);
    // While taps draw, a tap does not erase.
    await drawOnBoard(GREEN_SQUARE);
    await pressBoard();
    expect(board.shapes).toEqual([GREEN_SQUARE]);
    await click(pencil);
    expect(board.drawMode).toBe(false);
  });
});

describe('the drawings on the analysis board', () => {
  it('go away when a move is played', async () => {
    await openSite('/analysis');
    await drawOnBoard(RED_ARROW);
    expect(board.shapes).toEqual([RED_ARROW]);
    await playOnBoard(moveToString(legalMoves(initialPosition('advanced')).find((move) => move.kind === 'drop')!));
    expect(board.shapes).toEqual([]);
  });

  it('turn taps into drawing with the pencil, on a touch screen', async () => {
    touchScreen();
    await openSite('/analysis');
    await click(find('.analyse-controls button[title="Draw with taps"]'));
    expect(board.drawMode).toBe(true);
  });
});
