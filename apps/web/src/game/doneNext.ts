// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Move, Position } from '@ligungi/engine';

/** In a draft where done comes with the last placement (`Position.doneWithLast`), each placement exists twice. */
export const declaresWithPlacement = (position: Position): boolean => position.phase === 'draft' && position.doneWithLast;

/**
 * The moves the board and typed moves offer: in such a draft, the placements that declare done when the player has
 * asked for it ("done with the next piece"), the others otherwise, so a square never offers the same placement twice.
 */
export const placementsFor = (position: Position, moves: readonly Move[], armed: boolean): Move[] =>
  declaresWithPlacement(position) ? moves.filter((move) => move.kind !== 'drop' || Boolean(move.done) === armed) : [...moves];

/** Whether the player may ask for their next placement to declare done. */
export const canDeclareWithPlacement = (position: Position, moves: readonly Move[]): boolean =>
  declaresWithPlacement(position) && moves.some((move) => move.kind === 'drop' && move.done);
