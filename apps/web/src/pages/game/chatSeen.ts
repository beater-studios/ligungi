// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { localJson } from '../../syncedProgress.ts';

const store = localJson('ligungi.chatSeen');
/** Games remembered, the latest: more than anyone has going on at once, correspondence included. */
const GAMES_KEPT = 50;

const entries = (): [string, number][] => {
  const value = store.read();
  return Array.isArray(value)
    ? value.filter((entry): entry is [string, number] => Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number')
    : [];
};

/** The last message of a game's chat this browser showed (its id), so a page opened later knows what is new; 0 before any. */
export const readChatSeen = (game: string): number => entries().find(([id]) => id === game)?.[1] ?? 0;

export const writeChatSeen = (game: string, line: number): void => store.write([[game, line], ...entries().filter(([id]) => id !== game)].slice(0, GAMES_KEPT));
