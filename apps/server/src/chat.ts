// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite, type Color } from '@ligungi/engine';
import {
  CHAT_ACCOUNT_AGE_MS,
  CHAT_KEPT_MS,
  CHAT_LINES_MAX,
  CHAT_OPEN_AFTER_END_MS,
  toChatPhrase,
  type ChatAccess,
  type ChatLine,
  type ChatPhrase,
  type ChatView,
} from '@ligungi/protocol';
import type { Db } from './db.ts';
import type { Moderation } from './moderation.ts';
import type { GameRoom } from './room.ts';
import type { Users } from './users.ts';

/**
 * Messages kept per game, the newest: many times what the players see (`CHAT_LINES_MAX`), for a correspondence game that
 * goes on for weeks. A game with an open report keeps them all until it is closed.
 */
export const CHAT_KEPT_LINES = 1000;

interface LineRow {
  id: number;
  user_id: string;
  text: string | null;
  phrase: string | null;
  created_at: number;
}

/** The messages no open report holds. */
const UNREPORTED = `not exists (
  select 1 from reports where reports.game_id = chat_lines.game_id and reports.chat = 1 and reports.status = 'open')`;

type ChatRoom = Pick<GameRoom, 'id' | 'seats' | 'status' | 'endedAt'>;

/**
 * The chat between the two players of a game, both with an account. Spectators never receive it, and a moderator only
 * reads it attached to an open report (`Moderation.report`).
 */
export class Chats {
  readonly #db: Db;
  readonly #users: Users;
  readonly #moderation: Moderation;
  readonly #now: () => number;

  constructor(db: Db, users: Users, moderation: Moderation, now: () => number) {
    this.#db = db;
    this.#users = users;
    this.#moderation = moderation;
    this.#now = now;
  }

  /** The color `userId` plays in a game that has a chat, or `null`: a spectator, or a game with a player without an account. */
  colorOf(room: ChatRoom, userId: string | null): Color | null {
    const { white, black } = room.seats;
    if (!userId || !white.userId || !black.userId || white.userId === black.userId) return null;
    return white.userId === userId ? 'white' : black.userId === userId ? 'black' : null;
  }

  /** Milliseconds the chat of a finished game stays open; `null` while the game goes on. */
  #closesIn(room: ChatRoom): number | null {
    return room.status === 'started' ? null : Math.max(0, (room.endedAt ?? 0) + CHAT_OPEN_AFTER_END_MS - this.#now());
  }

  /** When the account starts writing freely; `null` once it does. */
  #freeAt(userId: string): number | null {
    const at = (this.#users.findById(userId)?.createdAt ?? this.#now()) + CHAT_ACCOUNT_AGE_MS;
    return at > this.#now() ? at : null;
  }

