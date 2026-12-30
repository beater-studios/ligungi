// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';
import type { ErrorCode, GameSettings, ScheduledGameView, ScheduledStatus } from '@ligungi/protocol';
import { transaction, type Db } from './db.ts';
import type { DiscordLinks } from './discord.ts';
import { scheduledEmbed, seekEmbed, type PostPayload, type SeekPostState } from './matchmaking-embed.ts';

/** A player posts at most one game this often, so creating and canceling games cannot flood the channel. */
export const POST_INTERVAL_MS = 10 * 60_000;
/**
 * How long a post stays once its game is no longer open (started, closed, canceled or missed): who opens it still sees
 * what happened, then it leaves the channel, which keeps only the games one can still join.
 */
export const POST_KEPT_MS = 10 * 60_000;
/** Posts taken down at most per sweep, so a backlog stays within Discord's rate limits. */
const REMOVALS_PER_SWEEP = 5;
/** The states of a post whose game can no longer be joined; a scheduled game whose seat is taken can open again. */
const GONE = `((kind = 'seek' and state in ('started', 'closed')) or (kind = 'scheduled' and state in ('started', 'canceled', 'missed')))`;

export interface MatchmakingOptions {
  readonly now: () => number;
  /** The site's address, for the links in each post. */
  readonly origin: () => string;
  readonly rating: (userId: string, mode: Mode) => { readonly rating: number; readonly provisional: boolean };
  /** Whether a seek is still waiting for an opponent. */
  readonly seekOpen: (id: string) => boolean;
  /** Discord refused a post, which is gone as if it had not been asked: the lobby no longer shows the game as posted. */
  readonly refused: () => void;
}

interface Row {
  kind: 'seek' | 'scheduled';
  ref: string;
  user_id: string;
  payload: string;
  message_id: string | null;
  state: string;
  game_id: string | null;
  created_at: number;
  /** When the state last changed; null for a post still in its first state. */
  changed_at: number | null;
}

/**
 * The games players chose to post on Discord ("Post on Discord" in Create a game): an open, correspondence or
 * scheduled game becomes an embed in the matchmaking channel, edited as the game starts, is taken or closes, and taken
 * down `POST_KEPT_MS` after it can no longer be joined (see `sweep`). Each post is kept in `discord_posts`, so a restart
 * keeps editing it. The calls to Discord for one post run one after the other, so an edit never overtakes the post or a
 * later edit.
 */
export class MatchmakingPosts {
  readonly #db: Db;
  readonly #discord: DiscordLinks;
  readonly #options: MatchmakingOptions;
  readonly #queues = new Map<string, Promise<void>>();

  constructor(db: Db, discord: DiscordLinks, options: MatchmakingOptions) {
    this.#db = db;
    this.#discord = discord;
    this.#options = options;
  }

