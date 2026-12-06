// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Kyu and dan ranks, as in Go and shogi: a name for each 100 points of rating. 1 dan starts at `DAN_FROM`; below it the
 * kyu count up as the rating goes down (3 kyu is the rating every player starts from), down to `MAX_KYU`, and the dan
 * stop at `MAX_DAN`.
 */
export const DAN_FROM = 1800;
export const RANK_STEP = 100;
export const MAX_KYU = 15;
export const MAX_DAN = 7;

export interface Rank {
  readonly kind: 'kyu' | 'dan';
  readonly level: number;
}

/** The rank for a rating, rounded as it is shown. */
export const rankOf = (rating: number): Rank => {
  const shown = Math.round(rating);
  if (shown >= DAN_FROM) return { kind: 'dan', level: Math.min(MAX_DAN, Math.floor((shown - DAN_FROM) / RANK_STEP) + 1) };
  return { kind: 'kyu', level: Math.min(MAX_KYU, Math.ceil((DAN_FROM - shown) / RANK_STEP)) };
};

/** The rank shown beside a player: none without a rating or while it is provisional. */
export const shownRank = (rating: number | null | undefined, provisional: boolean | undefined): Rank | null =>
  rating === null || rating === undefined || provisional ? null : rankOf(rating);
