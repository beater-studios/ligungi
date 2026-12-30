// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { MODES } from '@ligungi/engine';
import {
  MIN_ACCOUNT_AGE,
  SUGGESTED_TIME,
  TIME_PRESETS,
  ageAnywhere,
  ageOn,
  sameTimeControl,
  byoyomiState,
  formatTimeControl,
  queueLeft,
  speedOf,
  gameFiltersQuery,
  parseClientMessage,
  parseGameFilters,
  parseSettings,
  type GameFilters,
} from '../src/index.ts';

describe('protocol', () => {
  it('takes what was already played off a draft queue', () => {
    expect(queueLeft(['P*e2', 'P*d2'], [])).toEqual(['P*e2', 'P*d2']);
    expect(queueLeft(['P*e2', 'P*d2'], ['P*e2'])).toEqual(['P*d2']);
    // The first placement had been replaced before the page saw it played.
    expect(queueLeft(['P*f2'], ['P*e2'])).toEqual(['P*f2']);
    expect(queueLeft([], ['P*e2'])).toEqual([]);
  });

  it('names the speed of a game as lichess does, from its estimated length', () => {
    expect(TIME_PRESETS.map((tc) => speedOf(tc))).toEqual(['blitz', 'rapid', 'rapid', 'classical', 'classical', 'classical']);
    expect(speedOf({ initial: 60, increment: 1 })).toBe('bullet');
    expect(speedOf({ initial: 0, increment: 0, byoyomi: 10, periods: 1 })).toBe('blitz');
    expect(speedOf(null, 3)).toBe('correspondence');
    expect(speedOf(null)).toBeNull();
  });

  it('suggests for every mode one of the quick pairing presets', () => {
    for (const mode of MODES) expect(TIME_PRESETS.some((tc) => sameTimeControl(tc, SUGGESTED_TIME[mode]))).toBe(true);
  });

  it('validates game settings', () => {
    const valid = {
      mode: 'advanced',
      rated: true,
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
    };
    expect(parseSettings(valid)).toEqual(valid);
    // Older pages still send who moves first; White always does now, so the field is dropped.
    expect(parseSettings({ ...valid, firstPlayer: 'black' })).toEqual(valid);
    expect(parseSettings({ ...valid, freeDraft: undefined })).toEqual(valid);
    expect(parseSettings({ ...valid, freeDraft: true })).toBe('ratedNeedsOfficialDraft');
    expect(parseSettings({ ...valid, doneWithLast: true })).toBe('ratedNeedsOfficialDraft');
    expect(parseSettings({ ...valid, rated: false, doneWithLast: true })).toMatchObject({ doneWithLast: true });
    // Only the draft modes have a done to declare.
    expect(parseSettings({ ...valid, rated: false, mode: 'beginner', doneWithLast: true })).toMatchObject({ doneWithLast: false });
    expect(parseSettings({ ...valid, fullDraft: true })).toBe('ratedNeedsOfficialDraft');
    expect(parseSettings({ ...valid, afterDraft: 'second' })).toBe('ratedNeedsOfficialDraft');
    expect(parseSettings({ ...valid, rated: false, afterDraft: 'sometimes' })).toBe('invalidDraftOption');
    // A full draft has no done to declare, so the free draft and done with the last placement are dropped.
    expect(parseSettings({ ...valid, rated: false, fullDraft: true, freeDraft: true, doneWithLast: true, afterDraft: 'finishedLast' })).toMatchObject({
      fullDraft: true,
      freeDraft: false,
      doneWithLast: false,
      afterDraft: 'finishedLast',
    });
    expect(parseSettings({ ...valid, rated: false, mode: 'beginner', fullDraft: true, afterDraft: 'second' })).toMatchObject({
      fullDraft: false,
      afterDraft: 'first',
    });
    // The blind draft: casual, without a live clock, a free draft once revealed, started by the first or second player.
    const untimed = { ...valid, rated: false, timeControl: null };
    expect(parseSettings({ ...valid, blindDraft: true })).toBe('ratedNeedsOfficialDraft');
    expect(parseSettings({ ...valid, rated: false, blindDraft: true })).toBe('blindDraftNeedsNoClock');
    expect(parseSettings({ ...untimed, blindDraft: true, afterDraft: 'finishedFirst' })).toBe('invalidDraftOption');
    expect(parseSettings({ ...untimed, blindDraft: true, freeDraft: true, doneWithLast: true, afterDraft: 'second' })).toMatchObject({
      blindDraft: true,
      freeDraft: false,
      doneWithLast: false,
      afterDraft: 'second',
    });
    expect(parseSettings({ ...untimed, blindDraft: true, fullDraft: true })).toMatchObject({ blindDraft: false, fullDraft: true });
    expect(parseSettings({ ...valid, partialBetrayal: true })).toBe('ratedNeedsOfficialDraft');
    expect(parseSettings({ ...valid, rated: false, partialBetrayal: 1 })).toBe('invalidSettings');
    expect(parseSettings({ ...valid, rated: false, partialBetrayal: true })).toMatchObject({ partialBetrayal: true });
    expect(parseSettings({ ...valid, rated: false, mode: 'intermediate', partialBetrayal: true })).toMatchObject({ partialBetrayal: false });
    expect(parseSettings({ ...valid, partialBetrayal: undefined })).toEqual(valid);
    expect(parseSettings({ ...valid, randomFirst: true })).toBe('ratedNeedsWhiteFirst');
    expect(parseSettings({ ...valid, randomFirst: 'yes' })).toBe('invalidSettings');
    expect(parseSettings({ ...valid, rated: false, randomFirst: true })).toMatchObject({ randomFirst: true });
    // Settings saved before the option existed have no field: White starts, as it did then.
    expect(parseSettings({ ...valid, randomFirst: undefined })).toEqual(valid);
    expect(parseSettings({ ...valid, rated: false, freeDraft: true })).toMatchObject({ freeDraft: true });
    expect(parseSettings({ ...valid, rated: false, mode: 'intro', freeDraft: true })).toMatchObject({ freeDraft: false });
    expect(parseSettings({ ...valid, mode: 'chess' })).toBe('invalidMode');
    expect(parseSettings({ ...valid, timeControl: null })).toBe('unlimitedNotRated');
    expect(parseSettings({ ...valid, rated: false, timeControl: null })).toMatchObject({ timeControl: null });
    expect(typeof parseSettings({ ...valid, timeControl: { initial: 10, increment: 0 } })).toBe('string');
    expect(parseSettings({ ...valid, daysPerMove: undefined })).toEqual(valid);
  });

  it('validates correspondence settings', () => {
    const correspondence = { mode: 'intro', rated: true, timeControl: null, daysPerMove: 3, color: 'white' };
    expect(parseSettings(correspondence)).toMatchObject({ rated: true, timeControl: null, daysPerMove: 3 });
    for (const days of [1, 7, 14]) expect(parseSettings({ ...correspondence, daysPerMove: days })).toMatchObject({ daysPerMove: days });
    expect(parseSettings({ ...correspondence, daysPerMove: 2 })).toBe('invalidDaysPerMove');
    expect(parseSettings({ ...correspondence, daysPerMove: '3' })).toBe('invalidDaysPerMove');
    expect(parseSettings({ ...correspondence, timeControl: { initial: 600, increment: 5 } })).toBe('invalidDaysPerMove');
  });

  it('validates byo-yomi settings', () => {
    const base = { mode: 'advanced', rated: true, daysPerMove: null, color: 'random', freeDraft: false };
    const byoyomi = { initial: 600, increment: 0, byoyomi: 30, periods: 3 };
    expect(parseSettings({ ...base, timeControl: byoyomi })).toMatchObject({ rated: true, timeControl: byoyomi });
    // Byo-yomi alone, from the first move.
    expect(parseSettings({ ...base, timeControl: { ...byoyomi, initial: 0, periods: 1 } })).toMatchObject({
      timeControl: { initial: 0, byoyomi: 30, periods: 1 },
    });
    for (const timeControl of [
      { ...byoyomi, byoyomi: 25 },
      { ...byoyomi, periods: 0 },
      { ...byoyomi, periods: 4 },
      { ...byoyomi, periods: 1.5 },
      { ...byoyomi, increment: 5 },
    ]) {
      expect(parseSettings({ ...base, timeControl })).toBe('invalidByoyomi');
    }
    expect(parseSettings({ ...base, timeControl: { ...byoyomi, initial: -60 } })).toBe('invalidInitialTime');
    // Without byo-yomi the main time still needs a minute.
    expect(parseSettings({ ...base, timeControl: { initial: 0, increment: 5 } })).toBe('invalidInitialTime');
    expect(parseSettings({ ...base, timeControl: { initial: 600, increment: 5, byoyomi: 0 } })).toMatchObject({ timeControl: { initial: 600, increment: 5 } });
  });

  it('takes only numbers as the clock, converting nothing', () => {
    const base = { mode: 'advanced', rated: false, daysPerMove: null, color: 'random' };
    const forged = { toString: 1, valueOf: 1 };
    for (const value of [forged, true, '600', [600], null, NaN, {}]) {
      expect(parseSettings({ ...base, timeControl: { initial: value, increment: 5 } })).toBe('invalidInitialTime');
      expect(parseSettings({ ...base, timeControl: { initial: 600, increment: value } })).toBe('invalidIncrement');
      expect(parseSettings({ ...base, timeControl: { initial: 600, increment: 0, byoyomi: value, periods: 3 } })).toBe('invalidByoyomi');
      expect(parseSettings({ ...base, timeControl: { initial: 600, increment: 0, byoyomi: 30, periods: value } })).toBe('invalidByoyomi');
    }
    for (const timeControl of [undefined, 'x', 600, []]) expect(parseSettings({ ...base, timeControl })).toBe('invalidInitialTime');
  });

  it('splits a byo-yomi clock into main time, current period and periods left', () => {
    const tc = { initial: 600, increment: 0, byoyomi: 30, periods: 3 };
    expect(byoyomiState(600_000 + 90_000, tc)).toEqual({ main: 600_000, period: 30_000, periods: 3 });
    expect(byoyomiState(1000 + 90_000, tc)).toEqual({ main: 1000, period: 30_000, periods: 3 });
    expect(byoyomiState(90_000, tc)).toEqual({ main: 0, period: 30_000, periods: 3 });
    expect(byoyomiState(72_000, tc)).toEqual({ main: 0, period: 12_000, periods: 3 });
    expect(byoyomiState(60_000, tc)).toEqual({ main: 0, period: 30_000, periods: 2 });
    expect(byoyomiState(5_000, tc)).toEqual({ main: 0, period: 5_000, periods: 1 });
    expect(byoyomiState(0, tc)).toEqual({ main: 0, period: 0, periods: 0 });
  });

  it('formats time controls', () => {
    expect(formatTimeControl({ initial: 600, increment: 5 })).toBe('10+5');
    expect(formatTimeControl({ initial: 90, increment: 0 })).toBe('1.5+0');
    expect(formatTimeControl({ initial: 600, increment: 0, byoyomi: 30, periods: 1 })).toBe('10|30s');
    expect(formatTimeControl({ initial: 0, increment: 0, byoyomi: 10, periods: 3 })).toBe('0|3×10s');
    expect(formatTimeControl(null)).toBe('∞');
  });

  it('parses client messages defensively', () => {
    expect(parseClientMessage('{"t":"ping"}')).toEqual({ t: 'ping' });
    expect(parseClientMessage('nope')).toBeUndefined();
    expect(parseClientMessage('42')).toBeUndefined();
  });
});

