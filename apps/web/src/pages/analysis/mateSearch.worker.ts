// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, parseFen } from '@ligungi/engine';
import { onPageMessage } from '../../core/worker.ts';
import { findMate } from './mateSearch.ts';

/** What the worker is asked: a position (FEN), or a position and how many moves deep to look. */
export type MateRequest = string | { readonly fen: string; readonly depth: number };

/** Looks for a mate in the position of the one message it gets: the page ends the worker when the position changes. */
onPageMessage<MateRequest>((request) => {
  const mate = typeof request === 'string' ? findMate(parseFen(request)) : findMate(parseFen(request.fen), request.depth);
  self.postMessage(mate && { moves: mate.moves, line: mate.line.map(moveToString) });
});
