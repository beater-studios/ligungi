// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ROLES } from '@ligungi/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite } from '../support/site.tsx';

beforeEach(resetSite);
afterEach(() => vi.restoreAllMocks());

describe('the quick reference sheet', () => {
  it('is reached from the rules page', async () => {
    await openSite('/learn');
    await click(findAll<HTMLAnchorElement>('.ligungi-learn__links a').find((link) => link.getAttribute('href') === '/learn/sheet'));
    expect(window.location.pathname).toBe('/learn/sheet');
    expect(find('h1').textContent).toBe('Gungi quick reference');
    expect(document.title).toBe('Gungi quick reference to print (official rules) · ligungi');
  });

  it('shows every piece at its three tiers, each diagram described in words, and the rules of a turn, towers and the end', async () => {
    await openSite('/learn/sheet');
    expect(document.body.classList.contains('ligungi-sheet-page')).toBe(true);
    const rows = findAll('.ligungi-sheet__pieces tbody tr');
    expect(rows).toHaveLength(ROLES.length);
    expect(findAll('.ligungi-sheet__diagram')).toHaveLength(ROLES.length * 3);
    // The Soldier: one square forward or back at tier 1, up to three at tier 3, each tier keeping the squares below.
    const soldier = rows[ROLES.indexOf('soldier')]!;
    expect(soldier.querySelector('th')?.textContent).toContain('Soldier');
    expect(soldier.querySelector('th')?.textContent).toContain('×4');
    const reached = [...soldier.querySelectorAll('.ligungi-sheet__diagram')].map((svg) => svg.querySelectorAll('.ligungi-sheet__reach').length);
    expect(reached).toEqual([2, 4, 6]);
    expect(soldier.querySelectorAll('.ligungi-sheet__diagram')[1]!.getAttribute('aria-label')).toMatch(
      /^Diagram: Soldier on .+ On tier 1, it reaches .+ On tier 2, it also reaches .+$/,
    );
    expect(findAll('.ligungi-sheet__rules h2').map((h) => h.textContent)).toEqual(['A turn: one action', 'Towers', 'End of the game']);
    expect(findAll('.ligungi-sheet__rules li').length).toBeGreaterThan(10);
  });

  it('prints from its button', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await openSite('/learn/sheet');
    await click(findAll('button').find((button) => button.textContent === 'Print'));
    expect(print).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
