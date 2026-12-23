// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash, randomBytes } from 'node:crypto';
import { EMAIL_REQUIRED_FROM, normalizeEmail, type AccountEmail } from '@ligungi/protocol';
import type { Db } from './db.ts';
import { composeMail, type MailKind, type MailLang } from './mail-texts.ts';
import type { MailTransport } from './mail.ts';

/** What a link sent by email does: confirm the first address, confirm a new one, or reset the password. */
export type TokenPurpose = 'verify' | 'change' | 'reset';

const HOUR_MS = 3_600_000;
/** How long each link works: a few days to confirm an address, an hour to reset a password. */
export const TOKEN_TTL_MS: Readonly<Record<TokenPurpose, number>> = { verify: 72 * HOUR_MS, change: 72 * HOUR_MS, reset: HOUR_MS };
const PAGES: Readonly<Record<TokenPurpose, string>> = { verify: '/account/verify', change: '/account/verify', reset: '/account/reset' };
/** 256 random bits, written in base64url (43 characters). */
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

interface EmailRow {
  readonly username: string;
  readonly email: string | null;
  readonly email_verified_at: number | null;
  readonly email_at_signup: number;
  readonly created_at: number;
}

interface TokenRow {
  readonly user_id: string;
  readonly purpose: TokenPurpose;
  readonly email: string;
}

export interface EmailsOptions {
  readonly now: () => number;
  readonly transport: MailTransport;
  /** The site's own address, which every link starts with. Never taken from a request, so no one can point it elsewhere. */
  readonly origin: string;
  /**
   * Emails the site sends in 24 hours at most (`MAIL_DAILY_CAP`), under the mail server's own daily limit: past it, a
   * player is told to try later instead of being told a link was sent that the server would refuse.
   */
  readonly dailyCap?: number;
}

/** The default `dailyCap`, under the 1,000 a day of the mailbox the site sends from. */
export const MAIL_DAILY_CAP = 900;
const DAY_MS = 24 * 60 * 60_000;

/**
 * The accounts' email: the address and whether it is confirmed, the one-use links sent to it (stored only as hashes)
 * and the sending, which never waits for the mail server. Also says whether an account may act (`canAct`), which the
 * server checks on every request and socket message.
 */
export class Emails {
  readonly #db: Db;
  readonly #options: EmailsOptions;
  /** When each email of the last 24 hours went out, for `available`. Kept in memory: a restart only starts it over. */
  #sent: number[] = [];
  #warnedAt = Number.NEGATIVE_INFINITY;

  constructor(db: Db, options: EmailsOptions) {
    this.#db = db;
    this.#options = options;
  }