  access(room: ChatRoom, color: Color): ChatAccess {
    const userId = room.seats[color].userId!;
    const opponentId = room.seats[opposite(color)].userId!;
    if (!this.#users.social.chatEnabled(userId)) return 'off';
    if (this.#isMuted(room.id, userId)) return 'muted';
    if (this.#closesIn(room) === 0 || this.#isHeld(room.id) || this.#users.social.isBlocked(userId, opponentId)) return 'closed';
    if (this.#moderation.chatSuspension(userId)) return 'suspended';
    if (!this.#users.social.chatEnabled(opponentId)) return 'opponentOff';
    if (!this.#users.ageChecked(userId)) return 'age';
    return this.#freeAt(userId) === null ? 'free' : 'phrases';
  }

  view(room: ChatRoom, color: Color): ChatView {
    const userId = room.seats[color].userId!;
    return {
      game: room.id,
      lines: this.reads(room, color) ? this.#lines(room) : [],
      access: this.access(room, color),
      freeAt: this.#freeAt(userId),
      closesIn: this.#closesIn(room) || null,
      suspension: this.#moderation.chatSuspension(userId),
    };
  }

  /** Whether a player sees the messages: not with chat off in the account, muted in the game or before passing the age check. */
  reads(room: ChatRoom, color: Color): boolean {
    const userId = room.seats[color].userId!;
    return this.#users.social.chatEnabled(userId) && this.#users.ageChecked(userId) && !this.#isMuted(room.id, userId);
  }

  add(room: ChatRoom, color: Color, message: { readonly text: string } | { readonly phrase: ChatPhrase }): ChatLine {
    const text = 'text' in message ? message.text : null;
    const phrase = 'phrase' in message ? message.phrase : null;
    const at = this.#now();
    const { lastInsertRowid } = this.#db
      .prepare('insert into chat_lines (game_id, user_id, text, phrase, created_at) values (?, ?, ?, ?, ?)')
      .run(room.id, room.seats[color].userId, text, phrase, at);
    this.#db
      .prepare(
        `delete from chat_lines where game_id = ?1 and id <= (select id from chat_lines where game_id = ?1 order by id desc limit 1 offset ?2) and ${UNREPORTED}`,
      )
      .run(room.id, CHAT_KEPT_LINES);
    return { id: Number(lastInsertRowid), by: color, text, phrase, at };
  }

  #lines(room: ChatRoom): ChatLine[] {
    const rows = this.#db
      .prepare('select id, user_id, text, phrase, created_at from chat_lines where game_id = ? order by id desc limit ?')
      .all(room.id, CHAT_LINES_MAX) as unknown as LineRow[];
    return rows.reverse().map((row) => ({
      id: row.id,
      by: row.user_id === room.seats.white.userId ? 'white' : 'black',
      text: row.text,
      phrase: toChatPhrase(row.phrase),
      at: row.created_at,
    }));
  }

  hasLines(gameId: string): boolean {
    return Boolean(this.#db.prepare('select 1 from chat_lines where game_id = ? limit 1').get(gameId));
  }

  #isMuted(gameId: string, userId: string): boolean {
    return Boolean(this.#db.prepare('select 1 from chat_mutes where game_id = ? and user_id = ?').get(gameId, userId));
  }

  /** Set apart for the authorities (`ChatHolds`): to the players it looks like any closed chat without messages. */
  #isHeld(gameId: string): boolean {
    return Boolean(this.#db.prepare('select 1 from chat_holds where game_id = ?').get(gameId));
  }

  mute(gameId: string, userId: string, muted: boolean): void {
    this.#db
      .prepare(muted ? 'insert or ignore into chat_mutes (game_id, user_id) values (?, ?)' : 'delete from chat_mutes where game_id = ? and user_id = ?')
      .run(gameId, userId);
  }

  /** The messages a player wrote, for the data export. */
  exportFor(userId: string): { readonly gameId: string; readonly text: string | null; readonly phrase: string | null; readonly at: number }[] {
    const rows = this.#db.prepare('select game_id, text, phrase, created_at from chat_lines where user_id = ? order by id').all(userId) as Array<{
      game_id: string;
      text: string | null;
      phrase: string | null;
      created_at: number;
    }>;
    return rows.map((row) => ({ gameId: row.game_id, text: row.text, phrase: row.phrase, at: row.created_at }));
  }

  /** The games whose chat the player muted, for the data export. */
  mutedBy(userId: string): string[] {
    const rows = this.#db.prepare('select game_id from chat_mutes where user_id = ? order by game_id').all(userId) as Array<{ game_id: string }>;
    return rows.map((row) => row.game_id);
  }

  /**
   * Deletes the messages past their time, except those an open report holds, the mutes of games that are over without any
   * left, and the chats set apart whose time is up.
   */
  sweep(): void {
    this.#db.prepare('delete from chat_holds where until_at <= ?').run(this.#now());
    this.#db.prepare(`delete from chat_lines where created_at <= ? and ${UNREPORTED}`).run(this.#now() - CHAT_KEPT_MS);
    this.#db.exec(
      `delete from chat_mutes where game_id not in (select id from games where status = 'started')
         and game_id not in (select game_id from chat_lines)`,
    );
  }
}
