// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Db } from './db.ts';

const MINUTE = 60_000;
const FIRST_WAIT_MS = MINUTE;
const MAX_WAIT_MS = 6 * 60 * MINUTE;
/** How long Discord is asked to take something down before it is given up, as the privacy page says. */
export const CLEANUP_KEPT_MS = 7 * 24 * 60 * MINUTE;
/** Retried at most per sweep, so a backlog stays within Discord's rate limits. */
const PER_SWEEP = 5;

/** The steps that undo a link: the bot's roles, the Linked Roles connection and the grant itself. */
export type LinkStep = 'roles' | 'connection' | 'grant';

export type Cleanup =
  /** An account no longer linked, with its tokens still sealed and the steps left to do. */
  | {
      readonly kind: 'link';
      readonly discordId: string;
      readonly accessToken: string;
      readonly refreshToken: string;
      readonly expiresAt: number;
      readonly steps: readonly LinkStep[];
    }
  /** A post in the matchmaking channel. */
  | { readonly kind: 'post'; readonly messageId: string };

/**
 * What Discord still has to take down after an account is unlinked or deleted. Each one is written with the change that
 * asks for it, so neither a restart nor Discord being out of reach loses it, and tried until Discord confirms, waiting
 * longer each time.
 */
export class DiscordCleanups {
  readonly #db: Db;
  readonly #now: () => number;
  /** Does what it can and returns what is left, or null once nothing is. `save` keeps progress made along the way. */
  readonly #work: (cleanup: Cleanup, save: (cleanup: Cleanup) => void) => Promise<Cleanup | null>;
  readonly #running = new Set<number>();

  constructor(db: Db, now: () => number, work: (cleanup: Cleanup, save: (cleanup: Cleanup) => void) => Promise<Cleanup | null>) {
    this.#db = db;
    this.#now = now;
    this.#work = work;
  }

  /** Stores a clean-up, in the caller's transaction when there is one; `run` with its id does it. */
  add(cleanup: Cleanup): number {
    const now = this.#now();
    const { kind, ...payload } = cleanup;
    return Number(
      this.#db.prepare('insert into discord_cleanups (kind, payload, next_at, created_at) values (?, ?, ?, ?)').run(kind, JSON.stringify(payload), now, now)
        .lastInsertRowid,
    );
  }

  /** Those whose time to be tried came; the ones too old are given up. */
  due(): number[] {
    const now = this.#now();
    const given = this.#db.prepare('delete from discord_cleanups where created_at <= ?').run(now - CLEANUP_KEPT_MS).changes;
    if (given) console.warn(`discord: gave up ${given} clean-ups after 7 days`);
    const rows = this.#db.prepare('select id from discord_cleanups where next_at <= ? order by next_at limit ?').all(now, PER_SWEEP) as Array<{ id: number }>;
    return rows.map((row) => row.id).filter((id) => !this.#running.has(id));
  }

  async run(id: number): Promise<void> {
    if (this.#running.has(id)) return;
    this.#running.add(id);
    try {
      const row = this.#db.prepare('select kind, payload, tries from discord_cleanups where id = ?').get(id) as
        { kind: string; payload: string; tries: number } | undefined;
      if (!row) return;
      const save = (cleanup: Cleanup) => {
        const { kind: _, ...payload } = cleanup;
        this.#db.prepare('update discord_cleanups set payload = ? where id = ?').run(JSON.stringify(payload), id);
      };
      const left = await this.#work({ kind: row.kind, ...JSON.parse(row.payload) } as Cleanup, save);
      if (!left) {
        this.#db.prepare('delete from discord_cleanups where id = ?').run(id);
        return;
      }
      save(left);
      const wait = Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 4 ** row.tries);
      this.#db.prepare('update discord_cleanups set tries = tries + 1, next_at = ? where id = ?').run(this.#now() + wait, id);
    } finally {
      this.#running.delete(id);
    }
  }
}
