// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS } from '@ligungi/protocol';
import type { Db } from './db.ts';
import type { Users } from './users.ts';

/** Six months, the time Brazil's ECA Digital (Lei 15.211/2025, art. 27) has such records kept. */
const HOLD_DAYS = 184;
const MAX_HOLD_DAYS = 400;

interface HoldRow {
  game_id: string;
  record: string;
  created_at: number;
  until_at: number;
}

interface HeldMessage {
  readonly at: string;
  readonly by: string;
  readonly byId: string;
  readonly text: string | null;
  readonly phrase: string | null;
}

/** What is kept of a chat with signs of a crime against a child, as the authorities need it. All times are UTC. */
interface HeldChat {
  readonly game: Readonly<Record<string, unknown>>;
  readonly heldAt: string;
  readonly players: readonly unknown[];
  readonly chat: readonly HeldMessage[];
  readonly reports: readonly { readonly details: string }[];
  /** Other games of the same two players that still have messages. */
  readonly otherGames: readonly string[];
  /** When the messages were removed from the record, once the authorities had them. */
  readonly redactedAt?: string;
}

const iso = (at: number): string => new Date(at).toISOString();

/**
 * Chats set apart because they show signs of abuse, grooming or kidnapping of a child. The record is a copy of its own:
 * the messages leave the game at once, for both players and the moderators, and deleting an account or the sweep of old
 * messages does not touch it. Only the server command reads it, and nothing on the site says it exists.
 */
export class ChatHolds {
  readonly #db: Db;
  readonly #users: Users;
  readonly #now: () => number;

  constructor(db: Db, users: Users, now: () => number) {
    this.#db = db;
    this.#users = users;
    this.#now = now;
  }

  find(gameId: string): { readonly until: number; readonly record: string } | null {
    const row = this.#db.prepare('select * from chat_holds where game_id = ?').get(gameId) as unknown as HoldRow | undefined;
    return row ? { until: row.until_at, record: row.record } : null;
  }

  list(): { readonly gameId: string; readonly heldAt: number; readonly until: number }[] {
    const rows = this.#db.prepare('select * from chat_holds order by created_at').all() as unknown as HoldRow[];
    return rows.map((row) => ({ gameId: row.game_id, heldAt: row.created_at, until: row.until_at }));
  }

  /** `false` when the game has no messages. */
  hold(gameId: string, days: number): boolean {
    const now = this.#now();
    this.#db.exec('begin immediate');
    try {
      const record = this.#record(gameId, now);
      if (record) {
        this.#db
          .prepare('insert into chat_holds (game_id, record, created_at, until_at) values (?, ?, ?, ?)')
          .run(gameId, JSON.stringify(record, null, 2), now, now + days * DAY_MS);
        this.#db.prepare('delete from chat_lines where game_id = ?').run(gameId);
      }
      this.#db.exec('commit');
      return record !== null;
    } catch (error) {
      this.#db.exec('rollback');
      throw error;
    }
  }

