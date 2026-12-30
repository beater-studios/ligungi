// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';
import type { GameSummary } from './games.ts';
import type { PlayerLook } from './looks.ts';
import type { Country } from './profile.ts';
import type { TimeControl } from './time.ts';
import { nextWeeklyStart, type TournamentKind } from './tournaments.ts';
import type { UserRef } from './users.ts';

/**
 * The weekly Arena: one tournament every Saturday at 18:00 UTC, in the Advanced mode, for 3 hours, rated, its clock
 * taking turns with the Sunday Swiss's (`tournamentClock`). Players join and leave at any time and are paired again as
 * soon as they finish a game (as in lichess's Arena).
 */
export const ARENA = {
  mode: 'advanced' as Mode,
  // A 10+5 game with the draft lasts about half an hour and a 15+10 one about 45 minutes, so 3 hours give each player
  // about 6 games, or 4.
  durationMinutes: 180,
  /** Day of the week (0 = Sunday, UTC) and time (UTC) of the weekly start. */
  weekday: 6,
  hour: 18,
  minute: 0,
  /**
   * Players needed at the start; with fewer, the Arena waits `startGraceMinutes` and is then canceled. So is one the
   * server could not start by then.
   */
  minPlayers: 4,
  startGraceMinutes: 10,
  /** No new pairings this close to the end, so the games still running at the end are few. */
  pairingCutoffMinutes: 15,
  /**
   * Games still running at the end count: the final standings wait for them, at most this long after the end (a
   * 15+10 game rarely lasts more than 70 minutes). A game still running then does not count.
   */
  overtimeMinutes: 90,
  /** A free player waits up to this long after their rest for an opponent closer in score who is finishing a game. */
  pairingWaitSeconds: 20,
  /**
   * A free player whose only free opponent is the one they just played waits up to this long for the others' games to
   * end: players aborted such rematches rather than play the same opponent again and again.
   */
  repeatWaitSeconds: 300,
  /** Games a player needs for a trophy. */
  trophyMinGames: 3,
  /** A draw before this many moves of the play phase (the draft does not count) gives no points. */
  earlyDrawMoves: 10,
  /** When the joined players are reminded in the bell, and when the Discord channel hears of it. */
  reminderMinutes: 10,
  announceMinutes: 60,
  /** From this long before the start, no new game starts against an engine that could help in the Arena (see `EngineRest`). */
  engineRestMinutes: 10,
  /** A berserk win needs this many moves of the play phase for its extra point, as on lichess. */
  berserkMinMoves: 7,
  /** The first weekly Arena, announced ahead: none is scheduled before it. */
  firstStart: Date.UTC(2026, 11, 5, 18, 0),
} as const;

/**
 * While a tournament is played (the weekly Arena or the Swiss), the engines that could help in it are off for everyone,
 * signed in or not: Komugi, against the player or in the analysis, and the computer from a set-up position. `soon`, in
 * the last minutes before it: no new game against them, though the ones being played go on. `on`, from the start until
 * the last game ends: they stop.
 */
export interface EngineRest {
  readonly stage: 'soon' | 'on';
  /** Which tournament the engines rest for. */
  readonly kind: TournamentKind;
  /** The tournament's id; null when the page works it out from the schedule, without a connection. */
  readonly id: string | null;
  readonly startsAt: number;
}

export const ARENA_STATUSES = ['created', 'started', 'finished', 'canceled'] as const;
export type ArenaStatus = (typeof ARENA_STATUSES)[number];

/** A trophy's kind; the tower of discs gets lower with the place (3 discs for the champion, 1 for third). */
export const TROPHY_KINDS = ['arenaChampion', 'arenaSecond', 'arenaThird', 'arenaTop', 'seasonChampion'] as const;
export type TrophyKind = (typeof TROPHY_KINDS)[number];

/** Which trophies an Arena gives, from the players with at least one game counted: 4 for a champion, 8 for the podium, 31 for the top 10%. */
export const arenaPrizes = (players: number): { readonly champion: boolean; readonly podium: boolean; readonly top: boolean } => ({
  champion: players >= ARENA.minPlayers,
  podium: players >= 8,
  // The first number of players whose top 10% goes past the podium, which has its own trophies.
  top: players >= 31,
});

/** How many of the first places count as the top 10%. */
export const arenaTopCount = (players: number): number => Math.ceil(players * 0.1);

/** The first weekly start strictly after `after` (epoch ms), never before `ARENA.firstStart`. */
export const nextArenaStart = (after: number): number => nextWeeklyStart(ARENA, after);

const SEASON_ID = /^(S0|(\d{4})-Q([1-4]))$/;

/** The first year split into quarters: everything before it is Season 0. */
const FIRST_QUARTERS_YEAR = 2027;

