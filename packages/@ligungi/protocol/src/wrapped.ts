// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color, Outcome, Role } from '@ligungi/engine';
import type { AchievementId, PlayerLook } from './looks.ts';
import type { Country } from './profile.ts';
import type { PuzzleRunKind } from './puzzles.ts';
import type { UserRef } from './users.ts';

/**
 * The year in review of 2026 (`/wrapped`): it opens on `from`, once every game of the year counts, and the site points
 * to it until `until`; the page stays after that. The year is counted in UTC, so a game that ends on December 31
 * counts until midnight UTC.
 */
export const WRAPPED = {
  year: 2026,
  from: Date.UTC(2027, 0, 1),
  until: Date.UTC(2027, 1, 1),
  yearStart: Date.UTC(2026, 0, 1),
  yearEnd: Date.UTC(2027, 0, 1),
} as const;

export const wrappedOpen = (now: number): boolean => now >= WRAPPED.from;
/** Whether the menu and the home page point to it. */
export const wrappedFeatured = (now: number): boolean => now >= WRAPPED.from && now < WRAPPED.until;

/** Games against another account a player needs for a year in review of their own. */
export const WRAPPED_MIN_GAMES = 5;

/** What the site needs to point a player to it, while it does. */
export interface WrappedInvite {
  /** They have games enough for a year in review of their own; with fewer they see the community's. */
  readonly own: boolean;
  readonly look: PlayerLook;
}

/** Games against the same player that make them a rival. */
export const RIVAL_MIN_GAMES = 3;
/** The opponents listed by how many games, the rival first. */
export const TOP_OPPONENTS = 5;

/**
 * The player profiles, in the order they are listed. `balanced` is for whoever stands out in nothing; `owl` only when
 * no way of playing stands out, since playing at night says less about one's game than the others.
 */
export const ARCHETYPES = ['builder', 'hunter', 'paratrooper', 'traitor', 'marathoner', 'lightning', 'owl', 'balanced'] as const;
export type Archetype = (typeof ARCHETYPES)[number];

/** What each profile is measured by, on the board (per 100 moves after the draft) or over the games; `towers` counts the stacks that make a tower of three. */
export const STYLE_TRAITS = ['towers', 'captures', 'drops', 'betrayals', 'length', 'fast', 'night'] as const;
export type StyleTrait = (typeof STYLE_TRAITS)[number];

export const ARCHETYPE_TRAIT: Readonly<Record<Exclude<Archetype, 'balanced'>, StyleTrait>> = {
  builder: 'towers',
  hunter: 'captures',
  paratrooper: 'drops',
  traitor: 'betrayals',
  marathoner: 'length',
  lightning: 'fast',
  owl: 'night',
};

/** A player as the year in review shows them: with their emblem, which may be a deleted account's default one. */
export interface WrappedPerson {
  readonly user: UserRef;
  readonly look: PlayerLook;
}

export interface WrappedRecord {
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
}

export interface WrappedCommunity {
  /** Finished games between two accounts. */
  readonly games: number;
  /** Moves on the board after the draft, in those games. */
  readonly moves: number;
  readonly puzzles: number;
  readonly accounts: number;
  /** The countries of the players of those games, most players first. */
  readonly countries: readonly Country[];
  /** How many of those games ended in mate. */
  readonly checkmates: number;
  /** The piece that gave the most mates. */
  readonly mates: { readonly role: Role; readonly count: number } | null;
  /** The longest game that ended in mate. */
  readonly longest: { readonly id: string; readonly moves: number; readonly white: UserRef; readonly black: UserRef } | null;
}

export interface WrappedTraitValue {
  /** Per 100 moves for the board traits, moves per game for `length`, a share of the games for `fast` and `night`. */
  readonly mine: number;
  /** The same for the players with a year in review; `null` for `night`, whose hours depend on where each one lives. */
  readonly average: number | null;
}

export interface WrappedPlayer {
  readonly person: WrappedPerson;
  readonly joinedAt: number;
  readonly games: WrappedRecord & { readonly total: number; readonly rated: number; readonly casual: number };
  /** Games per day (UTC, `YYYY-MM-DD`), oldest first, only the days with games. */
  readonly days: ReadonlyArray<readonly [string, number]>;
  readonly bestStreak: number;
  /** How the games ended, the most common way first; the draws are what `won` and `lost` leave. */
  readonly endings: ReadonlyArray<{ readonly reason: Outcome['reason']; readonly games: number; readonly won: number; readonly lost: number }>;
  /** Milliseconds at the board in games with a clock, from the pairing to the end. */
  readonly time: number;
  /** How far the player's pieces moved on the board, in squares (a diagonal step counts √2). */
  readonly squares: number;
  /** Where the games were played; `other` is open games and challenges. */
  readonly sources: { readonly arena: number; readonly scheduled: number; readonly correspondence: number; readonly other: number };
  /** The pieces moved most on the board, the Marshal left out (it moves in every game), most first. */
  readonly pieces: ReadonlyArray<{ readonly role: Role; readonly moves: number }>;
  readonly mates: { readonly role: Role; readonly count: number } | null;
  /** The win over the highest rated opponent. */
  readonly bestWin: {
    readonly id: string;
    readonly opponent: WrappedPerson;
    readonly rating: number;
    readonly reason: Outcome['reason'];
    readonly moves: number;
    readonly fen: string;
    readonly color: Color;
  } | null;
  /** The opponent of the most games, from `RIVAL_MIN_GAMES`. */
  readonly rival: (WrappedRecord & { readonly person: WrappedPerson; readonly games: number }) | null;
  /**
   * How many different players they met, a few of them for when there is no rival, and the ones met most
   * (`TOP_OPPONENTS`), with their games.
   */
  readonly opponents: {
    readonly count: number;
    readonly some: readonly WrappedPerson[];
    readonly top: ReadonlyArray<{ readonly person: WrappedPerson; readonly games: number }>;
  };
  readonly style: {
    readonly towers: number;
    readonly betrayals: number;
    readonly traits: Readonly<Record<StyleTrait, WrappedTraitValue>>;
  };
  readonly profile: { readonly archetype: Archetype; readonly also: readonly Archetype[] };
  readonly training: {
    /** The puzzles tried in the year, and those solved at the first try (`puzzles`); a puzzle counts its first try only. */
    readonly tried: number;
    readonly puzzles: number;
    /** Puzzles the player voted on in the year. */
    readonly votes: number;
    readonly lessons: number;
    /** The puzzle rating through the year, a few dozen points at most. */
    readonly puzzleRating: readonly number[];
    /** The days of the year (UTC, `YYYY-MM-DD`) the player solved the puzzle of the day, oldest first. */
    readonly dailyDays: readonly string[];
    /** The best run of the year of each kind; `null` without one that solved anything. */
    readonly records: Readonly<Record<PuzzleRunKind, number | null>>;
  };
  readonly arena: {
    readonly played: number;
    readonly best: { readonly id: string; readonly rank: number; readonly startsAt: number; readonly games: number } | null;
  };
  /** Earned this year, in the order they came; the milestones apart. */
  readonly achievements: readonly AchievementId[];
  readonly milestones: readonly AchievementId[];
}

/** `GET /api/wrapped`: the community's year for everyone, and the player's own once they have enough games. */
export interface WrappedView {
  readonly year: number;
  readonly community: WrappedCommunity;
  /** `null` for a visitor. */
  readonly player: WrappedPlayer | null;
  /** The games a signed-in player has, when they are fewer than `WRAPPED_MIN_GAMES`. */
  readonly short: { readonly games: number } | null;
}
