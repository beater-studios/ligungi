// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isMarshalAttacked, applyMove, legalMoves, moveToString, opposite, parseFen } from '@ligungi/engine';
import type { Puzzle } from '@ligungi/content';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

/** The collection comes in a file of its own, which may not load. */
const file = vi.hoisted(() => ({ missing: true }));
vi.mock('@ligungi/content/puzzles', async (importOriginal) => {
  const { PUZZLES } = await importOriginal<{ PUZZLES: readonly Puzzle[] }>();
  return {
    get PUZZLES() {
      if (file.missing) throw new Error('Failed to fetch dynamically imported module');
      return PUZZLES;
    },
  };
});

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE } = await import('../support/fixtures.ts');
const { ENGLISH } = await import('../../src/i18n/messages.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);

const mateIn1 = async (): Promise<Puzzle> => {
  file.missing = false;
  const { PUZZLES } = await import('@ligungi/content/puzzles');
  return PUZZLES.find((puzzle) => (puzzle.kind ?? 'mate') === 'mate' && puzzle.line.length === 1)!;
};

describe('the collection of puzzles', () => {
  it('is asked for again when it did not load, on every page that uses it', async () => {
    for (const path of ['/puzzles', '/storm', '/streak']) {
      file.missing = true;
      await openSite(path);
      expect(pageText(), path).toContain('ligungi could not be reached.');
      expect(find('.ligungi-load-error button').textContent, path).toBe(ENGLISH.connection.retry);
    }
    const { id } = await mateIn1();
    server.get('/api/puzzles/sequence', { ids: [id] });
    await click(find('.ligungi-load-error button'));
    await settle(10);
    expect(document.querySelector('.ligungi-load-error')).toBeNull();
    expect(board.movable).not.toBeNull();
  });

  it('starts no run without puzzles, and asks for them again', async () => {
    const { id } = await mateIn1();
    server.get('/api/puzzles/sequence', { ids: ['unknown0'] });
    await openSite('/storm');
    await settle(10);
    expect(document.querySelector('.ligungi-load-error')).not.toBeNull();
    server.get('/api/puzzles/sequence', { ids: [id] });
    await click(find('.ligungi-load-error button'));
    await settle(10);
    expect(board.movable).not.toBeNull();
  });

  it('reads to a screen reader each wrong move, though the words are the same', async () => {
    const puzzle = await mateIn1();
    updatePrefs({ screenReader: true });
    server.get('/api/puzzles/:id', { id: puzzle.id, rating: 1500, plays: 1, attempt: null, vote: null, daily: null });
    await openSite(`/puzzles/${puzzle.id}`, { account: ALICE });
    await settle(10);
    const start = parseFen(puzzle.fen);
    const quiet = legalMoves(start).find((move) => move.kind !== 'done' && !isMarshalAttacked(applyMove(start, move), opposite(start.turn)))!;
    const said = () => findAll('.ligungi-blind__log p').filter((line) => line.textContent === find('.ligungi-drill__feedback').textContent).length;
    for (const times of [1, 2]) {
      await vi.waitFor(async () => {
        await settle(1);
        expect(board.movable).not.toBeNull();
      });
      await playOnBoard(moveToString(quiet));
      await vi.waitFor(async () => {
        await settle(1);
        expect(find('.ligungi-drill__feedback').className).toContain('error');
        expect(said()).toBe(times);
      });
      await act(() => new Promise((resolve) => setTimeout(resolve, 1000)));
    }
  });
});
