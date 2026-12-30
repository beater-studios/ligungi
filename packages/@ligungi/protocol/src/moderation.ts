// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ChatSuspension, ReportChatLine } from './chat.ts';
import type { UserRef } from './users.ts';

/** Why a player reports another. `content` is for what they wrote or drew, such as a study. */
export const REPORT_REASONS = ['cheating', 'name', 'behavior', 'content', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_DETAILS_MAX = 500;

/** Suspension lengths a moderator can pick, in days; `null` is permanent. */
export const SUSPENSION_DAYS: readonly (number | null)[] = [1, 3, 7, 30, null];

export interface ReportView {
  readonly id: string;
  /** `null` in a report about the moderator reading it, who is not told who made it. */
  readonly reporter: UserRef | null;
  readonly target: UserRef;
  readonly gameId: string | null;
  /**
   * For a report about a rated game: how often the reported player and their opponent left the page during their own
   * turn in it. A signal for the moderators, never proof: a second screen or a notification also count.
   */
  readonly blurs: { readonly target: number; readonly opponent: number } | null;
  /** The study reported, when the report is about one. */
  readonly studyId: string | null;
  /** The chapter of that study the reporter was on, and the move (its path in the chapter's tree, as `0.1.0`). */
  readonly chapterId: string | null;
  readonly chapterPath: string | null;
  readonly reason: ReportReason;
  /**
   * The game's chat up to the report, when one of its players reported the other; `null` without one and once the
   * report is closed.
   */
  readonly chat: readonly ReportChatLine[] | null;
  readonly details: string;
  readonly createdAt: number;
  readonly status: 'open' | 'closed';
  readonly resolution: string | null;
  readonly closedBy: string | null;
  readonly closedAt: number | null;
}

export type ModAction =
  | 'grant'
  | 'revoke'
  | 'suspend'
  | 'unsuspend'
  | 'rename'
  | 'clearProfile'
  | 'void'
  | 'firstMate'
  | 'holidaysOn'
  | 'holidaysOff'
  | 'closeReport'
  | 'hideStudy'
  | 'unhideStudy'
  | 'clearDrawings'
  | 'deleteStudy'
  | 'suspendChat'
  | 'unsuspendChat';

/** One line of the moderation log. Names are kept as they were when the action was taken. */
export interface ModLogEntry {
  readonly id: number;
  readonly moderator: string;
  readonly action: ModAction;
  readonly target: string | null;
  readonly gameId: string | null;
  readonly details: string | null;
  readonly createdAt: number;
}

/** A player who solved many puzzles in a very short time, with their fastest run. A hint, never proof. */
export interface FastSolver {
  readonly user: UserRef;
  readonly solved: number;
  readonly seconds: number;
  readonly at: number;
}

/** How many players liked a puzzle and how many did not. */
export interface PuzzleOpinion {
  readonly id: string;
  readonly up: number;
  readonly down: number;
}

/** `GET /api/mod/puzzles`: what may need a look. */
export interface ModPuzzles {
  readonly fast: readonly FastSolver[];
  /** The puzzles someone did not like, the least liked first. */
  readonly disliked: readonly PuzzleOpinion[];
}

/** The rated games `ConcentratedRating` looks at: those that ended in the last days. */
export const RATING_SOURCE_DAYS = 90;

/** An account that plays mostly against one player, and what that player gained from it. */
export interface RatingSource {
  readonly user: UserRef;
  /** Its rated games against the player. */
  readonly games: number;
  /** All its rated games. */
  readonly total: number;
  readonly points: number;
}

/**
 * A player who gained many rating points, of all modes, from accounts that play mostly against them, as with a second account
 * or arranged games. A hint, never proof: friends who start playing together look the same.
 */
export interface ConcentratedRating {
  readonly user: UserRef;
  readonly points: number;
  /** The games those points came from. */
  readonly games: number;
  /** All the player's rated games. */
  readonly total: number;
  /** The accounts that gave the most points first. */
  readonly sources: readonly RatingSource[];
}

/** `GET /api/mod/ratings`: the players who gained the most points that way first. */
export interface ModRatings {
  readonly concentrated: readonly ConcentratedRating[];
}

/** What a moderator sees about a player. */
export interface ModUserView {
  readonly user: UserRef;
  readonly moderator: boolean;
  /** The current suspension, if any; `until` is `null` for a permanent one. */
  readonly suspension: { readonly until: number | null; readonly reason: string } | null;
  /** The chat a moderator took away, if it still is. */
  readonly chatSuspension: ChatSuspension | null;
  readonly openReports: number;
  readonly log: readonly ModLogEntry[];
}

/** How long the server keeps the networks an account was used from, counted from the last time it was seen on each. */
export const NETWORK_DAYS = 30;

/** Another account seen on a network a player also used, in the last `NETWORK_DAYS` days. */
export interface SharedNetworkAccount {
  readonly user: UserRef;
  /** How many of the player's networks it was seen on. */
  readonly networks: number;
  /** When the second of the two accounts was first seen on one of those networks. */
  readonly firstShared: number;
  /** The latest time either account was seen on one of them. */
  readonly lastShared: number;
}

/**
 * `GET /api/mod/users/:name/networks`: the accounts seen on the same network as a player, never the network itself.
 * `configured` is false when the server records no networks (no `IP_HASH_KEY`).
 */
export interface ModNetworks {
  readonly configured: boolean;
  /** How many networks the player was seen on. */
  readonly networks: number;
  /** The accounts sharing the most networks first, at most `SHARED_ACCOUNTS_MAX`. */
  readonly accounts: readonly SharedNetworkAccount[];
}

export const SHARED_ACCOUNTS_MAX = 100;

/**
 * The kinds of email the site sends, each through its own mailbox when the server sets one (`SMTP_<FLOW>_USER`):
 * `signup` confirms the first address (at signup, when added later and sent again), `password` resets a forgotten
 * password, `email` confirms a new address and tells the old one.
 */
export const MAIL_FLOWS = ['signup', 'password', 'email'] as const;
export type MailFlow = (typeof MAIL_FLOWS)[number];

/** The mail provider's plans the server has caps for (`MAIL_PLAN`). */
export const MAIL_PLANS = ['free', 'business'] as const;
export type MailPlan = (typeof MAIL_PLANS)[number];

/** One mailbox the site sends from, as the moderators see it: counts only, never whom the emails went to. */
export interface ModMailbox {
  /** The account it sends as (the site's own address). */
  readonly address: string;
  readonly flows: readonly MailFlow[];
  /** Emails it may send in any 24 hours. */
  readonly cap: number;
  /** Of the cap, the last ones kept for password resets, when the mailbox also sends other flows; 0 otherwise. */
  readonly reserve: number;
  /** Emails sent in the last 24 hours. */
  readonly sent: number;
  /** Emails of the last 24 hours that never went out, which do not count against the cap. */
  readonly failed: number;
  /** Emails sent each day (UTC) of the last 30, oldest first; `day` is `YYYY-MM-DD`. */
  readonly days: readonly { readonly day: string; readonly sent: number }[];
}

/** `GET /api/mod/emails`. */
export interface ModEmails {
  readonly plan: MailPlan;
  readonly mailboxes: readonly ModMailbox[];
}