/** Whether `value` names a season `arenaSeason` can give. */
export const isSeason = (value: string): boolean => {
  const match = SEASON_ID.exec(value);
  return match !== null && (match[1] === 'S0' || Number(match[2]) >= FIRST_QUARTERS_YEAR);
};

/** When a season starts and ends (epoch ms, end excluded). Season 0 runs until 2027. */
export const seasonRange = (season: string): { readonly from: number; readonly to: number } => {
  const match = SEASON_ID.exec(season);
  if (!match || match[1] === 'S0') return { from: ARENA.firstStart, to: Date.UTC(FIRST_QUARTERS_YEAR, 0, 1) };
  const year = Number(match[2]);
  const quarter = Number(match[3]);
  return { from: Date.UTC(year, (quarter - 1) * 3, 1), to: Date.UTC(year, quarter * 3, 1) };
};

/** How many of a player's best Arenas count for the season: half of those played in it, rounded up. */
export const seasonCounted = (arenas: number): number => Math.ceil(arenas / 2);

/** Season 0 is everything before 2027; then one season per quarter, `2027-Q1` and so on. */
export const arenaSeason = (at: number): string => {
  const date = new Date(at);
  const year = date.getUTCFullYear();
  if (year < FIRST_QUARTERS_YEAR) return 'S0';
  return `${year}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
};

/** A player's run inside an Arena, enough to score the next game. */
export interface ArenaStreak {
  /** Wins in a row; from 2, the next win is worth double. */
  readonly wins: number;
  /** The last game was a draw: a second draw in a row gives no point. */
  readonly drew: boolean;
}

export const ARENA_START_STREAK: ArenaStreak = { wins: 0, drew: false };

/**
 * Points for one game, as on lichess: a win 2 (4 on a streak of two or more wins), a draw 1, a loss 0. A draw early in
 * the play phase, or right after another draw, gives nothing; a draw or a loss ends the streak.
 */
export const arenaPoints = (
  result: 'win' | 'draw' | 'loss',
  streak: ArenaStreak,
  boardMoves: number,
  berserk = false,
): { readonly points: number; readonly doubled: boolean; readonly berserk: boolean; readonly streak: ArenaStreak } => {
  if (result === 'win') {
    const doubled = streak.wins >= 2;
    // A berserk win earns one more point once the game lasted long enough, so berserk and a quick abandon earn nothing extra.
    const bonus = berserk && boardMoves >= ARENA.berserkMinMoves * 2;
    return { points: (doubled ? 4 : 2) + (bonus ? 1 : 0), doubled, berserk: bonus, streak: { wins: streak.wins + 1, drew: false } };
  }
  if (result === 'draw') {
    const early = boardMoves < ARENA.earlyDrawMoves * 2;
    return { points: early || streak.drew ? 0 : 1, doubled: false, berserk: false, streak: { wins: 0, drew: true } };
  }
  return { points: 0, doubled: false, berserk: false, streak: ARENA_START_STREAK };
};

/** A performance rating, the linear approximation FIDE uses: the opponents' average, 400 up per win and down per loss beyond the even score. */
export const arenaPerformance = (opponents: readonly number[], wins: number, losses: number): number | null =>
  opponents.length === 0
    ? null
    : Math.round(opponents.reduce((sum, rating) => sum + rating, 0) / opponents.length + (400 * (wins - losses)) / opponents.length);

/** One game on a player's sheet: its points, whether they were doubled by a streak and whether berserk added one. */
export interface ArenaSheetEntry {
  readonly points: number;
  readonly doubled: boolean;
  readonly berserk: boolean;
}

/** `playing`: in an Arena game now; `waiting`: on the Arena page, to be paired; `paused`: paused; `away`: off the page. */
export type ArenaPlayerState = 'playing' | 'waiting' | 'paused' | 'away';

/**
 * What separates two players tied on points, in this order, all from the Arena itself: the games between them (only
 * when every player of the tie met every other; a win counts 1, a draw a half), more wins, the points their opponents
 * scored in the Arena (once per game played against them), then who reached the score first.
 */
export const ARENA_TIEBREAKS = ['headToHead', 'wins', 'opponents', 'first'] as const;
export type ArenaTiebreak = (typeof ARENA_TIEBREAKS)[number];

export interface ArenaStanding {
  readonly rank: number;
  readonly user: UserRef;
  readonly rating: number;
  readonly provisional: boolean;
  readonly score: number;
  readonly games: number;
  readonly wins: number;
  readonly performance: number | null;
  /** On a streak: the next win is worth double. */
  readonly fire: boolean;
  readonly sheet: readonly ArenaSheetEntry[];
  /** While the Arena runs; `null` before and after. */
  readonly state: ArenaPlayerState | null;
  /** Once finished: the trophy this place earned, if any. */
  readonly trophy: TrophyKind | null;
  /** Tied on points with the next player: what placed this one ahead. */
  readonly tiebreak: ArenaTiebreak | null;
}

/**
 * Why a free player is not paired yet, and until when: their rest after a game, a wait for an opponent closer in score
 * who is finishing a game (`ARENA.pairingWaitSeconds`), or for someone other than the opponent just played
 * (`ARENA.repeatWaitSeconds`).
 */
export interface ArenaPairingWait {
  readonly reason: 'rest' | 'closer' | 'repeat';
  readonly since: number;
  readonly until: number;
}

export interface ArenaView {
  readonly id: string;
  readonly status: ArenaStatus;
  readonly mode: Mode;
  readonly timeControl: TimeControl;
  readonly rated: boolean;
  readonly durationMinutes: number;
  readonly minPlayers: number;
  /** Planned start; the Arena may start up to `ARENA.startGraceMinutes` later when players are missing. */
  readonly startsAt: number;
  readonly startedAt: number | null;
  /** When it ends (or ended), once started. */
  readonly endsAt: number | null;
  readonly finishedAt: number | null;
  readonly season: string;
  /** Players with at least one game counted; what the trophies scale with. */
  readonly players: number;
  readonly standings: readonly ArenaStanding[];
  /** Arena games being played, strongest first. */
  readonly games: readonly GameSummary[];
  /** The viewer, when signed in. */
  readonly you: { readonly joined: boolean; readonly paused: boolean; readonly game: string | null; readonly wait: ArenaPairingWait | null } | null;
}

export interface ArenaSummary {
  readonly id: string;
  readonly status: ArenaStatus;
  readonly startsAt: number;
  readonly startedAt: number | null;
  readonly finishedAt: number | null;
  readonly players: number;
  readonly joined: number;
  readonly winner: UserRef | null;
}

/** `GET /api/arena/:id/players`: how each player of an Arena shows beside their name, for the streaming overlay. */
export interface ArenaPlayerLook {
  readonly user: UserRef;
  readonly look: PlayerLook;
  readonly country: Country | null;
}

/** `GET /api/arena`: the Arena running or the next one, and the latest finished or canceled ones. */
export interface ArenaList {
  readonly current: ArenaView | null;
  readonly recent: readonly ArenaSummary[];
}

export interface TrophyView {
  readonly kind: TrophyKind;
  readonly arena: string;
  readonly place: number;
  readonly players: number;
  readonly season: string;
  readonly at: number;
}

/** One Arena on a player's history. */
export interface ArenaResult {
  readonly arena: string;
  readonly at: number;
  readonly rank: number;
  readonly players: number;
  readonly games: number;
  readonly score: number;
}

/** One player in a season's standings: the sum of their best Arenas (`counted` of them). */
export interface SeasonStanding {
  readonly rank: number;
  readonly user: UserRef;
  readonly points: number;
  readonly arenas: number;
  /** One entry per finished Arena of the season, in order: the score, `null` when not played, and whether it counts. */
  readonly results: readonly { readonly score: number | null; readonly counted: boolean }[];
  readonly champion: boolean;
}

/** `GET /api/arena/season/:id`: a season's standings. */
export interface SeasonView {
  readonly season: string;
  readonly from: number;
  readonly to: number;
  /** The season is over (its champion, if any, has the trophy). */
  readonly over: boolean;
  /** Finished Arenas of the season, in order. */
  readonly arenas: readonly { readonly id: string; readonly startsAt: number }[];
  /** Arenas still to come in the season. */
  readonly upcoming: readonly { readonly id: string; readonly startsAt: number }[];
  /** How many of each player's best Arenas count. */
  readonly counted: number;
  readonly standings: readonly SeasonStanding[];
}

/** A player's place in one season, for the profile. */
export interface PlayerSeason {
  readonly season: string;
  readonly rank: number;
  readonly players: number;
  readonly points: number;
  readonly arenas: number;
  readonly over: boolean;
}

/** `GET /api/users/:name/arenas`: a player's trophies and Arena history, for the profile. */
export interface PlayerArenas {
  readonly counts: { readonly champion: number; readonly podium: number; readonly top: number; readonly arenas: number; readonly seasons: number };
  /** The seasons the player played, newest first. */
  readonly seasons: readonly PlayerSeason[];
  /** The latest trophies, newest first. */
  readonly trophies: readonly TrophyView[];
  /** The latest Arenas played, newest first. */
  readonly history: readonly ArenaResult[];
}

/** How many trophies and Arenas the profile lists. */
export const PROFILE_TROPHIES = 40;
export const PROFILE_ARENAS = 10;
/** How many finished Arenas `GET /api/arena` lists. */
export const ARENA_RECENT = 10;