  #row(userId: string): EmailRow | undefined {
    return this.#db.prepare('select username, email, email_verified_at, email_at_signup, created_at from users where id = ?').get(userId) as
      EmailRow | undefined;
  }

  /** When an account without a confirmed email stops being able to act: at its creation for accounts that gave one at signup. */
  #requiredFrom(row: EmailRow): number {
    return row.email_at_signup === 1 ? row.created_at : EMAIL_REQUIRED_FROM;
  }

  /** The new address waiting to be confirmed for an account that already has one. */
  pending(userId: string): string | null {
    const row = this.#db
      .prepare(
        `select email from email_tokens where user_id = ? and purpose = 'change' and used_at is null and expires_at > ? order by created_at desc limit 1`,
      )
      .get(userId, this.#options.now()) as { email: string } | undefined;
    return row?.email ?? null;
  }

  state(userId: string): AccountEmail | null {
    const row = this.#row(userId);
    if (!row) return null;
    const verified = row.email_verified_at !== null;
    const requiredFrom = this.#requiredFrom(row);
    return {
      address: row.email,
      verified,
      pending: verified ? this.pending(userId) : null,
      requiredFrom,
      restricted: !verified && this.#options.now() >= requiredFrom,
    };
  }

  /**
   * Whether the account may do anything besides confirming its email, signing out, downloading its data and deleting
   * itself: once its email is confirmed, or before the date it must be.
   */
  canAct(userId: string): boolean {
    const row = this.#row(userId);
    return !row || row.email_verified_at !== null || this.#options.now() < this.#requiredFrom(row);
  }

  /** Whether another account already confirmed this address. */
  taken(address: string, userId: string | null = null): boolean {
    const row = this.#db.prepare('select id from users where email_key = ?').get(normalizeEmail(address)) as { id: string } | undefined;
    return row !== undefined && row.id !== userId;
  }

  /** Whether `address` is the account's confirmed one. */
  isCurrent(userId: string, address: string): boolean {
    const row = this.#db.prepare('select email_key from users where id = ?').get(userId) as { email_key: string | null } | undefined;
    return row?.email_key === normalizeEmail(address);
  }

  /** Puts an address waiting for its first confirmation on the account (a new one, or one without a confirmed email). */
  setUnconfirmed(userId: string, address: string, atSignup = false): void {
    this.#db
      .prepare(`update users set email = ?, email_key = null, email_verified_at = null${atSignup ? ', email_at_signup = 1' : ''} where id = ?`)
      .run(address.trim(), userId);
  }

  /**
   * Makes a link of `purpose` for `email` and sends it, in `lang`; the account's earlier links of the same purpose stop
   * working. A confirmation drops the other kind of confirmation too, so only the latest address can be confirmed.
   */
  issue(userId: string, purpose: TokenPurpose, email: string, lang: MailLang): void {
    const row = this.#row(userId);
    if (!row) return;
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const now = this.#options.now();
    const purposes = purpose === 'reset' ? ['reset'] : ['verify', 'change'];
    this.#db.prepare(`delete from email_tokens where user_id = ? and purpose in (${purposes.map(() => '?').join(', ')})`).run(userId, ...purposes);
    this.#db
      .prepare('insert into email_tokens (hash, user_id, purpose, email, created_at, expires_at) values (?, ?, ?, ?, ?, ?)')
      .run(hashToken(token), userId, purpose, email, now, now + TOKEN_TTL_MS[purpose]);
    const link = `${this.#options.origin}${PAGES[purpose]}?token=${token}`;
    this.#deliver(purpose === 'verify' ? 'verify' : purpose, lang, email, row.username, link);
  }

  /** A notice without a link: the confirmed address hears that a change to another one was asked. */
  notice(userId: string, kind: 'changeNotice', lang: MailLang): void {
    const row = this.#row(userId);
    if (row?.email && row.email_verified_at !== null) this.#deliver(kind, lang, row.email, row.username, null);
  }

  /** Whether another email may go out now, under the daily cap; the first refusal of each hour is logged. */
  available(): boolean {
    const now = this.#options.now();
    this.#sent = this.#sent.filter((at) => at > now - DAY_MS);
    if (this.#sent.length < (this.#options.dailyCap ?? MAIL_DAILY_CAP)) return true;
    if (now - this.#warnedAt >= 60 * 60_000) {
      this.#warnedAt = now;
      console.warn(`mail daily cap reached: ${this.#sent.length} emails in the last 24 hours`);
    }
    return false;
  }

  /** Sends in the background: a slow or failing mail server never holds a request, and a failure is only logged. */
  #deliver(kind: MailKind, lang: MailLang, to: string, name: string, link: string | null): void {
    const message = composeMail(kind, lang, to, name, link, this.#options.origin);
    this.#sent.push(this.#options.now());
    void Promise.resolve()
      .then(() => this.#options.transport.send(message))
      .catch((error: unknown) => console.error(`mail not sent (${kind}): ${error instanceof Error ? error.message : 'unknown error'}`));
  }

  /** The unused, unexpired link a token stands for, among `purposes`. */
  #token(token: unknown, purposes: readonly TokenPurpose[]): (TokenRow & { readonly hash: string }) | null {
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;
    const hash = hashToken(token);
    const row = this.#db
      .prepare('select user_id, purpose, email from email_tokens where hash = ? and used_at is null and expires_at > ?')
      .get(hash, this.#options.now()) as TokenRow | undefined;
    return row && purposes.includes(row.purpose) ? { ...row, hash } : null;
  }

  /**
   * Confirms the address of a confirmation link: it becomes the account's, confirmed, unless another account confirmed
   * it first. The link works once; the account's other confirmation links stop working.
   */
  confirm(token: unknown): { readonly userId: string } | 'invalidToken' | 'emailTaken' {
    const row = this.#token(token, ['verify', 'change']);
    if (!row) return 'invalidToken';
    const now = this.#options.now();
    this.#db.exec('begin');
    try {
      this.#db.prepare('update email_tokens set used_at = ? where hash = ?').run(now, row.hash);
      if (this.taken(row.email, row.user_id)) {
        this.#db.exec('commit');
        return 'emailTaken';
      }
      this.#db
        .prepare('update users set email = ?, email_key = ?, email_verified_at = ? where id = ?')
        .run(row.email, normalizeEmail(row.email), now, row.user_id);
      this.#db.prepare(`delete from email_tokens where user_id = ? and purpose in ('verify', 'change') and used_at is null`).run(row.user_id);
      this.#db.exec('commit');
    } catch (error) {
      this.#db.exec('rollback');
      throw error;
    }
    return { userId: row.user_id };
  }

  /** The account a password reset link is for, using it up; `null` for a link that is unknown, expired or used. */
  takeReset(token: unknown): string | null {
    const row = this.#token(token, ['reset']);
    if (!row) return null;
    this.#db.prepare('update email_tokens set used_at = ? where hash = ?').run(this.#options.now(), row.hash);
    this.#db.prepare(`delete from email_tokens where user_id = ? and purpose = 'reset' and used_at is null`).run(row.user_id);
    return row.user_id;
  }

  /** Whether a password reset link still works, without using it, so the page can say so before asking for a password. */
  resetValid(token: unknown): boolean {
    return this.#token(token, ['reset']) !== null;
  }

  /** The account a forgotten password can be reset for: by username or confirmed email, and only with a confirmed email. */
  recoverable(login: string): { readonly id: string; readonly email: string } | null {
    const key = normalizeEmail(login);
    const row = this.#db
      .prepare(`select id, email from users where ${key.includes('@') ? 'email_key' : 'username_key'} = ? and email_verified_at is not null`)
      .get(key) as { id: string; email: string } | undefined;
    return row ?? null;
  }

  /** Forgets the links that expired or were used over a day ago. */
  sweep(): void {
    const now = this.#options.now();
    this.#db.prepare('delete from email_tokens where expires_at < ? or used_at < ?').run(now, now - 24 * HOUR_MS);
  }
}
