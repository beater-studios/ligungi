// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { queryOf } from '../../src/pages/GameSearchPage.tsx';

const EMPTY = Object.fromEntries(
  ['player', 'color', 'vs', 'mode', 'rated', 'result', 'reason', 'ratingMin', 'ratingMax', 'movesMin', 'movesMax', 'from', 'to'].map((field) => [field, '']),
) as Parameters<typeof queryOf>[0];
const ratingMin = (value: string) => new URLSearchParams(queryOf({ ...EMPTY, ratingMin: value })).get('ratingMin');

describe('the address of a game search', () => {
  it('writes a number as the server reads it, however it was typed, and leaves out what is none', () => {
    expect(['1500', '1500.0', '1e3', ' 1500 '].map(ratingMin)).toEqual(['1500', '1500', '1000', '1500']);
    expect(['-5', 'abc', ''].map(ratingMin)).toEqual([null, null, null]);
  });
});