  /** Takes what the players wrote out of the record, and keeps the rest: what the law asks for once the authorities have the report. */
  redact(gameId: string): boolean {
    const held = this.find(gameId);
    if (!held) return false;
    const record = JSON.parse(held.record) as HeldChat;
    const redacted: HeldChat = {
      ...record,
      chat: record.chat.map((message) => ({ ...message, text: null })),
      reports: record.reports.map((report) => ({ ...report, details: '' })),
      redactedAt: iso(this.#now()),
    };
    this.#db.prepare('update chat_holds set record = ? where game_id = ?').run(JSON.stringify(redacted, null, 2), gameId);
    return true;
  }

  release(gameId: string): boolean {
    return this.#db.prepare('delete from chat_holds where game_id = ?').run(gameId).changes > 0;
  }

  #record(gameId: string, now: number): HeldChat | null {
    const game = this.#db
      .prepare('select id, mode, rated, status, reason, created_at, ended_at, white_user, white_name, black_user, black_name from games where id = ?')
      .get(gameId) as
      | {
          id: string;
          mode: string;
          rated: number;
          status: string;
          reason: string | null;
          created_at: number;
          ended_at: number | null;
          white_user: string | null;
          white_name: string;
          black_user: string | null;
          black_name: string;
        }
      | undefined;
    const lines = this.#db
      .prepare(
        `select chat_lines.user_id, users.username, chat_lines.text, chat_lines.phrase, chat_lines.created_at
         from chat_lines join users on users.id = chat_lines.user_id where chat_lines.game_id = ? order by chat_lines.id`,
      )
      .all(gameId) as Array<{ user_id: string; username: string; text: string | null; phrase: string | null; created_at: number }>;
    if (!game || lines.length === 0) return null;
    const reports = this.#db
      .prepare(
        `select reports.id, reports.created_at, reporter.username as reporter, target.username as target, reports.reason, reports.details
         from reports join users reporter on reporter.id = reports.reporter_id join users target on target.id = reports.target_id
         where reports.game_id = ? order by reports.created_at`,
      )
      .all(gameId) as Array<{ id: string; created_at: number; reporter: string; target: string; reason: string; details: string }>;
    const others = this.#db
      .prepare(
        `select id from games where id <> ? and id in (select game_id from chat_lines)
         and ((white_user = ? and black_user = ?) or (white_user = ? and black_user = ?)) order by created_at`,
      )
      .all(gameId, game.white_user, game.black_user, game.black_user, game.white_user) as Array<{ id: string }>;
    return {
      game: {
        id: game.id,
        mode: game.mode,
        rated: game.rated === 1,
        status: game.status,
        reason: game.reason,
        startedAt: iso(game.created_at),
        endedAt: game.ended_at === null ? null : iso(game.ended_at),
      },
      heldAt: iso(now),
      players: [this.#player('white', game.white_user, game.white_name), this.#player('black', game.black_user, game.black_name)],
      chat: lines.map((line) => ({ at: iso(line.created_at), by: line.username, byId: line.user_id, text: line.text, phrase: line.phrase })),
      reports: reports.map(({ created_at, ...report }) => ({ ...report, createdAt: iso(created_at) })),
      otherGames: others.map((other) => other.id),
    };
  }

  #player(color: 'white' | 'black', userId: string | null, name: string): unknown {
    const user = userId ? this.#users.findById(userId) : undefined;
    if (!user) return { color, name, account: null };
    const sessions = this.#db.prepare('select created_at, seen_at, user_agent from sessions where user_id = ? order by created_at').all(user.id) as Array<{
      created_at: number;
      seen_at: number;
      user_agent: string | null;
    }>;
    const discord = this.#db.prepare('select discord_id, discord_name from discord_links where user_id = ?').get(user.id) as
      { discord_id: string; discord_name: string } | undefined;
    return {
      color,
      name,
      account: {
        id: user.id,
        username: user.name,
        createdAt: iso(user.createdAt),
        profile: this.#users.details(user.id),
        discord: discord ? { id: discord.discord_id, name: discord.discord_name } : null,
        sessions: sessions.map((session) => ({ signedInAt: iso(session.created_at), seenAt: iso(session.seen_at), browser: session.user_agent })),
      },
    };
  }
}

/**
 * The server command that sets a chat apart (`node src/cli.ts chat hold <game>`). It prints the record, which is
 * sensitive: send the output straight to a program that encrypts it. Returns what to print and the exit code.
 */
export const chatCommand = (holds: ChatHolds, args: readonly string[]): { readonly code: number; readonly output: string } => {
  const [, verb, gameId, days] = args;
  if (verb === 'list' && !gameId) {
    const held = holds.list();
    return {
      code: 0,
      output: held.length ? held.map((hold) => `${hold.gameId} held ${iso(hold.heldAt)} until ${iso(hold.until)}`).join('\n') : 'no chats held',
    };
  }
  const length = days === undefined ? HOLD_DAYS : Number(days);
  const valid = verb === 'hold' ? Number.isInteger(length) && length >= 1 && length <= MAX_HOLD_DAYS : days === undefined;
  if (!gameId || !valid || !['hold', 'show', 'redact', 'release'].includes(verb ?? '')) {
    return { code: 2, output: `usage: chat hold <game> [days, 1 to ${MAX_HOLD_DAYS}, ${HOLD_DAYS} by default] | chat show|redact|release <game> | chat list` };
  }
  const held = holds.find(gameId);
  if (verb === 'hold') {
    if (held) return { code: 1, output: `already held until ${iso(held.until)}` };
    if (!holds.hold(gameId, length)) return { code: 1, output: `no messages in game ${gameId}` };
    return { code: 0, output: holds.find(gameId)!.record };
  }
  if (!held) return { code: 1, output: `no chat held for game ${gameId}` };
  if (verb === 'show') return { code: 0, output: held.record };
  if (verb === 'redact') holds.redact(gameId);
  else holds.release(gameId);
  return { code: 0, output: verb === 'redact' ? `messages removed from the record of ${gameId}` : `record of ${gameId} deleted` };
};
