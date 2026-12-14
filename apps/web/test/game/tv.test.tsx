// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, legalMoves, moveToString, parseFen, toFen } from '@ligungi/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, pageText, resetSite, server } from '../support/site.tsx';
import { tvGame } from '../support/fixtures.ts';

beforeEach(resetSite);

/** Two moves played from the fixture's position: the game's position after them and its `recent`. */
const twoMoves = () => {
  const start = parseFen(tvGame().fen);
  const first = legalMoves(start)[0]!;
  const middle = applyMove(start, first);
  const second = legalMoves(middle)[0]!;
  return { fen: toFen(applyMove(middle, second)), recent: { fen: toFen(start), moves: [moveToString(first), moveToString(second)] } };
};

describe('the TV', () => {
  it('shows the strongest game large, with who watches and its last moves, and the others below', async () => {
    const featured = tvGame({ id: 'best0001', plies: 42, spectators: 3, ...twoMoves() });
    server.get('/api/tv', [featured, tvGame({ id: 'next0001', spectators: 1 }), tvGame({ id: 'next0002', mode: 'beginner' })]);
    await openSite('/tv');

    const card = find('.ligungi-tv-featured');
    expect(card.querySelector('h2')!.textContent).toBe('Featured · highest rating');
    expect(card.querySelector('.ligungi-tv-featured__spectators')!.textContent).toBe('3 spectators');
    // Numbered by ply: the 41st and 42nd moves of the game.
    expect([...card.querySelectorAll('.ligungi-tv-featured__moves li')].map((li) => li.textContent!.split(' ')[0])).toEqual(['41.', '42.']);
    expect(card.querySelector<HTMLAnchorElement>('a.ligungi-tv-featured__watch')!.getAttribute('href')).toBe('/best0001');

    expect(find('#tv-others').textContent).toBe('Other games');
    expect(findAll('.ligungi-tv__grid .ligungi-tv-game').map((a) => a.getAttribute('href'))).toEqual(['/next0001', '/next0002']);
    // A small card says who watches with the number, and in words for screen readers; nobody, nothing.
    expect(findAll('.ligungi-tv-game__spectators').map((s) => s.textContent)).toEqual(['11 spectator']);
  });

  it('counts the games of each mode in the filter, and shows only the chosen mode', async () => {
    server.get('/api/tv', [tvGame({ id: 'adv00001' }), tvGame({ id: 'adv00002' }), tvGame({ id: 'beg00001', mode: 'beginner' })]);
    await openSite('/tv');
    const buttons = findAll('.ligungi-tv__modes button');
    expect(buttons.map((b) => b.textContent)).toEqual(['All 3', 'Introductory 0', 'Beginner 1', 'Intermediate 0', 'Advanced 2']);
    expect(buttons.filter((b) => b.classList.contains('is-empty')).map((b) => b.textContent)).toEqual(['Introductory 0', 'Intermediate 0']);

    await click(buttons.find((b) => b.textContent === 'Beginner 1'));
    expect(find('.ligungi-tv-featured a.ligungi-tv-featured__watch').getAttribute('href')).toBe('/beg00001');
    expect(findAll('.ligungi-tv-game')).toHaveLength(0);

    await click(buttons.find((b) => b.textContent === 'Introductory 0'));
    expect(pageText()).toContain('No games in progress in this mode right now.');
  });

  it('lists the correspondence games apart, below the live ones, with a link to their channel', async () => {
    server
      .get('/api/tv', [tvGame({ id: 'live0001' })])
      .get('/api/tv/correspondence', [tvGame({ id: 'corr0001', clock: null, timeControl: null, daysPerMove: 3 })]);
    await openSite('/tv');
    const section = find('section[aria-labelledby="tv-correspondence"]');
    expect(section.querySelector('h2')!.textContent).toContain('Correspondence games');
    expect([...section.querySelectorAll('.ligungi-tv-game')].map((card) => card.getAttribute('href'))).toEqual(['/corr0001']);
    expect(section.querySelector('a[href="/tv/correspondence"]')!.textContent).toBe('Correspondence channel');
    // The live list and its count leave it out.
    expect(find('.ligungi-tv-featured__watch').getAttribute('href')).toBe('/live0001');
  });

  it('leaves the correspondence section out while there are none', async () => {
    server.get('/api/tv', [tvGame({ id: 'live0001' })]).get('/api/tv/correspondence', []);
    await openSite('/tv');
    expect(document.querySelector('section[aria-labelledby="tv-correspondence"]')).toBeNull();
  });

  it('offers a game and the recent ones when nothing is being played', async () => {
    server.get('/api/tv', []);
    await openSite('/tv');
    expect(find('.ligungi-tv__empty p').textContent).toBe('No games in progress right now.');
    expect(findAll('.ligungi-tv__empty-links a').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Play a game', '/'],
      ['Recent games', '/players'],
    ]);
  });
});
