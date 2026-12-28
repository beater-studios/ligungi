// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PuzzleInfo } from '@ligungi/content';
import type { Messages } from '../i18n/index.ts';

/**
 * The task of a puzzle, with its mode first: the mode decides how high towers go and whether the Marshal stacks, so a
 * player must know it before the first move, not after.
 */
export const puzzleTask = (t: Messages, info: PuzzleInfo): string => t.puzzles.taskInMode(t.modes[info.mode], puzzleGoal(t, info));

/** The task without its mode, for the side card, whose heading already names the mode. */
export const puzzleGoal = (t: Messages, { kind, color, moves }: Pick<PuzzleInfo, 'kind' | 'color' | 'moves'>): string => {
  if (kind === 'mate') return t.puzzles.taskMate(color, moves);
  return kind === 'defense' ? t.puzzles.taskDefense(color) : t.puzzles.taskMaterial(color);
};
