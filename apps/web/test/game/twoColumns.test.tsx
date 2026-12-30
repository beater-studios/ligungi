// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TWO_COLUMNS, UPRIGHT } from '../../src/core/useMediaQuery.ts';
import { ALICE, gameView } from '../support/fixtures.ts';
import { find, findAll, openSite, resetSite, server } from '../support/site.tsx';

beforeEach(resetSite);
afterEach(() => void vi.unstubAllGlobals());

/** A window that matches one of the layouts' queries, or none (a computer), and can change while the page is open, as when a tablet is turned. */
const stubWindow = (start: string | null) => {
  let layout = start;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return layout !== null && query.includes(layout);
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next: string | null) =>
    act(() => {
      layout = next;
      for (const listener of listeners) listener();
    });
};

const open = async () => {
  server.get('/api/games/:id', gameView({ id: 'abcd1234' }));
  await openSite('/abcd1234', { account: ALICE });
};
const place = () =>
  findAll('.ligungi-game-info__mode').map((mode) => (mode.closest('.round__side') ? 'side' : mode.closest('.ligungi-round-column') ? 'column' : null));

describe('the layouts of a game', () => {
  it("has the card in the players' column on a tablet on its side and in the side panel elsewhere", async () => {
    for (const [layout, expected] of [
      [TWO_COLUMNS, 'column'],
      [UPRIGHT, 'side'],
      [null, 'side'],
    ] as const) {
      await resetSite();
      stubWindow(layout);
      await open();
      expect(place()).toEqual([expected]);
    }
  });

  it('puts the tips beside the card on a tablet held upright', async () => {
    const turn = stubWindow(UPRIGHT);
    await open();
    expect(find('.ligungi-round-actions').querySelector('.rcontrols')).not.toBeNull();
    expect(find('.ligungi-beginner').closest('.ligungi-round-actions')).not.toBeNull();
    await turn(TWO_COLUMNS);
    expect(find('.ligungi-beginner').closest('.ligungi-round-actions')).toBeNull();
  });

  it('keeps the hands where the board draws them when the tablet is turned', async () => {
    const turn = stubWindow(null);
    await open();
    const hand = find('.pocket-bottom');
    const pieces = hand.querySelectorAll('.gg-hand-piece').length;
    expect(pieces).toBeGreaterThan(0);
    for (const layout of [TWO_COLUMNS, UPRIGHT, null]) {
      await turn(layout);
      expect(find('.pocket-bottom')).toBe(hand);
      expect(hand.querySelectorAll('.gg-hand-piece')).toHaveLength(pieces);
    }
  });
});
