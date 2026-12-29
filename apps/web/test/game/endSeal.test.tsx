// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Outcome } from '@ligungi/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ONE_COLUMN } from '../../src/core/useMediaQuery.ts';
import { ALICE, gameView } from '../support/fixtures.ts';
import { find, findAll, openSite, resetSite, server, settle } from '../support/site.tsx';

beforeEach(resetSite);
afterEach(() => void vi.unstubAllGlobals());

const ended = (outcome: Outcome | null) => gameView({ id: 'abcd1234', status: outcome ? 'ended' : 'aborted', outcome, canAbort: false });
const open = async (view = gameView({ id: 'abcd1234' })) => {
  server.get('/api/games/:id', () => view);
  await openSite('/abcd1234', { account: ALICE });
};
const seals = () => findAll('.ligungi-end-seal');

describe('the seal of how a game ended', () => {
  it('has the word of each ending, still when the game was over already, and hidden from screen readers', async () => {
    const words: Record<Outcome['reason'], string | null> = {
      mate: '詰み (tsumi)',
      resign: '投了 (tōryō)',
      timeout: '時間切れ (jikangire)',
      repetition: '千日手 (sennichite)',
      agreement: '引き分け (hikiwake)',
      insufficient: '引き分け (hikiwake)',
      capture: null,
      abandon: null,
    };
    for (const [reason, word] of Object.entries(words)) {
      await resetSite();
      const draw = ['repetition', 'agreement', 'insufficient'].includes(reason);
      await open(ended({ winner: draw ? null : 'white', reason } as Outcome));
      expect(find('.ligungi-game-info__status').textContent).toBe(draw ? 'Draw' : 'White wins');
      expect(seals().map((seal) => seal.title)).toEqual(word ? [word] : []);
      expect(seals().every((seal) => seal.getAttribute('aria-hidden') === 'true' && !seal.classList.contains('is-stamped'))).toBe(true);
    }
  });

  it('is stamped when the game ends with the page open', async () => {
    await open();
    expect(document.querySelector('.ligungi-game-info__result')).toBeNull();
    server.push({ t: 'game', game: ended({ winner: 'black', reason: 'resign' }) });
    await settle();
    expect(seals().map((seal) => seal.className)).toEqual(['ligungi-end-seal is-stamped']);
  });

  it('is left out of an aborted game', async () => {
    await open(ended(null));
    expect(find('.ligungi-game-info__status').textContent).toBe('Game aborted');
    expect(seals()).toEqual([]);
  });

  it('comes with the result above the buttons on a phone, where the card is far below', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === ONE_COLUMN, addEventListener: () => {}, removeEventListener: () => {} }));
    await open();
    server.push({ t: 'game', game: ended({ winner: 'white', reason: 'mate' }) });
    await settle();
    expect(findAll('.ligungi-game-info__result')).toHaveLength(1);
    expect(find('.rcontrols .ligungi-game-info__result').textContent).toContain('White wins');
    expect(find('.rcontrols .ligungi-end-seal').classList.contains('is-stamped')).toBe(true);
  });
});
