// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Resolver } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';

/** The DNS lookups the domain check needs; `node:dns`'s `Resolver` in production, a fake in tests. */
export interface MailDnsResolver {
  resolveMx(hostname: string): Promise<ReadonlyArray<{ readonly exchange: string; readonly priority: number }>>;
  resolve4(hostname: string): Promise<readonly string[]>;
  resolve6(hostname: string): Promise<readonly string[]>;
}

/** Addresses no mail server on the internet has: private networks, the machine itself, documentation and the like. */
const RESERVED = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  RESERVED.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32],
] as const) {
  RESERVED.addSubnet(network, prefix, 'ipv6');
}

const isPublicAddress = (address: string): boolean => !RESERVED.check(address, isIPv4(address) ? 'ipv4' : 'ipv6');

/** How long a check waits for the DNS before it lets the address through. */
export const MAIL_DNS_TIMEOUT_MS = 3000;

/** The system's DNS servers, with one try each. */
export const systemMailDns = (): MailDnsResolver => new Resolver({ timeout: MAIL_DNS_TIMEOUT_MS, tries: 1 });

/** The answers that say the name or the record does not exist; any other error says nothing about the domain. */
const ABSENT = new Set(['ENODATA', 'ENOTFOUND']);

type Lookup<T> = { readonly found: T } | { readonly absent: true } | { readonly failed: true };

const lookup = async <T>(query: Promise<T>): Promise<Lookup<T>> => {
  try {
    return { found: await query };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && ABSENT.has(code) ? { absent: true } : { failed: true };
  }
};

export interface MailDomainsOptions {
  readonly resolver: MailDnsResolver;
  readonly now: () => number;
  readonly timeoutMs?: number;
  /** How long an answer is kept: a domain that receives mail, and one that does not. */
  readonly ttlMs?: { readonly receives: number; readonly not: number };
  readonly maxEntries?: number;
}

/**
 * Whether the domain of an address can receive mail, so a typo or a made-up domain does not spend one of the few emails
 * each mailbox sends a day. A domain receives mail when it has an MX record, or, without one, a public address in an A or
 * AAAA record (the implicit MX of RFC 5321); a "null MX" (a single MX whose exchange is the root, RFC 7505) says it takes
 * none.
 */
export class MailDomains {
  readonly #resolver: MailDnsResolver;
  readonly #now: () => number;
  readonly #timeoutMs: number;
  readonly #ttl: { readonly receives: number; readonly not: number };
  readonly #maxEntries: number;
  readonly #cache = new Map<string, { readonly receives: boolean; readonly until: number }>();
  readonly #pending = new Map<string, Promise<boolean | null>>();

  constructor({ resolver, now, timeoutMs = MAIL_DNS_TIMEOUT_MS, ttlMs = { receives: 6 * 3_600_000, not: 3_600_000 }, maxEntries = 5000 }: MailDomainsOptions) {
    this.#resolver = resolver;
    this.#now = now;
    this.#timeoutMs = timeoutMs;
    this.#ttl = ttlMs;
    this.#maxEntries = maxEntries;
  }

  /**
   * False only when the DNS says the domain of `address` takes no mail. A timeout or a DNS failure answers true: an
   * outage of the resolver must never stop signups, and the address is still confirmed by its link.
   */
  async receives(address: string): Promise<boolean> {
    const domain = address
      .slice(address.lastIndexOf('@') + 1)
      .toLowerCase()
      .replace(/\.$/, '');
    const cached = this.#cache.get(domain);
    if (cached && cached.until > this.#now()) return cached.receives;
    if (cached) this.#cache.delete(domain);
    let pending = this.#pending.get(domain);
    if (!pending) {
      pending = this.#withTimeout(this.#check(domain)).finally(() => this.#pending.delete(domain));
      this.#pending.set(domain, pending);
    }
    const answer = await pending;
    if (answer === null) return true;
    this.#remember(domain, answer);
    return answer;
  }

  /** True or false when the DNS answered, null when it could not tell. */
  async #check(domain: string): Promise<boolean | null> {
    const mx = await lookup(this.#resolver.resolveMx(domain));
    if ('failed' in mx) return null;
    if ('found' in mx && mx.found.length > 0) return mx.found.some((record) => record.exchange !== '' && record.exchange !== '.');
    const [a, aaaa] = await Promise.all([lookup(this.#resolver.resolve4(domain)), lookup(this.#resolver.resolve6(domain))]);
    if ([a, aaaa].some((answer) => 'found' in answer && answer.found.some(isPublicAddress))) return true;
    return 'failed' in a || 'failed' in aaaa ? null : false;
  }

  #withTimeout(check: Promise<boolean | null>): Promise<boolean | null> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.#timeoutMs);
      timer.unref();
    });
    return Promise.race([check, timeout]).finally(() => clearTimeout(timer));
  }

  #remember(domain: string, receives: boolean): void {
    if (this.#cache.size >= this.#maxEntries) {
      const oldest = this.#cache.keys().next();
      if (!oldest.done) this.#cache.delete(oldest.value);
    }
    this.#cache.set(domain, { receives, until: this.#now() + (receives ? this.#ttl.receives : this.#ttl.not) });
  }
}
