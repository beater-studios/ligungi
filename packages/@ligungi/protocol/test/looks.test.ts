// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, defaultEmblem, EMBLEM_PARTS, EMBLEM_SYMBOLS, mayWear, parseEmblem, unlockedBy, UNLOCKS, type EmblemPart } from '../src/index.ts';

const PARTS = Object.keys(EMBLEM_PARTS) as EmblemPart[];
const names = Array.from({ length: 2000 }, (_, i) => `player${i}`);

describe('emblems', () => {
  it('gives each name its own first emblem, always the same, with open parts only', () => {
    expect(defaultEmblem('Gon')).toEqual(defaultEmblem('gon'));
    const emblems = names.map(defaultEmblem);
    for (const emblem of emblems) for (const part of PARTS) expect(unlockedBy(part, emblem[part])).toBeNull();
    // Every open symbol turns up, and names rarely share the whole emblem.
    expect(new Set(emblems.map(({ symbol }) => symbol)).size).toBe(EMBLEM_SYMBOLS.filter((symbol) => unlockedBy('symbol', symbol) === null).length);
    expect(new Set(emblems.map((emblem) => JSON.stringify(emblem))).size).toBeGreaterThan(1000);
  });

  it('refuses unknown or missing parts', () => {
    const emblem = defaultEmblem('gon');
    expect(parseEmblem({ ...emblem, extra: 1 })).toEqual(emblem);
    for (const bad of [null, 'fox', {}, { ...emblem, symbol: 'marshal' }, { ...emblem, color: undefined }, { ...emblem, frame: ['plain'] }])
      expect(parseEmblem(bad)).toBe('invalidEmblem');
  });

  it('opens each part with its achievement, and the gold color only for the latest champion', () => {
    for (const id of ACHIEVEMENTS) {
      for (const part of PARTS) {
        const value = UNLOCKS[id][part];
        if (value === undefined) continue;
        expect(unlockedBy(part, value)).toBe(id);
        expect(mayWear(part, value, new Set(), false)).toBe(false);
        expect(mayWear(part, value, new Set([id]), false)).toBe(value !== 'gold' || part === 'frame');
      }
    }
    expect(mayWear('color', 'gold', new Set(['arenaChampion']), true)).toBe(true);
  });
});