  /** Why a player may not post a game now, if they may not. */
  refusal(userId: string): ErrorCode | null {
    if (!this.#discord.matchmaking) return 'discordPostUnavailable';
    if (!this.#discord.postingDiscordId(userId)) return 'discordNotLinked';
    const last = this.#db.prepare('select max(created_at) as at from discord_posts where user_id = ?').get(userId) as { at: number | null };
    if (last.at !== null && this.#options.now() - last.at < POST_INTERVAL_MS) return 'discordPostTooSoon';
    return null;
  }

  postSeek(userId: string, seek: { readonly id: string; readonly settings: GameSettings }): void {
    const discordId = this.#discord.postingDiscordId(userId);
    if (!discordId) return;
    const stored = this.#options.rating(userId, seek.settings.mode);
    this.#insert('seek', seek.id, userId, { kind: 'seek', discordId, settings: seek.settings, rating: stored.rating, provisional: stored.provisional }, 'open');
  }

  postScheduled(userId: string, game: ScheduledGameView): void {
    const discordId = this.#discord.postingDiscordId(userId);
    if (!discordId) return;
    const payload: PostPayload = {
      kind: 'scheduled',
      discordId,
      settings: game.settings,
      startsAt: game.startsAt,
      rating: game.creator.rating ?? 1500,
      provisional: game.creator.provisional,
      attendance: game.creator.attendance,
    };
    this.#insert('scheduled', game.id, userId, payload, game.status);
  }

  /** A posted seek became a game. */
  seekStarted(seekId: string, gameId: string): void {
    const changed = this.#db
      .prepare(`update discord_posts set state = 'started', game_id = ?, changed_at = ? where kind = 'seek' and ref = ? and state = 'open'`)
      .run(gameId, this.#options.now(), seekId).changes;
    if (changed) this.#edit('seek', seekId);
  }

  /** Closes the posts of seeks that are gone without a game: canceled, expired, or their player left the site. */
  reconcileSeeks(): void {
    const open = this.#db.prepare(`select ref from discord_posts where kind = 'seek' and state = 'open'`).all() as unknown as { ref: string }[];
    for (const { ref } of open) {
      if (this.#options.seekOpen(ref)) continue;
      this.#db
        .prepare(`update discord_posts set state = 'closed', changed_at = ? where kind = 'seek' and ref = ? and state = 'open'`)
        .run(this.#options.now(), ref);
      this.#edit('seek', ref);
    }
  }

  /** A posted scheduled game changed: someone signed up or left, it started, or it was canceled or missed. */
  scheduledChanged(game: ScheduledGameView | null, id: string): void {
    const row = this.#row('scheduled', id);
    if (!row) return;
    const state: ScheduledStatus = game?.status ?? 'canceled';
    const gameId = game?.gameId ?? null;
    if (row.state === state && row.game_id === gameId) return;
    this.#db
      .prepare(`update discord_posts set state = ?, game_id = ?, changed_at = ? where kind = 'scheduled' and ref = ?`)
      .run(state, gameId, this.#options.now(), id);
    this.#edit('scheduled', id);
  }

  /** Whether a seek was posted. */
  postedSeek(seekId: string): boolean {
    return this.#row('seek', seekId) !== undefined;
  }

  /** Takes down a player's posts, when they delete their account or unlink Discord. */
  forgetUser(userId: string): void {
    transaction(this.#db, () => {
      const rows = this.#db.prepare('select * from discord_posts where user_id = ?').all(userId) as unknown as Row[];
      this.#db.prepare('delete from discord_posts where user_id = ?').run(userId);
      // A post Discord has not answered yet comes down when it does (`#insert`).
      for (const row of rows) if (row.message_id) this.#discord.takeDown(row.message_id);
    });
  }

  /**
   * Takes down the posts whose game could not be joined for `POST_KEPT_MS`, a few at a time; the row stays, without
   * its message, for the posting interval and the data export. A post Discord did not take down is tried again on the
   * next sweep.
   */
  sweep(): void {
    const rows = this.#db
      .prepare(
        `select kind, ref from discord_posts where message_id is not null and ${GONE} and coalesce(changed_at, created_at) <= ?
         order by coalesce(changed_at, created_at) limit ?`,
      )
      .all(this.#options.now() - POST_KEPT_MS, REMOVALS_PER_SWEEP) as unknown as Pick<Row, 'kind' | 'ref'>[];
    for (const { kind, ref } of rows) {
      const key = `${kind}:${ref}`;
      if (this.#removing.has(key)) continue;
      this.#removing.add(key);
      this.#enqueue(key, async () => {
        try {
          const row = this.#row(kind, ref);
          if (!row?.message_id) return;
          if (await this.#discord.deleteMatchmaking(row.message_id))
            this.#db.prepare('update discord_posts set message_id = null where kind = ? and ref = ? and message_id = ?').run(kind, ref, row.message_id);
        } finally {
          this.#removing.delete(key);
        }
      });
    }
  }

  readonly #removing = new Set<string>();

  /** The games a player posted, for the data export. */
  exportFor(userId: string): { readonly kind: string; readonly game: string; readonly postedAt: number }[] {
    const rows = this.#db.prepare('select kind, ref, created_at from discord_posts where user_id = ? order by created_at').all(userId) as unknown as Row[];
    return rows.map((row) => ({ kind: row.kind, game: row.ref, postedAt: row.created_at }));
  }

  /** Resolves once every call to Discord started so far is done. */
  async idle(): Promise<void> {
    while (this.#queues.size) await Promise.all([...this.#queues.values()]);
    await this.#discord.idle();
  }

  #insert(kind: Row['kind'], ref: string, userId: string, payload: PostPayload, state: string): void {
    this.#db
      .prepare('insert or replace into discord_posts (kind, ref, user_id, payload, state, created_at) values (?, ?, ?, ?, ?, ?)')
      .run(kind, ref, userId, JSON.stringify(payload), state, this.#options.now());
    this.#enqueue(`${kind}:${ref}`, async () => {
      const row = this.#row(kind, ref);
      if (!row) return;
      const messageId = await this.#discord.postMatchmaking(this.#embed(row));
      if (!messageId) {
        if (this.#db.prepare('delete from discord_posts where kind = ? and ref = ?').run(kind, ref).changes) this.#options.refused();
        return;
      }
      // The player left while Discord answered.
      if (!this.#row(kind, ref)) return this.#discord.takeDown(messageId);
      this.#db.prepare('update discord_posts set message_id = ? where kind = ? and ref = ?').run(messageId, kind, ref);
      // The game may have moved on while Discord answered: the post shows it as it is now.
      const now = this.#row(kind, ref);
      if (now && now.state !== row.state) await this.#discord.editMatchmaking(messageId, this.#embed(now));
    });
  }

  #edit(kind: Row['kind'], ref: string): void {
    this.#enqueue(`${kind}:${ref}`, async () => {
      const row = this.#row(kind, ref);
      if (row?.message_id) await this.#discord.editMatchmaking(row.message_id, this.#embed(row));
    });
  }

  #embed(row: Row): unknown {
    const payload = JSON.parse(row.payload) as PostPayload;
    const origin = this.#options.origin();
    return row.kind === 'seek'
      ? seekEmbed(payload, row.state as SeekPostState, row.game_id, row.ref, row.created_at, origin)
      : scheduledEmbed(payload, row.state as ScheduledStatus, row.game_id, row.ref, row.created_at, origin);
  }

  #row(kind: Row['kind'], ref: string): Row | undefined {
    return this.#db.prepare('select * from discord_posts where kind = ? and ref = ?').get(kind, ref) as Row | undefined;
  }

  #enqueue(key: string, task: () => Promise<void>): void {
    const run = (this.#queues.get(key) ?? Promise.resolve()).then(task).catch((error: unknown) => console.error('matchmaking post failed', error));
    this.#queues.set(key, run);
    void run.finally(() => {
      if (this.#queues.get(key) === run) this.#queues.delete(key);
    });
  }
}
