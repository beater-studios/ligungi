// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { CLOCK_ROTATION_START, HOLIDAYS, TOURNAMENT_CLOCKS, nextArenaStart, nextSwissStart, tournamentClock } from '../src/index.ts';

const { fast, slow } = TOURNAMENT_CLOCKS;
/** A weekend day at 18:00 UTC, when both tournaments start. */
const at = (month: number, day: number, year = 2027) => Date.UTC(year, month, day, 18);

describe('weekend clocks', () => {
  it('are 10+5 and 15+10', () => {
    expect(fast).toEqual({ initial: 600, increment: 5 });
    expect(slow).toEqual({ initial: 900, increment: 10 });
  });

  it('keep every Arena at 10+5 before the first weekend of the rotation, the holiday Arenas included', () => {
    expect(CLOCK_ROTATION_START).toBe(Date.UTC(2027, 0, 9));
    for (const day of [5, 12, 19, 26]) expect(tournamentClock('arena', at(11, day, 2026))).toEqual(fast);
    expect(tournamentClock('arena', HOLIDAYS.christmasArena + 18 * 3_600_000)).toEqual(fast);
    expect(tournamentClock('arena', HOLIDAYS.newYearArena + 18 * 3_600_000)).toEqual(fast);
    expect(tournamentClock('arena', at(0, 2))).toEqual(fast);
    expect(tournamentClock('arena', CLOCK_ROTATION_START - 1)).toEqual(fast);
  });

  it('give the Arena 10+5 and the Swiss 15+10 on the first weekend, then the other way round', () => {
    // Week 1: 9 and 10 January 2027.
    expect(tournamentClock('arena', at(0, 9))).toEqual(fast);
    expect(tournamentClock('swiss', at(0, 10))).toEqual(slow);
    // Week 2: 16 and 17 January.
    expect(tournamentClock('arena', at(0, 16))).toEqual(slow);
    expect(tournamentClock('swiss', at(0, 17))).toEqual(fast);
    // Week 3: back to the first.
    expect(tournamentClock('arena', at(0, 23))).toEqual(fast);
    expect(tournamentClock('swiss', at(0, 24))).toEqual(slow);
  });

  it('never give both tournaments of a weekend the same clock, however far ahead', () => {
    let arena = nextArenaStart(CLOCK_ROTATION_START);
    for (let week = 0; week < 160; week++) {
      const swiss = nextSwissStart(arena);
      expect(swiss - arena).toBe(86_400_000);
      expect(tournamentClock('arena', arena)).toEqual(week % 2 === 0 ? fast : slow);
      expect(tournamentClock('swiss', swiss)).not.toEqual(tournamentClock('arena', arena));
      arena = nextArenaStart(arena);
    }
    // Far weeks: 52 weeks later (January 2028) and 157 weeks later (January 2030).
    expect(tournamentClock('arena', at(0, 8, 2028))).toEqual(fast);
    expect(tournamentClock('swiss', at(0, 9, 2028))).toEqual(slow);
    expect(tournamentClock('arena', at(0, 12, 2030))).toEqual(slow);
    expect(tournamentClock('swiss', at(0, 13, 2030))).toEqual(fast);
  });

  it('go by the weekend, whatever the time of day', () => {
    expect(tournamentClock('arena', Date.UTC(2027, 0, 16, 0, 0))).toEqual(slow);
    expect(tournamentClock('swiss', Date.UTC(2027, 0, 17, 23, 59))).toEqual(fast);
    expect(tournamentClock('swiss', Date.UTC(2027, 0, 15, 23, 59))).toEqual(slow);
  });
});
