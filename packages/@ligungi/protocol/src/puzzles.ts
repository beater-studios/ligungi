// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color, Mode } from '@ligungi/engine';
import type { PuzzleInfo, PuzzleTheme } from '@ligungi/content';
import type { Country } from './profile.ts';
import type { UserRef } from './users.ts';

/** Puzzle results a player saves in one request (results earned without an account, sent when signing in). */
export const PUZZLE_BATCH = 200;

/** A puzzle as the trainer shows it: its live rating, how often it was tried, and the viewer's first try. */
export interface PuzzleView {
  readonly id: string;
  readonly rating: number;
  readonly plays: number;
  /** The viewer's first try, which is the one that counts; `null` when they never tried it or are not signed in. */
  readonly attempt: { readonly win: boolean } | null;
  /** What the viewer thought of it; `null` without a vote. How others voted is never sent. */
  readonly vote: PuzzleVote | null;
  /** Today (`YYYY-MM-DD`, in UTC) when this is today's puzzle of the day, `null` otherwise. */
  readonly daily: string | null;
}

/** A player's opinion of a puzzle they tried. */
export const PUZZLE_VOTES = ['up', 'down'] as const;
export type PuzzleVote = (typeof PUZZLE_VOTES)[number];

/** The puzzle of the day, with enough to show it on the home page without loading every puzzle. */
export interface DailyPuzzle {
  readonly id: string;
  /** `YYYY-MM-DD`, in UTC. */
  readonly day: string;
  readonly fen: string;
  readonly color: Color;
  readonly kind: PuzzleInfo['kind'];
  readonly moves: number;
  /** The puzzle's live rating and how often it was tried, as `PuzzleView` gives them. */
  readonly rating: number;
  readonly plays: number;
  /** The viewer's days with the puzzle of the day; `null` without an account, whose days the browser keeps. */
  readonly mine: DailyPuzzleDays | null;
}

/** The days a player solved the puzzle of the day, on that day, however many tries it took. */
export interface DailyPuzzleDays {
  /** The solved days among the last `DAILY_PUZZLE_WEEK`, today included, oldest first. */
  readonly recent: readonly string[];
  readonly streak: number;
  readonly best: number;
  /** The first try at today's puzzle: the puzzle rating after it and its change; `null` before any try. */
  readonly attempt: { readonly rating: number; readonly change: number } | null;
}

/** How many days the puzzle of the day card shows, today included. */
export const DAILY_PUZZLE_WEEK = 7;

/** The first puzzle of the day. */
export const DAILY_PUZZLE_FROM = '2026-11-16';

/** The day before a `YYYY-MM-DD` day. */
export const previousDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * The run of days in a row with the puzzle of the day solved, and the longest one. The current run is still alive while
 * today's puzzle waits: it ends yesterday then.
 */
