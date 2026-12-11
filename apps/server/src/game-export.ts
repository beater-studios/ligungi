// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { formatGameRecord, initialPosition, recordResult, type Color } from '@ligungi/engine';
import { formatTimeControl } from '@ligungi/protocol';
import type { GameRoom } from './room.ts';

const date = (ms: number) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '.');

/** The export format of `formatGameRecord`, with the game's details as tag pairs. */
export const exportGame = (room: GameRoom, site: string): string => {
  const outcome = room.outcome;
  const result = recordResult(outcome, room.status === 'aborted');
  const seat = (color: Color) => room.seats[color];
  const rating = (color: Color): (readonly [string, string])[] => {
    const value = seat(color).rating;
    return value ? [[`${color === 'white' ? 'White' : 'Black'}Rating`, String(value)]] : [];
  };
  return formatGameRecord({
    start: initialPosition(room.mode, room.firstPlayer, { freeDraft: room.freeDraft, doneWithLast: room.doneWithLast }),
    moves: room.game.moves,
    result,
    tags: [
      ['Site', `${site}/${room.id}`],
      ['Date', date(room.createdAt)],
      ['Mode', room.mode],
      ['White', seat('white').name],
      ['Black', seat('black').name],
      ...rating('white'),
      ...rating('black'),
      ['FirstPlayer', room.firstPlayer],
      ...(room.freeDraft ? [['Draft', 'free'] as const] : []),
      ...(room.doneWithLast ? [['Done', 'last'] as const] : []),
      ['TimeControl', formatTimeControl(room.timeControl)],
      ['Rated', room.rated ? 'yes' : 'no'],
      ['Result', result],
      ['Termination', outcome?.reason ?? room.status],
    ],
  });
};
