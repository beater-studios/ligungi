// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameSummary } from './games.ts';
import type { ChallengePolicy } from './lobby.ts';
import type { FollowPolicy } from './notices.ts';
import type { PuzzleRatingView } from './puzzles.ts';
import type { UserRef } from './users.ts';

/**
 * The youngest age to create an account. Younger players play as guests, with no account and no profile: the ECA Digital
 * (Lei 15.211/2025) asks accounts of players up to 16 to be linked to a guardian's, which the site does not offer.
 */
export const MIN_ACCOUNT_AGE = 16;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whole years from `birthDate` to `today`, both `YYYY-MM-DD`; `null` for a date that does not exist or is not in the past. */
export const ageOn = (birthDate: string, today: string): number | null => {
  const born = ISO_DATE.exec(birthDate);
  const now = ISO_DATE.exec(today);
  if (!born || !now || birthDate >= today) return null;
  const [year, month, day] = [Number(born[1]), Number(born[2]), Number(born[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const [thisYear, thisMonth, thisDay] = [Number(now[1]), Number(now[2]), Number(now[3])];
  return thisYear - year - (thisMonth < month || (thisMonth === month && thisDay < day) ? 1 : 0);
};

/** The account's settings kept on the server, under Privacy on the account page. */
export interface AccountSettings {
  readonly challengePolicy: ChallengePolicy;
  readonly followPolicy: FollowPolicy;
  /** Whether the player uses the chat of their games. */
  readonly chat: boolean;
  /** Whether the player chose to be on the puzzle ranking. */
  readonly puzzleRanking: boolean;
}

/** A signed-in session listed on the account page; `id` is a public handle, not the session secret. */
export interface SessionView {
  readonly id: string;
  readonly current: boolean;
  readonly createdAt: number;
  readonly seenAt: number;
  readonly userAgent: string | null;
}

/** Two-factor authentication as the account page shows it. */
export interface TwoFactorView {
  readonly enabled: boolean;
  readonly recoveryCodesLeft: number;
}

/** What the authenticator app needs: the secret in base32, also as the otpauth link the QR code carries. */
export interface TwoFactorSetup {
  readonly secret: string;
  readonly uri: string;
}

export interface Me {
  readonly user: UserRef | null;
  readonly playing: readonly GameSummary[];
  /** The signed-in user moderates the site (see the moderation routes). */
  readonly moderator: boolean;
  /** The signed-in user's puzzle rating, for the home page's training card; `null` without an account. */
  readonly puzzleRating: PuzzleRatingView | null;
  /** The site may dress up for the holidays when their dates come. The moderators can turn it off without a deploy. */
  readonly holidays: boolean;
}
