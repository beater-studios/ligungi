// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { LESSON_EXERCISES, LESSON_STARS_MAX, PRACTICE_POSITIONS, stormBonus } from '@ligungi/content';
import {
  LESSON_PROGRESS_BATCH,
  PUZZLE_RUN_BATCH,
  dailyLevelDays,
  dailyStreak,
  dailyWeek,
  discordTier,
  nextDailyLevel,
  parseGameSearch,
  parseLessonProgress,
  parsePracticeProgress,
  parsePuzzleRuns,
  racerBonus,
} from '../src/index.ts';

describe('training progress sent by the player', () => {
  const lesson = LESSON_EXERCISES[0]!.id;
  const practice = PRACTICE_POSITIONS[0]!.id;

  it('accepts lesson stars of known exercises only', () => {
    expect(parseLessonProgress({ [lesson]: LESSON_STARS_MAX })).toEqual({ [lesson]: LESSON_STARS_MAX });
    expect(parseLessonProgress({})).toEqual({});
    for (const bad of [{ [lesson]: 0 }, { [lesson]: LESSON_STARS_MAX + 1 }, { [lesson]: 1.5 }, { [lesson]: '2' }, { nope: 1 }, [], null, 'x']) {
      expect(parseLessonProgress(bad)).toBe('invalidLessonProgress');
    }
    // Every exercise at once fits in one request, as a guest's whole progress does when signing in.
    expect(LESSON_EXERCISES.length).toBeLessThanOrEqual(LESSON_PROGRESS_BATCH);
    const all = Object.fromEntries(LESSON_EXERCISES.map((exercise) => [exercise.id, 1]));
    expect(parseLessonProgress(all)).toEqual(all);
  });

  it('accepts practice moves of known positions only', () => {
    expect(parsePracticeProgress({ [practice]: 12 })).toEqual({ [practice]: 12 });
    for (const bad of [{ [practice]: 0 }, { [practice]: 1001 }, { [practice]: 2.5 }, { nope: 3 }, [], null]) {
      expect(parsePracticeProgress(bad)).toBe('invalidPracticeProgress');
    }
  });

  it('accepts runs with a known kind and a score within the puzzles, a time in the future counting as now', () => {
    const now = 1_000_000;
    expect(parsePuzzleRuns([{ kind: 'storm', score: 20, at: now, extra: true }], 100, now)).toEqual([{ kind: 'storm', score: 20, at: now }]);
    expect(parsePuzzleRuns([], 100, now)).toEqual([]);
    const ahead = [now + 60_000, now + 60_001, now + 86_400_000].map((at) => ({ kind: 'streak', score: 1, at }));
    expect(parsePuzzleRuns(ahead, 100, now)).toEqual([now + 60_000, now, now].map((at) => ({ kind: 'streak', score: 1, at })));
    for (const bad of [
      [{ kind: 'race', score: 1, at: now }],
      [{ kind: 'streak', score: 101, at: now }],
      [{ kind: 'streak', score: -1, at: now }],
      [{ kind: 'streak', score: 1 }],
      [null],
      { kind: 'streak', score: 1, at: now },
    ]) {
      expect(parsePuzzleRuns(bad, 100, now)).toBe('invalidPuzzleRun');
    }
    expect(
      parsePuzzleRuns(
        Array.from({ length: PUZZLE_RUN_BATCH + 1 }, () => ({ kind: 'streak', score: 1, at: now })),
        100,
        now,
      ),
    ).toBe('invalidPuzzleRun');
  });
});

describe('scores and ranks', () => {
  it('gives Storm time back at its combo marks and Racer a point at the same ones', () => {
    expect([5, 12, 20, 30, 40, 50].map(stormBonus)).toEqual([3, 5, 7, 10, 10, 10]);
    expect([1, 4, 6, 31, 45].map(stormBonus)).toEqual([0, 0, 0, 0, 0]);
    expect([5, 12, 40, 6].map(racerBonus)).toEqual([1, 1, 1, 0]);
  });

  it('gives the Discord rank of the best established rating', () => {
    expect(discordTier(null)).toBeNull();
    expect(discordTier(1199)).toBe('soldier');
    expect(discordTier(1199.6)).toBe('samurai');
    expect(discordTier(1650)).toBe('majorGeneral');
    expect(discordTier(1800)).toBe('lieutenantGeneral');
    expect(discordTier(2400)).toBe('general');
  });
});

describe('puzzle of the day', () => {
  it('counts the days in a row up to today, or to yesterday while today waits, and the longest run', () => {
    const days = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-30', '2026-12-31', '2027-01-01'];
    expect(dailyStreak(days, '2027-01-01')).toEqual({ streak: 3, best: 3 });
    expect(dailyStreak(days, '2027-01-02')).toEqual({ streak: 3, best: 3 });
    expect(dailyStreak(days, '2027-01-03')).toEqual({ streak: 0, best: 3 });
    expect(dailyStreak(['2026-12-30'], '2026-12-31')).toEqual({ streak: 1, best: 1 });
    expect(dailyStreak([], '2026-12-31')).toEqual({ streak: 0, best: 0 });
  });

  it('dates each level by the day that first completed it, whatever came after', () => {
    const run = (from: string, length: number) =>
      Array.from({ length }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
    expect(dailyLevelDays([])).toEqual([]);
    expect(dailyLevelDays(run('2026-12-28', 6))).toEqual([]);
    // Two weeks apart do not add up, and a second week gives nothing more.
    expect(dailyLevelDays([...run('2027-02-01', 7), ...run('2026-12-28', 7)])).toEqual(['2027-01-03']);
    expect(dailyLevelDays([...run('2027-01-01', 8), ...run('2027-02-01', 100)])).toEqual(['2027-01-07', '2027-03-02', '2027-05-11']);
  });

  it('counts the days left for the next level from the current streak, past the ones already reached', () => {
    expect(nextDailyLevel({ streak: 0, best: 0 })).toEqual({ level: 1, left: 7 });
    expect(nextDailyLevel({ streak: 5, best: 6 })).toEqual({ level: 1, left: 2 });
    expect(nextDailyLevel({ streak: 3, best: 7 })).toEqual({ level: 2, left: 27 });
    expect(nextDailyLevel({ streak: 99, best: 99 })).toEqual({ level: 3, left: 1 });
    expect(nextDailyLevel({ streak: 0, best: 100 })).toBeNull();
  });

  it('lists the last seven days up to today, across months and years', () => {
    expect(dailyWeek('2027-01-02')).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('game search', () => {
  it('reads the fields it knows and refuses names that cannot exist', () => {
    expect(parseGameSearch(new URLSearchParams('player=ana_test&vs=bob'))).toMatchObject({ player: 'ana_test', vs: 'bob' });
    expect(parseGameSearch(new URLSearchParams(''))).toEqual({});
    expect(parseGameSearch(new URLSearchParams('player=a b'))).toBe('invalidSearch');
    // An opponent needs a player.
    expect(parseGameSearch(new URLSearchParams('vs=bob'))).toBe('invalidSearch');
  });
});
