// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Apart from `bridge.ts`, which needs Komugi's own rules: the game page asks this one, and downloads no engine for it.

import type { Position } from '@ligungi/engine';

/** Advanced, White first, rulebook draft and betrayal: what Komugi's history replay and draft protocol assume. */
export type KomugiPosition = Position & {
  readonly mode: 'advanced';
  readonly firstPlayer: 'white';
  readonly freeDraft: false;
  readonly doneWithLast: false;
  readonly fullDraft: false;
  readonly afterDraft: 'first';
  readonly partialBetrayal: false;
};

export const komugiPlays = (position: Position): position is KomugiPosition =>
  position.mode === 'advanced' &&
  position.firstPlayer === 'white' &&
  !position.freeDraft &&
  !position.doneWithLast &&
  !position.fullDraft &&
  position.afterDraft === 'first' &&
  !position.partialBetrayal;
