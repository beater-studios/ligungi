// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { SWISS, nextSwissStart } from '../src/index.ts';

describe('swiss', () => {
  it('starts every other Wednesday at 22:00 UTC, from the first one', () => {
    const first = Date.UTC(2027, 0, 6, 22);
    expect(SWISS.firstStart).toBe(first);
    expect(new Date(first).getUTCDay()).toBe(3);
    // Before the first Swiss, that one is next.
    expect(nextSwissStart(Date.UTC(2026, 11, 22, 12))).toBe(first);
    expect(nextSwissStart(first - 1)).toBe(first);
    // At the start and after it: two weeks later, never the Wednesday in between.
    expect(nextSwissStart(first)).toBe(Date.UTC(2027, 0, 20, 22));
    expect(nextSwissStart(Date.UTC(2027, 0, 13, 22))).toBe(Date.UTC(2027, 0, 20, 22));
    expect(nextSwissStart(Date.UTC(2027, 0, 20, 21, 59))).toBe(Date.UTC(2027, 0, 20, 22));
    expect(nextSwissStart(Date.UTC(2027, 0, 20, 22))).toBe(Date.UTC(2027, 1, 3, 22));
    // Months later, still a Wednesday at 22:00 UTC, on the same two-week rhythm.
    const later = nextSwissStart(Date.UTC(2027, 6, 1));
    expect(new Date(later).getUTCDay()).toBe(3);
    expect(new Date(later).getUTCHours()).toBe(22);
    expect((later - first) % (14 * 86_400_000)).toBe(0);
  });
});
