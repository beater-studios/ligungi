// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameSummary } from './games.ts';
import type { ChallengePolicy } from './lobby.ts';
import type { FollowPolicy } from './notices.ts';
import type { PuzzleRatingView } from './puzzles.ts';
import type { UserRef } from './users.ts';
import type { WrappedInvite } from './wrapped.ts';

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

const HOUR_MS = 3_600_000;

/**
 * The age of someone born on `birthDate` when neither knows the other's time zone: the one they have reached everywhere
 * on the planet, and the most it may be, where the day comes first. `null` as in `ageOn`.
 */
export const ageAnywhere = (birthDate: string, now: number): { readonly surely: number; readonly atMost: number } | null => {
  const dayAt = (offsetHours: number) => new Date(now + offsetHours * HOUR_MS).toISOString().slice(0, 10);
  const surely = ageOn(birthDate, dayAt(-12));
  const atMost = ageOn(birthDate, dayAt(14));
  return surely === null || atMost === null ? null : { surely, atMost };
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

/**
 * From this moment (2027-02-01 00:00 UTC) an account without a confirmed email may only add and confirm one, sign out,
 * download its data and delete itself; the server refuses everything else. Accounts created since emails were asked at
 * signup are held to it from the start.
 */
export const EMAIL_REQUIRED_FROM = Date.UTC(2027, 1, 1);

/** The longest address SMTP carries (RFC 5321: 64 for the local part, 254 in all). */
export const EMAIL_MAX_LENGTH = 254;

/** How two addresses are compared: one account per address, whatever the case or the spaces around it. */
export const normalizeEmail = (value: string): string => value.trim().toLowerCase();

const EMAIL_LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const EMAIL_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/**
 * A plain ASCII address (`local@domain.tld`), already trimmed: a dot-atom local part of up to 64 characters and a domain
 * of at least two labels whose last one has letters only. No quoted local parts, IP literals or international
 * addresses, which the server's mail client does not send.
 */
export const isValidEmail = (value: string): boolean => {
  if (value.length > EMAIL_MAX_LENGTH) return false;
  const at = value.lastIndexOf('@');
  if (at <= 0) return false;
  const local = value.slice(0, at);
  const labels = value.slice(at + 1).split('.');
  return (
    local.length <= 64 &&
    EMAIL_LOCAL.test(local) &&
    labels.length >= 2 &&
    labels.every((label) => EMAIL_LABEL.test(label)) &&
    /^[A-Za-z]{2,63}$/.test(labels[labels.length - 1]!)
  );
};

/** The account's email as its owner sees it, at `/api/me` and in the account settings. */
export interface AccountEmail {
  /** The address in use: the confirmed one, or the one waiting for its first confirmation; `null` before one is added. */
  readonly address: string | null;
  readonly verified: boolean;
  /** A new address waiting for confirmation, while the confirmed one above stays in use. */
  readonly pending: string | null;
  /** When the account must have a confirmed email: `EMAIL_REQUIRED_FROM`, or its creation for newer accounts. */
  readonly requiredFrom: number;
  /** Nothing but the email, signing out, the data download and deleting the account is allowed until it is confirmed. */
  readonly restricted: boolean;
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
  /** The signed-in account's email; `null` without an account. */
  readonly email: AccountEmail | null;
  /** The year in review, while the site points to it; `null` at other times and without an account. */
  readonly wrapped: WrappedInvite | null;
  /** The server's clock, which the page counts by: the device's own may be off. */
  readonly now: number;
}
