// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PlayerLook } from './looks.ts';

export interface UserRef {
  readonly id: string;
  readonly name: string;
  /** A deleted account, kept in what it was part of (an Arena's standings) without anything that names it. */
  readonly deleted?: true;
}

/**
 * The name a deleted account leaves in its games and Arenas, which the site shows as "Deleted account" in each language.
 * It cannot be a username (they have no spaces), so it never stands for a real player.
 */
export const DELETED_NAME = 'Deleted account';

/** A deleted account in an Arena: `key` is random, the same in all its rows, and says nothing about the account. */
export const deletedRef = (key: string): UserRef => ({ id: `deleted:${key}`, name: DELETED_NAME, deleted: true });

export interface Opponent {
  readonly name: string;
  readonly user: UserRef | null;
  readonly rating: number | null;
  /** The rating is still provisional (shown with a ?). */
  readonly provisional: boolean;
  /** Their emblem and title; `null` without an account. */
  readonly look: PlayerLook | null;
}
