// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color } from '@ligungi/engine';
import type { ErrorCode } from './errors.ts';
import { DAY_MS } from './time.ts';

/** A chat message holds up to this many characters. */
export const CHAT_TEXT_MAX = 140;
/**
 * The youngest player the chat is for, above `MIN_ACCOUNT_AGE`: Brazil's ECA Digital (Lei 15.211/2025, art. 21) has games
 * limit messages to and from minors to what a parent agreed to, and the site has no parental consent.
 */
export const CHAT_MIN_AGE = 18;
/** An account younger than this reads the chat and answers with the ready-made phrases only. */
export const CHAT_ACCOUNT_AGE_MS = 7 * DAY_MS;
/** The chat stays open for this long after the game ends. */
export const CHAT_OPEN_AFTER_END_MS = 10 * 60_000;
/** Messages are deleted after this long, unless an open report holds them (then when it is closed). */
export const CHAT_KEPT_MS = 30 * DAY_MS;
/** How many of a game's latest messages are sent to its players, and to the moderators with a report. */
export const CHAT_LINES_MAX = 200;

/** Ready-made phrases, shown to each reader in their own language. */
export const CHAT_PHRASES = ['goodLuck', 'newHere', 'goodGame', 'thanks'] as const;
export type ChatPhrase = (typeof CHAT_PHRASES)[number];

export interface ChatLine {
  readonly id: number;
  readonly by: Color;
  /** What the player wrote; `null` for a ready-made phrase. */
  readonly text: string | null;
  readonly phrase: ChatPhrase | null;
  readonly at: number;
}

/**
 * What the viewer may do in the chat: write (`free`), use only the ready-made phrases (`phrases`), only read, because
 * the game ended a while ago or one player blocked the other (`closed`), a moderator took their chat away (`suspended`)
 * or the opponent does not use the chat (`opponentOff`), or not even read, because the viewer turned the chat off in
 * their account (`off`) or in this game (`muted`), or still has to show they are `CHAT_MIN_AGE` or older (`age`).
 */
export type ChatAccess = 'free' | 'phrases' | 'closed' | 'off' | 'muted' | 'suspended' | 'opponentOff' | 'age';

/** The error a message is refused with under each kind of access that does not allow it. */
export const CHAT_REFUSALS = {
  phrases: 'chatPhrasesOnly',
  closed: 'chatClosed',
  off: 'chatOff',
  muted: 'chatOff',
  suspended: 'chatSuspended',
  opponentOff: 'chatOpponentOff',
  age: 'ageCheckRequired',
} as const satisfies Record<Exclude<ChatAccess, 'free'>, ErrorCode>;

/** A moderator took away the player's chat; `until` is `null` for good. */
export interface ChatSuspension {
  readonly until: number | null;
  readonly reason: string;
}

/** A game's chat as one of its players sees it. Nobody else receives it. */
export interface ChatView {
  readonly game: string;
  /** The latest messages, oldest first; empty while the viewer has the chat off or muted, or has not passed the age check. */
  readonly lines: readonly ChatLine[];
  readonly access: ChatAccess;
  /** When a young account starts writing freely (epoch ms); `null` once it does. */
  readonly freeAt: number | null;
  /** Milliseconds until the chat closes, once the game is over and while it is still open. */
  readonly closesIn: number | null;
  readonly suspension: ChatSuspension | null;
}

/** A message attached to a report, for the moderators. */
export interface ReportChatLine {
  readonly author: string;
  readonly text: string | null;
  readonly phrase: ChatPhrase | null;
  readonly at: number;
}

// Invisible characters that reorder or hide text: zero-width ones, direction marks and overrides. The zero-width joiner
// (U+200D) and non-joiner stay, since emoji and some scripts need them.
const INVISIBLE = /[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/** The text as it is stored: one line, without control or invisible characters. `null` when empty or too long. */
export const parseChatText = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > CHAT_TEXT_MAX) return null;
  const text = value
    .replace(INVISIBLE, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
  return /[^\s\u200C\u200D]/.test(text) ? text : null;
};

export const toChatPhrase = (value: unknown): ChatPhrase | null => CHAT_PHRASES.find((phrase) => phrase === value) ?? null;