describe('parseGameFilters', () => {
  it('reads known filters, ignores empty ones and round-trips through the query string', () => {
    const params = new URLSearchParams('mode=advanced&result=win&rated=0&color=black&vs=%20Komugi%20&extra=1&before=');
    const filters = parseGameFilters(params);
    expect(filters).toEqual({ mode: 'advanced', result: 'win', rated: false, color: 'black', vs: 'Komugi' });
    expect(parseGameFilters(gameFiltersQuery(filters as GameFilters))).toEqual(filters);
    expect(parseGameFilters(new URLSearchParams('mode=&result='))).toEqual({});
  });

  it('rejects unknown values', () => {
    for (const query of ['mode=blitz', 'result=maybe', 'rated=yes', 'color=red', `vs=${'x'.repeat(21)}`]) {
      expect(parseGameFilters(new URLSearchParams(query))).toBe('invalidFilter');
    }
  });
});

describe('the age to create an account', () => {
  it('counts whole years, a birthday reached only on its day', () => {
    expect(MIN_ACCOUNT_AGE).toBe(16);
    expect(ageOn('2010-12-06', '2026-12-06')).toBe(16);
    expect(ageOn('2010-12-07', '2026-12-06')).toBe(15);
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
  });

  it('tells apart the age reached everywhere from the one reached only where the day comes first', () => {
    const at = (time: string) => ageAnywhere('2010-12-06', Date.parse(time));
    expect(at('2026-12-05T09:59:00Z')).toEqual({ surely: 15, atMost: 15 });
    expect(at('2026-12-05T10:00:00Z')).toEqual({ surely: 15, atMost: 16 });
    expect(at('2026-12-06T11:59:00Z')).toEqual({ surely: 15, atMost: 16 });
    expect(at('2026-12-06T12:00:00Z')).toEqual({ surely: 16, atMost: 16 });
    expect(ageAnywhere('2010-02-30', Date.parse('2026-12-06T12:00:00Z'))).toBeNull();
  });

  it('refuses a date that does not exist, is not written as YYYY-MM-DD, or is not in the past', () => {
    for (const date of ['2010-02-30', '2010-13-01', '1899-12-31', '06/12/2010', '2010-1-1', '2026-12-06', '2027-01-01']) {
      expect(ageOn(date, '2026-12-06'), date).toBeNull();
    }
  });
});
