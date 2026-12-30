// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameSummary } from '@ligungi/protocol';
import { serverNow } from '../core/serverClock.ts';

/** A game with the moment its time runs out: `deadlineIn` was right only when the server said it. */
export type TimedGame = GameSummary & { readonly deadlineAt: number | null };

export const withDeadline = (game: GameSummary): TimedGame => ({ ...game, deadlineAt: game.deadlineIn === null ? null : serverNow() + game.deadlineIn });

export const timeLeftOf = (game: TimedGame, now: number): number | null => (game.deadlineAt === null ? null : Math.max(0, game.deadlineAt - now));
