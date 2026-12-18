// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Archetype, type Emblem, type ErrorCode, type WrappedView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';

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

/**
 * The puzzle mosaic: a square per puzzle tried (at most `MOSAIC_MAX`), those solved at the first try spread evenly
 * among them, and as many columns as keep it square-ish.
 */
export const MOSAIC_MAX = 200;
export const mosaic = (tried: number, solved: number): { cols: number; wins: boolean[] } => {
  const cells = Math.min(tried, MOSAIC_MAX);
  const won = tried > 0 ? Math.round((solved / tried) * cells) : 0;
  const wins = Array.from({ length: cells }, (_, i) => Math.floor(((i + 1) * won) / cells) > Math.floor((i * won) / cells));
  return { cols: cells > 120 ? 20 : cells > 48 ? 12 : Math.max(1, Math.min(8, cells)), wins };
};