export const dailyStreak = (days: Iterable<string>, today: string): { readonly streak: number; readonly best: number } => {
  const solved = new Set(days);
  let streak = 0;
  for (let day = solved.has(today) ? today : previousDay(today); solved.has(day); day = previousDay(day)) streak++;
  let best = 0;
  for (const day of solved) {
    if (solved.has(previousDay(day))) continue;
    let length = 0;
    for (let next = day; solved.has(next); next = new Date(Date.parse(`${next}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) length++;
    best = Math.max(best, length);
  }
  return { streak, best };
};

/** `dayByDay`: the days in a row with the puzzle of the day solved that reach each of its levels. */
export const DAILY_STREAK_LEVELS = [7, 30, 100] as const;

/** The day each level of `DAILY_STREAK_LEVELS` was first reached, the first level first; only the ones reached. */
export const dailyLevelDays = (days: Iterable<string>): string[] => {
  const reached: string[] = [];
  let run = 0;
  let last = '';
  for (const day of [...new Set(days)].sort()) {
    run = previousDay(day) === last ? run + 1 : 1;
    last = day;
    if (run === DAILY_STREAK_LEVELS[reached.length]) reached.push(day);
  }
  return reached;
};

/** The next level for a player with this streak and record, and how many more days in a row it takes; `null` past the last one. */
export const nextDailyLevel = ({
  streak,
  best,
}: {
  readonly streak: number;
  readonly best: number;
}): { readonly level: number; readonly left: number } | null => {
  const index = DAILY_STREAK_LEVELS.findIndex((days) => days > best);
  return index < 0 ? null : { level: index + 1, left: DAILY_STREAK_LEVELS[index]! - streak };
};

/** The last `DAILY_PUZZLE_WEEK` days up to today, oldest first. */
export const dailyWeek = (today: string): string[] => {
  const days = [today];
  while (days.length < DAILY_PUZZLE_WEEK) days.unshift(previousDay(days[0]!));
  return days;
};

export interface PuzzleRatingView {
  readonly rating: number;
  readonly provisional: boolean;
  readonly games: number;
}

/** The answer to a first try: the player's puzzle rating after it and the change. */
export interface PuzzleAttemptResult {
  readonly win: boolean;
  readonly rating: PuzzleRatingView;
  readonly change: number;
  /** False when the puzzle had been tried before: only the first try counts. */
  readonly counted: boolean;
  /**
   * False when the puzzle was solved faster than anyone could, or was never opened: no rating changes, and a win keeps it
   * as solved.
   */
  readonly timed: boolean;
  /** True when the puzzle is so far below the player's rating that the try, won or lost, leaves that rating as it was. */
  readonly easy: boolean;
  /**
   * The place the player would take on the puzzle ranking, when they have not said yet whether they want to be on it and
   * it would be among the first `PUZZLE_RANKING_TOP`; `null` otherwise.
   */
  readonly invite: number | null;
}

/** A puzzle made from one of a player's games, as their profile lists it. It never says which game: the game goes on with the solution. */
export interface PlayerPuzzle {
  readonly id: string;
  readonly mode: Mode;
  readonly color: Color;
  readonly kind: PuzzleInfo['kind'];
  readonly moves: number;
  readonly rating: number;
  /** Solved from the side the player had in the game, not from their opponent's. */
  readonly ownSide: boolean;
  /** Whether the viewer solved it; `false` without an account. */
  readonly solved: boolean;
}

/** How many players each table of the puzzle ranking shows. Everyone else sees only their own place. */
export const PUZZLE_RANKING_TOP = 10;
/** A player leaves the ranking after this many days without trying a puzzle; the second table counts the same days. */
export const PUZZLE_RANKING_DAYS = 30;

/** Counted tries only: puzzles solved without an account are the browser's word, and stay out. */
interface PuzzleTally {
  readonly solved: number;
  readonly tries: number;
}

export interface PuzzleRankingRow extends PuzzleTally {
  /** Players with the same figure share their place. */
  readonly rank: number;
  readonly user: UserRef;
  readonly country: Country | null;
}

/** The viewer's own standing, which nobody else is sent. */
export interface PuzzleStanding {
  /** Whether they chose to be on the ranking. */
  readonly joined: boolean;
  readonly rating: number;
  readonly provisional: boolean;
  /** Their place by rating, or the one they would take; `null` while provisional or away for `PUZZLE_RANKING_DAYS`. */
  readonly place: number | null;
  /** Solved in the last `PUZZLE_RANKING_DAYS`, and their place by it; `null` with none. */
  readonly solved: number;
  readonly solvedPlace: number | null;
}

/** `GET /api/ranking/puzzles`: only players who chose to be on it. */
export interface PuzzleRankingView {
  readonly byRating: readonly (PuzzleRankingRow & { readonly rating: number })[];
  /** Solved in the last `PUZZLE_RANKING_DAYS`. */
  readonly bySolved: readonly PuzzleRankingRow[];
  /** `null` without an account. */
  readonly you: PuzzleStanding | null;
}

export interface PuzzleHistoryEntry {
  readonly id: string;
  readonly win: boolean;
  /** The player's rating after the try, and its change. */
  readonly rating: number;
  readonly change: number;
  readonly at: number;
}

export interface PuzzleDashboard {
  readonly rating: PuzzleRatingView;
  /** Every counted try, oldest first. */
  readonly history: readonly PuzzleHistoryEntry[];
  /** Tries and wins by theme, over every counted try. */
  readonly themes: Readonly<Partial<Record<PuzzleTheme, { readonly tries: number; readonly wins: number }>>>;
}

/** Timed puzzle runs. Streak: harder and harder puzzles until the first mistake. Storm: as many as possible in 3 minutes. */
export const PUZZLE_RUN_KINDS = ['streak', 'storm'] as const;
export type PuzzleRunKind = (typeof PUZZLE_RUN_KINDS)[number];

/** A finished run: how many puzzles it solved, and when (ms). */
export interface PuzzleRun {
  readonly kind: PuzzleRunKind;
  readonly score: number;
  readonly at: number;
}

/** Runs saved in one request (runs played without an account, sent when signing in). */
export const PUZZLE_RUN_BATCH = 100;

/** How far ahead of the server's a device's clock may be before the time of its runs is not believed. */
const RUN_CLOCK_SLACK_MS = 60_000;

/**
 * Validates the runs a player sends, at most `PUZZLE_RUN_BATCH`: a kind, a score up to `maxScore` (the puzzles there are)
 * and a time. One in the future comes from a device whose clock is wrong: it counts as finished `now`.
 */
export const parsePuzzleRuns = (input: unknown, maxScore: number, now: number): PuzzleRun[] | 'invalidPuzzleRun' => {
  if (!Array.isArray(input) || input.length > PUZZLE_RUN_BATCH) return 'invalidPuzzleRun';
  const runs: PuzzleRun[] = [];
  for (const run of input as unknown[]) {
    if (typeof run !== 'object' || run === null) return 'invalidPuzzleRun';
    const { kind, score, at } = run as Record<string, unknown>;
    const known = PUZZLE_RUN_KINDS.find((value) => value === kind);
    if (!known || typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > maxScore) return 'invalidPuzzleRun';
    if (typeof at !== 'number' || !Number.isInteger(at) || at < 0) return 'invalidPuzzleRun';
    runs.push({ kind: known, score, at: at > now + RUN_CLOCK_SLACK_MS ? now : at });
  }
  return runs;
};
/** How far back the recent runs go: a week, with a day to spare for time zones. */
export const PUZZLE_RUN_RECENT_MS = 8 * 86_400_000;

/** The player's recent runs (for the best of today and of the week) and the best score ever of each kind. */
export interface PuzzleRunsView {
  readonly runs: readonly PuzzleRun[];
  readonly best: Readonly<Record<PuzzleRunKind, number>>;
}
