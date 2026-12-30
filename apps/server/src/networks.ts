// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { NETWORK_DAYS, SHARED_ACCOUNTS_MAX, type ModNetworks } from '@ligungi/protocol';
import type { Db } from './db.ts';
import { DISCORD_PROXY } from './http.ts';

const DAY_MS = 86_400_000;
/** A signed-in session records the network it is used from at most this often, unless the network changes. */
export const SESSION_NETWORK_MS = 3_600_000;

/** When an account was seen on a network: signing up, signing in, or using a signed-in session. */
export const NETWORK_EVENTS = ['signup', 'login', 'session'] as const;
export type NetworkEvent = (typeof NETWORK_EVENTS)[number];

/** The 8 groups of an IPv6 address, which `isIPv6` already accepted. */
const ipv6Groups = (address: string): number[] => {
  let text = address.toLowerCase();
  const embedded = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (embedded) {
    const [a, b, c, d] = embedded.slice(1).map(Number) as [number, number, number, number];
    text = `${text.slice(0, embedded.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = '', tail] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const missing = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(missing).fill('0'), ...right].map((group) => parseInt(group, 16));
};

/**
 * The network an address stands for: an IPv4 address whole, an IPv6 one by its /64 prefix, since privacy addresses
 * change inside it. `null` for Discord's shared proxy and for anything that is not an address.
 */
export const networkOf = (ip: string): string | null => {
  if (ip === DISCORD_PROXY) return null;
  const address = ip.split('%')[0]!;
  if (isIPv4(address)) return `v4:${address}`;
  if (!isIPv6(address)) return null;
  const groups = ipv6Groups(address);
  // A dual-stack socket reports IPv4 clients as ::ffff:a.b.c.d.
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const [high = 0, low = 0] = groups.slice(6);
    return `v4:${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
  }
  const prefix = groups.slice(0, 4).map((group) => group.toString(16));
  return `v6:${prefix.join(':')}::/64`;
};

/**
 * The key of a client in the limits per address: its network, since whoever has an IPv6 /64 can change address at every
 * request, or the address as it came when it stands for none (Discord's shared proxy).
 */
export const limitKeyOf = (ip: string): string => networkOf(ip) ?? ip;

/** HMAC-SHA256 of the address's network under `key`; nobody without the key can tell which network it is. */
export const networkHash = (key: Buffer, ip: string): string | null => {
  const network = networkOf(ip);
  return network === null ? null : createHmac('sha256', key).update(network).digest('base64url');
};

/** A network an account was seen on, as its owner downloads it. */
export interface AccountNetwork {
  readonly hash: string;
  readonly firstSeen: number;
  readonly lastSeen: number;
  readonly seen: readonly NetworkEvent[];
}

type NetworkRow = { hash: string; first_seen: number; last_seen: number; signup: number; login: number; session: number };

/**
 * The networks each account was used from, as a keyed hash of the address (`IP_HASH_KEY`), never the address: one row
 * per account and network, with when it was first and last seen there and on what. Rows not seen for `NETWORK_DAYS`
 * days are swept. Without a key nothing is recorded. Moderators see only which accounts share one.
 */
export class AccountNetworks {
  readonly #db: Db;
  readonly #key: Buffer | null;
  readonly #now: () => number;
  /** Per session, the hash it last recorded and when, so a session in use writes at most once an hour. */
  readonly #recent = new Map<string, { hash: string; at: number }>();

  constructor(db: Db, key: Buffer | null, now: () => number) {
    this.#db = db;
    this.#key = key;
    this.#now = now;
  }

  get configured(): boolean {
    return this.#key !== null;
  }

  #write(userId: string, hash: string, event: NetworkEvent, now: number): void {
    this.#db
      .prepare(
        `insert into account_networks (user_id, hash, first_seen, last_seen, signup, login, session) values (?1, ?2, ?3, ?3, ?4, ?5, ?6)
         on conflict (user_id, hash) do update set last_seen = max(last_seen, excluded.last_seen), signup = max(signup, excluded.signup),
         login = max(login, excluded.login), session = max(session, excluded.session)`,
      )
      .run(userId, hash, now, Number(event === 'signup'), Number(event === 'login'), Number(event === 'session'));
  }

  /** Signing up or in from `ip`; `sessionId`, the session it opened, then waits an hour before it records again. */
  record(userId: string, ip: string, event: NetworkEvent, sessionId?: string): void {
    if (!this.#key) return;
    const hash = networkHash(this.#key, ip);
    if (hash === null) return;
    const now = this.#now();
    this.#write(userId, hash, event, now);
    if (sessionId !== undefined) this.#recent.set(sessionId, { hash, at: now });
  }

  /** A request or socket of a signed-in session: recorded once an hour, or at once from another network. */
  sessionUsed(sessionId: string, userId: string, ip: string): void {
    if (!this.#key) return;
    const hash = networkHash(this.#key, ip);
    if (hash === null) return;
    const now = this.#now();
    const last = this.#recent.get(sessionId);
    if (last && last.hash === hash && now - last.at < SESSION_NETWORK_MS) return;
    this.#recent.set(sessionId, { hash, at: now });
    this.#write(userId, hash, 'session', now);
  }

  /** The accounts seen on a network the player also used, both within the last `NETWORK_DAYS` days. */
  sharedWith(userId: string): ModNetworks {
    const since = this.#now() - NETWORK_DAYS * DAY_MS;
    const { n } = this.#db.prepare('select count(*) as n from account_networks where user_id = ? and last_seen >= ?').get(userId, since) as { n: number };
    const rows = this.#db
      .prepare(
        `select other.user_id as id, users.username as name, count(*) as networks,
           min(max(mine.first_seen, other.first_seen)) as first_shared, max(max(mine.last_seen, other.last_seen)) as last_shared
         from account_networks mine
         join account_networks other on other.hash = mine.hash and other.user_id != mine.user_id and other.last_seen >= ?2
         join users on users.id = other.user_id
         where mine.user_id = ?1 and mine.last_seen >= ?2
         group by other.user_id
         order by networks desc, last_shared desc
         limit ?3`,
      )
      .all(userId, since, SHARED_ACCOUNTS_MAX) as Array<{ id: string; name: string; networks: number; first_shared: number; last_shared: number }>;
    return {
      configured: this.configured,
      networks: n,
      accounts: rows.map((row) => ({
        user: { id: row.id, name: row.name },
        networks: row.networks,
        firstShared: row.first_shared,
        lastShared: row.last_shared,
      })),
    };
  }

  /** Everything kept for the account, for its data download: the hashes are pseudonymous personal data. */
  exportFor(userId: string): AccountNetwork[] {
    const rows = this.#db
      .prepare('select hash, first_seen, last_seen, signup, login, session from account_networks where user_id = ? order by last_seen desc')
      .all(userId) as NetworkRow[];
    return rows.map((row) => ({
      hash: row.hash,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      seen: NETWORK_EVENTS.filter((event) => row[event] === 1),
    }));
  }

  /** Deletes the networks not seen for `NETWORK_DAYS` days, and forgets the sessions that have not recorded for an hour. */
  sweep(): void {
    const now = this.#now();
    this.#db.prepare('delete from account_networks where last_seen < ?').run(now - NETWORK_DAYS * DAY_MS);
    for (const [sessionId, last] of this.#recent) if (now - last.at >= SESSION_NETWORK_MS) this.#recent.delete(sessionId);
  }
}
