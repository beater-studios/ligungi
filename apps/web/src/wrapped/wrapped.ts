// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Outcome } from '@ligungi/engine';
import { DAILY_PUZZLE_FROM, WRAPPED, type Archetype, type Emblem, type ErrorCode, type WrappedPlayer, type WrappedView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { END_SEALS } from '../game/endSeals.ts';

export type WrappedState = { readonly view: WrappedView } | { readonly error: ErrorCode | null } | null;

/** The year in review, read in the player's own time zone; `null` while it loads. */
export const useWrapped = (): WrappedState => {
  const { user, loaded } = useStore(session);
  const [state, setState] = useState<WrappedState>(null);
  useEffect(() => {
    if (!loaded) return;
    let live = true;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api
      .get<WrappedView>(`/api/wrapped?tz=${encodeURIComponent(zone)}`)
      .then((view) => live && setState({ view }))
      .catch((error: unknown) => live && setState({ error: error instanceof ApiError ? error.code : null }));
    return () => {
      live = false;
    };
  }, [loaded, user?.id]);
  return state;
};

/** The picture of each profile: made of emblem parts everyone has, so none looks like an achievement's. */
export const ARCHETYPE_ART: Readonly<Record<Archetype, Emblem>> = {
  builder: { symbol: 'mountain', color: 'sand', pattern: 'checks', frame: 'plain' },
  hunter: { symbol: 'tiger', color: 'carmine', pattern: 'scales', frame: 'plain' },
  paratrooper: { symbol: 'crane', color: 'sky', pattern: 'plain', frame: 'plain' },
  traitor: { symbol: 'kitsune', color: 'plum', pattern: 'scales', frame: 'plain' },
  marathoner: { symbol: 'turtle', color: 'moss', pattern: 'rings', frame: 'plain' },
  lightning: { symbol: 'rabbit', color: 'saffron', pattern: 'stars', frame: 'plain' },
  owl: { symbol: 'owl', color: 'midnight', pattern: 'stars', frame: 'plain' },
  balanced: { symbol: 'bamboo', color: 'teal', pattern: 'waves', frame: 'plain' },
};

const DAY = 86_400_000;
const dayAt = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/**
 * The bars of the activity chart: one per day from the first game to the last, or one per week when that is more than
 * three weeks, so the chart never has more than a few dozen bars.
 */
export const activityBars = (
  days: ReadonlyArray<readonly [string, number]>,
): { readonly weekly: boolean; readonly bars: Array<{ day: string; games: number }> } => {
  if (days.length === 0) return { weekly: false, bars: [] };
  const first = dayAt(days[0]![0]);
  const last = dayAt(days[days.length - 1]![0]);
  const weekly = (last - first) / DAY > 21;
  const step = weekly ? 7 * DAY : DAY;
  const bars: Array<{ day: string; games: number }> = [];
  for (let at = first; at <= last; at += step) bars.push({ day: new Date(at).toISOString().slice(0, 10), games: 0 });
  for (const [day, games] of days) bars[Math.floor((dayAt(day) - first) / step)]!.games += games;
  return { weekly, bars };
};

/** How many pictures of a list fit, at what size: fewer and bigger, more and smaller, the rest as "+N". */
export const fitGrid = (count: number, steps: ReadonlyArray<{ readonly upTo: number; readonly size: number; readonly max: number }>) => {
  const step = steps.find(({ upTo }) => count <= upTo) ?? steps[steps.length - 1]!;
  const shown = count > step.max ? step.max - 1 : count;
  return { size: step.size, shown, more: count - shown };
};

export const ACHIEVEMENT_STEPS = [
  { upTo: 4, size: 64, max: 4 },
  { upTo: 10, size: 50, max: 10 },
  { upTo: Infinity, size: 42, max: 12 },
] as const;
export const FLAG_STEPS = [
  { upTo: 8, size: 36, max: 8 },
  { upTo: 24, size: 28, max: 24 },
  { upTo: Infinity, size: 24, max: 30 },
] as const;

/** The side of a square on the board the distance screen counts on, in centimeters. */
export const SQUARE_CM = 3;
/** One lap around the edge of the 9×9 board, in squares. */
export const BOARD_LAP_SQUARES = 36;

/** Numbers from 0 to 1 that only depend on `seed` (mulberry32), for a picture that is the same every time it is drawn. */
const seeded = (seed: number): (() => number) => {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/**
 * The puzzle mosaic: a square per puzzle tried (at most `MOSAIC_MAX`), those solved at the first try scattered among
 * them, and as many columns as keep it square-ish. Which try went how is not kept, and spread evenly the others drew
 * stripes; the same numbers always give the same picture, so the one shared is the one on screen.
 */
export const MOSAIC_MAX = 200;
export const mosaic = (tried: number, solved: number): { cols: number; wins: boolean[] } => {
  const cells = Math.min(tried, MOSAIC_MAX);
  const won = tried > 0 ? Math.round((solved / tried) * cells) : 0;
  const random = seeded(tried * 7919 + solved);
  const order = Array.from({ length: cells }, (_, i) => i);
  for (let i = cells - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const first = new Set(order.slice(0, won));
  return { cols: cells > 120 ? 20 : cells > 48 ? 12 : Math.max(1, Math.min(8, cells)), wins: order.map((_, i) => first.has(i)) };
};

/** The seals a game can end with, by the reason that stands for each; both kinds of draw share one. */
const SEALED = ['mate', 'resign', 'timeout', 'repetition', 'agreement'] as const satisfies ReadonlyArray<Outcome['reason']>;

/** How the games ended, by seal, the most common first, and how many ended in a way that has none. */
export const sealedEndings = (endings: WrappedPlayer['endings']) => {
  const seals = SEALED.map((reason) => {
    const same = endings.filter((one) => END_SEALS[one.reason]?.word === END_SEALS[reason]!.word);
    const sum = (key: 'games' | 'won' | 'lost') => same.reduce((total, one) => total + one[key], 0);
    return { reason, games: sum('games'), won: sum('won'), lost: sum('lost') };
  })
    .filter(({ games }) => games > 0)
    .sort((a, b) => b.games - a.games);
  const other = endings.filter(({ reason }) => !END_SEALS[reason]).reduce((total, { games }) => total + games, 0);
  return { seals, other };
};

/**
 * The year's calendar of the puzzle of the day, in weeks from Sunday, from the week of the first one ever: `null` before
 * it, else whether the day was solved, and whether it is part of the longest run (the latest one, when tied).
 */
export const dailyCalendar = (solved: readonly string[]): { readonly best: number; readonly cells: Array<'solved' | 'best' | 'missed' | null> } => {
  const days = new Set(solved.map(dayAt));
  let best = { length: 0, end: 0 };
  let length = 0;
  const first = Math.max(dayAt(DAILY_PUZZLE_FROM), WRAPPED.yearStart);
  for (let day = first; day < WRAPPED.yearEnd; day += DAY) {
    length = days.has(day) ? length + 1 : 0;
    if (length > 0 && length >= best.length) best = { length, end: day };
  }
  const cells: Array<'solved' | 'best' | 'missed' | null> = Array.from({ length: new Date(first).getUTCDay() }, () => null);
  for (let day = first; day < WRAPPED.yearEnd; day += DAY) {
    const inBest = best.length > 1 && day <= best.end && day > best.end - best.length * DAY;
    cells.push(inBest ? 'best' : days.has(day) ? 'solved' : 'missed');
  }
  return { best: best.length, cells };
};
