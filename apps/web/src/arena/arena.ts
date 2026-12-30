// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { arenaPrizes, holidayArena, type ArenaList, type ArenaView, type TrophyView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { serverNow } from '../core/serverClock.ts';
import { formatClock, formatDate, type Messages } from '../i18n/index.ts';
import { useTournament } from './useTournament.ts';

/** A start time in the reader's language and time zone: "Saturday, 5 Dec, 15:00". */
export const arenaTime = (t: Messages, ms: number): string =>
  new Date(ms).toLocaleString(t.locale, { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** The Arena's name: the weekly one's, or that of the holiday Arena it is (Christmas, New Year). */
export const arenaName = (t: Messages, startsAt: number): string => {
  const holiday = holidayArena(startsAt);
  return holiday ? t.arena.holidayTitle[holiday] : t.arena.title;
};

/** What a holiday Arena gives besides the trophy, in a sentence; null for the others. */
export const arenaPerks = (t: Messages, startsAt: number): string | null => {
  const holiday = holidayArena(startsAt);
  return holiday ? t.arena.holidayPerks[holiday] : null;
};

/** A countdown: days and hours when far, then h:mm:ss or m:ss; never the tenths a game clock shows. */
export const countdown = (ms: number): string => {
  if (ms >= 24 * 3_600_000) return formatClock(ms);
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

/** A season's name: "Season 0", then "2027 · Q1" in the reader's language. */
export const seasonLabel = (t: Messages, season: string): string => {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(season);
  return quarter ? t.arena.seasonQuarter(Number(quarter[1]), Number(quarter[2])) : t.arena.seasonZero;
};

/** The season before, `null` before Season 0. */
export const previousSeason = (season: string): string | null => {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(season);
  if (!quarter) return null;
  const [year, q] = [Number(quarter[1]), Number(quarter[2])];
  if (year === 2027 && q === 1) return 'S0';
  return q === 1 ? `${year - 1}-Q4` : `${year}-Q${q - 1}`;
};

/** The season after. */
export const nextSeason = (season: string): string => {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(season);
  if (!quarter) return '2027-Q1';
  const [year, q] = [Number(quarter[1]), Number(quarter[2])];
  return q === 4 ? `${year + 1}-Q1` : `${year}-Q${q + 1}`;
};

/** The reader's time zone, as the browser names it. */
export const timeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};

/** Which trophies an Arena with this many players gives, as the `select` key of the messages. */
export const prizeKey = (players: number): 'champion' | 'podium' | 'top' => {
  const prizes = arenaPrizes(players);
  return prizes.top ? 'top' : prizes.podium ? 'podium' : 'champion';
};

/** What a pointer over a trophy shows: its name, the place among how many players, and the Arena's date. */
export const trophyTitle = (t: Messages, trophy: Pick<TrophyView, 'kind' | 'place' | 'players' | 'at'>): string =>
  `${t.arena.trophies[trophy.kind]} · ${t.arena.place(trophy.place, trophy.players)} · ${t.arena.trophyContext(formatDate(t, trophy.at))}`;

/** The server's clock, moving while `on`: every second for the countdowns, or every `ms` for what changes slowly. */
export const useNow = (on = true, ms = 1000): number => {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!on) return;
    const update = () => setNow(serverNow());
    // Turned on again after a while off, it does not wait for the first tick to be right.
    setNow((shown) => (serverNow() - shown >= ms ? serverNow() : shown));
    const timer = setInterval(update, ms);
    return () => clearInterval(timer);
  }, [on, ms]);
  return now;
};

/** An Arena followed live: `id` names one, or, without it, the one running or the next, with the latest finished ones. */
export const useArena = (id: string | null) =>
  useTournament<ArenaView, ArenaList['recent'][number]>('arena', id, (message) => (message.t === 'arena' ? message.arena : null));
