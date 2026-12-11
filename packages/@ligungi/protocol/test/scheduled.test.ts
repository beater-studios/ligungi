// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { DAY_MS, SCHEDULE, parseSchedule, scheduleBlockMs } from '../src/index.ts';

const now = Date.UTC(2026, 11, 8, 12);
const live = { mode: 'advanced', rated: false, timeControl: { initial: 600, increment: 5 }, color: 'random' };

describe('a new scheduled game', () => {
  it('takes the settings of a live game and a time from 15 minutes to 7 days ahead', () => {
    const startsAt = now + SCHEDULE.minAheadMs;
    expect(parseSchedule({ ...live, startsAt }, now)).toEqual({
      settings: {
        mode: 'advanced',
        rated: false,
        timeControl: { initial: 600, increment: 5 },
        daysPerMove: null,
        color: 'random',
        freeDraft: false,
        doneWithLast: false,
        fullDraft: false,
        afterDraft: 'first',
        blindDraft: false,
        partialBetrayal: false,
        randomFirst: false,
      },
      startsAt,
    });
    expect(parseSchedule({ ...live, startsAt: now + SCHEDULE.maxAheadMs }, now)).not.toBeTypeOf('string');
  });

  it('refuses a game without a live clock, a time out of range and settings that are wrong anyway', () => {
    const startsAt = now + 60 * 60_000;
    expect(parseSchedule({ ...live, timeControl: null, startsAt }, now)).toBe('scheduleNeedsClock');
    expect(parseSchedule({ ...live, timeControl: null, daysPerMove: 3, startsAt }, now)).toBe('scheduleNeedsClock');
    expect(parseSchedule({ ...live, startsAt: now + SCHEDULE.minAheadMs - 1 }, now)).toBe('invalidScheduleTime');
    expect(parseSchedule({ ...live, startsAt: now + SCHEDULE.maxAheadMs + 1 }, now)).toBe('invalidScheduleTime');
    expect(parseSchedule({ ...live, startsAt: startsAt + 0.5 }, now)).toBe('invalidScheduleTime');
    expect(parseSchedule({ ...live, startsAt: String(startsAt) }, now)).toBe('invalidScheduleTime');
    expect(parseSchedule({ ...live, mode: 'nope', startsAt }, now)).toBeTypeOf('string');
  });
});

describe('the block after no-shows', () => {
  it('warns first, then keeps the player out for a day, then for a week', () => {
    expect(scheduleBlockMs(0)).toBe(0);
    expect(scheduleBlockMs(1)).toBe(0);
    expect(scheduleBlockMs(2)).toBe(DAY_MS);
    expect(scheduleBlockMs(3)).toBe(7 * DAY_MS);
    expect(scheduleBlockMs(6)).toBe(7 * DAY_MS);
  });
});
