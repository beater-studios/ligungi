// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describeDevice, KOMUGI_TRIES_DAYS, type EngineRest, type ModKomugiTry, type TournamentKind } from '@ligungi/protocol';
import type { Db } from './db.ts';
import { networkHash } from './networks.ts';

const DAY_MS = 86_400_000;
/** One network (and account) is recorded at most once per tournament in this time, so a page retrying adds nothing. */
export const KOMUGI_TRY_EVERY_MS = 5 * 60_000;
/** The most tries the moderators' card lists for a player. */
const TRIES_LISTED = 100;

/** A try as its account downloads it: the fingerprint is pseudonymous personal data. */
export interface KomugiTryExport {
  readonly at: number;
  readonly tournament: { readonly kind: TournamentKind; readonly id: string };
  readonly fingerprint: string | null;
  readonly browser: string | null;
}

type TryRow = { at: number; tournament_kind: TournamentKind; tournament_id: string; network: string | null; browser: string | null };

/**
 * Tries to load Komugi's files while the engines rest for a tournament, which the server refuses: the site itself does
 * not ask for them then, so they come from modified pages or tools that kept the address. Each one keeps the time, the
 * tournament, the keyed hash of the network (as `AccountNetworks`, never the address; none without `IP_HASH_KEY` or
 * from Discord's proxy), a coarse browser family and the account if signed in. Kept `KOMUGI_TRIES_DAYS` days.
 */
export class KomugiTries {
  readonly #db: Db;
  readonly #key: Buffer | null;
  readonly #now: () => number;
  /** When each tournament, network and account was last recorded. */
  readonly #recent = new Map<string, number>();

  constructor(db: Db, key: Buffer | null, now: () => number) {
    this.#db = db;
    this.#key = key;
    this.#now = now;
  }

  /** A request for an engine file refused because of `rest`. Nothing is kept when it matches neither a network nor an account. */
  record(rest: EngineRest, ip: string, userAgent: string | undefined, userId: string | null): void {
    if (rest.id === null) return;
    const network = this.#key ? networkHash(this.#key, ip) : null;
    if (network === null && userId === null) return;
    const now = this.#now();
    const key = `${rest.id}|${network ?? ''}|${userId ?? ''}`;
    const last = this.#recent.get(key);
    if (last !== undefined && now - last < KOMUGI_TRY_EVERY_MS) return;
    this.#recent.set(key, now);
    this.#db
      .prepare('insert into komugi_tries (at, tournament_kind, tournament_id, network, browser, user_id) values (?, ?, ?, ?, ?, ?)')
      .run(now, rest.kind, rest.id, network, describeDevice(userAgent), userId);
  }

  /**
   * The tries signed in as the player, and those from a network the player used during a tournament they joined, newest
   * first. Never the fingerprint.
   */
  forPlayer(userId: string): ModKomugiTry[] {
    const rows = this.#db
      .prepare(
        `select komugi_tries.at, komugi_tries.tournament_kind, komugi_tries.tournament_id, komugi_tries.browser,
           komugi_tries.user_id, users.username
         from komugi_tries left join users on users.id = komugi_tries.user_id
         where komugi_tries.user_id = ?1
           or (komugi_tries.network in (select hash from account_networks where user_id = ?1)
             and komugi_tries.tournament_id in (select arena_id from arena_players where user_id = ?1 union select swiss_id from swiss_players where user_id = ?1))
         order by komugi_tries.at desc limit ?2`,
      )
      .all(userId, TRIES_LISTED) as Array<TryRow & { user_id: string | null; username: string | null }>;
    return rows.map((row) => ({
      at: row.at,
      tournament: { kind: row.tournament_kind, id: row.tournament_id },
      browser: row.browser,
      match: row.user_id === userId ? 'account' : 'network',
      user: row.user_id && row.username ? { id: row.user_id, name: row.username } : null,
    }));
  }

  /** The tries made signed in with the account, for its data download. */
  exportFor(userId: string): KomugiTryExport[] {
    const rows = this.#db
      .prepare('select at, tournament_kind, tournament_id, network, browser from komugi_tries where user_id = ? order by at')
      .all(userId) as TryRow[];
    return rows.map((row) => ({
      at: row.at,
      tournament: { kind: row.tournament_kind, id: row.tournament_id },
      fingerprint: row.network,
      browser: row.browser,
    }));
  }

  /** Deletes the tries older than `KOMUGI_TRIES_DAYS` days, and forgets the throttle's old entries. */
  sweep(): void {
    const now = this.#now();
    this.#db.prepare('delete from komugi_tries where at < ?').run(now - KOMUGI_TRIES_DAYS * DAY_MS);
    for (const [key, at] of this.#recent) if (now - at >= KOMUGI_TRY_EVERY_MS) this.#recent.delete(key);
  }
}
