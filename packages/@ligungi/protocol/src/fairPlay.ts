// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color, Mode } from '@ligungi/engine';
import type { TimeControl } from './time.ts';
import type { TournamentKind } from './tournaments.ts';
import type { UserRef } from './users.ts';

/** How long the signals of a rated live game are kept after it ended (the game itself stays). */
export const FAIR_PLAY_DAYS = 90;

/** How long a try to load Komugi during a tournament is kept. */
export const KOMUGI_TRIES_DAYS = 30;

/** How many of a player's latest rated live games the moderators' card lists. */
export const FAIR_PLAY_GAMES = 20;

/**
 * The page's signals: during the player's own turn it sends its counters at most this often while they change, and
 * once more right before the move. The server keeps at most one message per player and game every `minMs`.
 */
export const PAGE_SIGNALS = { everyMs: 15_000, minMs: 1_000, maxCount: 10_000 } as const;

/** Why a player is left out of the page's signals in a game: the screen reader mode was on, or a move was typed. */
export type PageSignalsExemption = 'screenReader' | 'typed';

/**
 * Page signals worth a word on the moderators' card: this many page leaves, this long away, or this many presses on the
 * board made by a script. Hints only: a second screen or a call also takes the focus away.
 */
export const PAGE_SIGNAL_MARKS = { leaves: 5, awayMs: 60_000, untrusted: 1 } as const;

/** The rhythm of one player's moves in one game, as the server measured it (see `rhythm.ts` in the server). */
export interface RhythmView {
  /** The player's moves in the play phase whose think time the server knows. */
  readonly moves: number;
  /** Those left once time trouble and instant moves are set aside: the ones the measure uses. */
  readonly measured: number;
  readonly medianMs: number;
  /** Coefficient of variation of the think times (standard deviation over mean). */
  readonly variation: number;
  /** Share of the measured moves within a small band around the median. */
  readonly band: number;
  /** Rank correlation between think time and how many moves the position offered; `null` when either never varied. */
  readonly correlation: number | null;
  /** `true` for a regular rhythm, `false` for none, `null` with too few measured moves to tell. */
  readonly regular: boolean | null;
}

/** One rated live game of a player on the moderators' card. */
export interface ModGameSignals {
  readonly id: string;
  readonly endedAt: number;
  readonly mode: Mode;
  readonly timeControl: TimeControl | null;
  readonly color: Color;
  readonly opponent: string;
  readonly rhythm: RhythmView | null;
  /** Page leaves during the player's own turns, the time away in them and the board presses a script made. */
  readonly leaves: number;
  readonly awayMs: number;
  readonly untrusted: number;
  /** The player was left out of the page's signals in this game, and why. */
  readonly exempt: readonly PageSignalsExemption[];
  /**
   * The moves of the play phase the server timed in time trouble, by either player, by their index in the game (the
   * position they were played from): the comparison with Komugi leaves them out.
   */
  readonly trouble: readonly number[];
}

/** A try to load Komugi's files while the engines rested for a tournament, as the moderators see it. */
export interface ModKomugiTry {
  readonly at: number;
  readonly tournament: { readonly kind: TournamentKind; readonly id: string };
  /** A coarse browser family, such as "Chrome · Android"; `null` when it was not recognized. */
  readonly browser: string | null;
  /** `account`: signed in as this player; `network`: from a network this player used. */
  readonly match: 'account' | 'network';
  /** The account the request was signed in with, if any. */
  readonly user: UserRef | null;
}

/** `GET /api/mod/users/:name/fair-play`. Never a network fingerprint. */
export interface ModFairPlay {
  readonly games: readonly ModGameSignals[];
  readonly tries: readonly ModKomugiTry[];
  /** Whether the server records networks (`IP_HASH_KEY`); without it, tries match only by account. */
  readonly networks: boolean;
}

// Order matters: Edge, Opera and Samsung Internet also say "Chrome", and Chrome also says "Safari".
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg(A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Version\/.*Safari\//, 'Safari'],
];

const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Windows NT/, 'Windows'],
  [/Android/, 'Android'],
  [/iPad/, 'iPadOS'],
  [/iPhone|iPod/, 'iOS'],
  [/CrOS/, 'ChromeOS'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux/, 'Linux'],
];

/** Short "Browser · OS" label for a user agent, or null when nothing is recognized; never more of it. */
export const describeDevice = (userAgent: string | null | undefined): string | null => {
  if (!userAgent) return null;
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const os = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  return [browser, os].filter(Boolean).join(' · ') || null;
};
