// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PlayerLook } from './looks.ts';

export interface UserRef {
  readonly id: string;
  readonly name: string;
}

export interface Opponent {
  readonly name: string;
  readonly user: UserRef | null;
  readonly rating: number | null;
  /** The rating is still provisional (shown with a ?). */
  readonly provisional: boolean;
  /** Their emblem and title; `null` without an account. */
  readonly look: PlayerLook | null;
}
