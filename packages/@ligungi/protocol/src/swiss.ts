// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color, Mode } from '@ligungi/engine';
import type { TimeControl } from './time.ts';
import { nextWeeklyStart } from './tournaments.ts';
import type { UserRef } from './users.ts';

/**
 * The Swiss tournament: every Sunday at 18:00 UTC, in the Advanced mode, rated, 4 rounds, its clock taking turns with the
 * Saturday Arena's (`tournamentClock`). Each round pairs every player still in it, by score, never against the same
 * opponent twice (as lichess's Swiss).
 */
export const SWISS = {
  mode: 'advanced' as Mode,
  rounds: 4,
  /** Day of the week (0 = Sunday, UTC) and time (UTC) of the weekly start. */
  weekday: 0,
  hour: 18,
  minute: 0,
  /**
   * Players needed at the start; with fewer, the Swiss waits `startGraceMinutes` and is then canceled. So is one the
   * server could not start by then.
   */
  minPlayers: 4,
  startGraceMinutes: 10,
  /**
   * A player has this long to make their first move before the game is lost by forfeit, longer than the usual abort, since
   * the rounds start whether or not the players are on the page.
   */
  firstMoveMinutes: 3,
  /** Each round after the first starts this long after the last game of the round before ends. */
  roundBreakMinutes: 2,
  /** When the joined players are reminded in the bell, and when the Discord channel hears of it. */
  reminderMinutes: 10,
  announceMinutes: 60,
  /** From this long before the start, no new game starts against an engine that could help in it (see `EngineRest`). */
  engineRestMinutes: 10,
  /**
   * How long a Swiss can last, for the engine rest worked out without a connection, whatever its clock: 4 rounds of a
   * 15+10 game (which rarely lasts more than 70 minutes with the draft, so up to 80 each) and the breaks.
   */
  lastsMinutes: 330,
  /** The first Swiss, a Sunday: none is scheduled before it. */
  firstStart: Date.UTC(2027, 0, 10, 18, 0),
} as const;

/** The first weekly start strictly after `after` (epoch ms), never before `SWISS.firstStart`. */
export const nextSwissStart = (after: number): number => nextWeeklyStart(SWISS, after);

export const SWISS_STATUSES = ['created', 'started', 'finished', 'canceled'] as const;
export type SwissStatus = (typeof SWISS_STATUSES)[number];

/**
 * A player's result in one round: a game won, drawn or lost; `bye`, a full point without a game (an odd number of
 * players); `forfeitWin` and `forfeitLoss`, a game the opponent, or the player, never started (it was aborted for not
 * moving: a full point and nothing, and the absent player is withdrawn); `withdrawn`, not paired after leaving;
 * `playing`, a game of the round under way.
 */
export const SWISS_RESULTS = ['win', 'draw', 'loss', 'bye', 'forfeitWin', 'forfeitLoss', 'withdrawn', 'playing'] as const;
export type SwissResult = (typeof SWISS_RESULTS)[number];

/** One round on a player's sheet. */
export interface SwissSheetEntry {
  readonly round: number;
  readonly result: SwissResult;
  /** The game, when there was one. */
  readonly game: string | null;
  readonly opponent: UserRef | null;
  readonly color: Color | null;
}

export interface SwissStanding {
  readonly rank: number;
  readonly user: UserRef;
  /** The rating the player joined with, the last tiebreak. */
  readonly rating: number;
  readonly provisional: boolean;
  /** A win 1, a draw a half, a bye 1. */
  readonly points: number;
  /** The points of the opponents met over the board (a bye or a forfeit adds nothing). */
  readonly buchholz: number;
  /** The points of each opponent beaten, and half those of each opponent drawn (so it may come in quarters). */
  readonly sonnebornBerger: number;
  readonly wins: number;
  /** Left the tournament: keeps the results so far and is not paired again. */
  readonly withdrawn: boolean;
  /** One entry per round played so far. */
  readonly sheet: readonly SwissSheetEntry[];
}

/**
 * The tiebreaks after the points, in this order: Buchholz (the opponents' points), Sonneborn-Berger, wins, then the
 * rating at join.
 */
export const SWISS_TIEBREAKS = ['buchholz', 'sonnebornBerger', 'wins', 'rating'] as const;
export type SwissTiebreak = (typeof SWISS_TIEBREAKS)[number];

/** One board of a round: a game between two players, or a bye (`black` null). */
export interface SwissPairing {
  readonly round: number;
  /** Null for a bye. */
  readonly game: string | null;
  readonly white: UserRef;
  readonly black: UserRef | null;
  /** `forfeit`: one player never started the game, `winner` is the one who did. */
  readonly status: 'playing' | 'ended' | 'forfeit' | 'bye';
  /** Null for a draw, a bye or a game under way. */
  readonly winner: Color | null;
}

export interface SwissView {
  readonly id: string;
  readonly status: SwissStatus;
  readonly mode: Mode;
  readonly timeControl: TimeControl;
  readonly rated: boolean;
  /** The rounds planned; fewer are played when no pairing without a rematch is left. */
  readonly rounds: number;
  readonly minPlayers: number;
  /** Planned start; the Swiss may start up to `SWISS.startGraceMinutes` later when players are missing. */
  readonly startsAt: number;
  readonly startedAt: number | null;
  readonly finishedAt: number | null;
  /** The round being played, or the last one paired; 0 before the first. */
  readonly round: number;
  /** In the break between two rounds: when the next one starts. */
  readonly nextRoundAt: number | null;
  /** Before the start, everyone who joined; then the standings. */
  readonly standings: readonly SwissStanding[];
  /** The boards of each round, the first round first. */
  readonly pairings: readonly (readonly SwissPairing[])[];
  /** The viewer, when signed in. */
  readonly you: { readonly joined: boolean; readonly withdrawn: boolean; readonly game: string | null } | null;
}

export interface SwissSummary {
  readonly id: string;
  readonly status: SwissStatus;
  readonly startsAt: number;
  readonly startedAt: number | null;
  readonly finishedAt: number | null;
  readonly players: number;
  readonly winner: UserRef | null;
}

/** `GET /api/swiss`: the Swiss running or the next one, and the latest finished or canceled ones. */
export interface SwissList {
  readonly current: SwissView | null;
  readonly recent: readonly SwissSummary[];
}

/** How many finished Swiss tournaments `GET /api/swiss` lists. */
export const SWISS_RECENT = 10;
