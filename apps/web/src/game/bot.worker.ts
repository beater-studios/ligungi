// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { chooseMove, type BotLevel } from '@ligungi/bot';
import { moveToString, parseFen } from '@ligungi/engine';
import { onPageMessage } from '../core/worker.ts';

interface Request {
  readonly id: number;
  readonly fen: string;
  readonly level: BotLevel;
  /** Repetition keys of the earlier positions of the game. */
  readonly history: readonly string[];
}

onPageMessage<Request>(({ id, fen, level, history }) => {
  const move = chooseMove(parseFen(fen), level, { history });
  self.postMessage({ id, move: moveToString(move) });
});
