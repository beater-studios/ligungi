// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, parseFen } from '@ligungi/engine';
import { findMate } from './mateSearch.ts';

/** Looks for a mate in the position of the one message it gets: the page ends the worker when the position changes. */
self.onmessage = (event: MessageEvent<string>) => {
  const mate = findMate(parseFen(event.data));
  self.postMessage(mate && { moves: mate.moves, line: mate.line.map(moveToString) });
};
