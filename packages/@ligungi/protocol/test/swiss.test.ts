// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { SWISS, nextSwissStart } from '../src/index.ts';

describe('swiss', () => {
  it('starts every Sunday at 18:00 UTC, from the first one', () => {
    const first = Date.UTC(2027, 0, 10, 18);
    expect(SWISS.firstStart).toBe(first);
    expect(new Date(first).getUTCDay()).toBe(0);
    // Before the first Swiss, that one is next.
    expect(nextSwissStart(Date.UTC(2026, 11, 22, 12))).toBe(first);
    expect(nextSwissStart(Date.UTC(2027, 0, 3, 18))).toBe(first);
    expect(nextSwissStart(first - 1)).toBe(first);
    // At the start and after it: the next Sunday.
    expect(nextSwissStart(first)).toBe(Date.UTC(2027, 0, 17, 18));
    expect(nextSwissStart(Date.UTC(2027, 0, 13, 22))).toBe(Date.UTC(2027, 0, 17, 18));
    expect(nextSwissStart(Date.UTC(2027, 0, 17, 17, 59))).toBe(Date.UTC(2027, 0, 17, 18));
    expect(nextSwissStart(Date.UTC(2027, 0, 17, 18))).toBe(Date.UTC(2027, 0, 24, 18));
    // The day after the Saturday Arena.
    expect(nextSwissStart(Date.UTC(2027, 0, 16, 18))).toBe(Date.UTC(2027, 0, 17, 18));
    // Months later, still a Sunday at 18:00 UTC, every week.
    const later = nextSwissStart(Date.UTC(2027, 6, 1));
    expect(new Date(later).getUTCDay()).toBe(0);
    expect(new Date(later).getUTCHours()).toBe(18);
    expect((later - first) % (7 * 86_400_000)).toBe(0);
  });

  it('counts a Swiss as lasting long enough for 4 rounds of 15+10 and the breaks', () => {
    expect(SWISS.lastsMinutes).toBeGreaterThanOrEqual(SWISS.rounds * 80 + (SWISS.rounds - 1) * SWISS.roundBreakMinutes);
  });
});
