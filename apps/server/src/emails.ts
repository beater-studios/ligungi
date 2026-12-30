// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash, randomBytes } from 'node:crypto';
import { EMAIL_REQUIRED_FROM, MAIL_FLOWS, normalizeEmail, type AccountEmail, type MailFlow, type MailPlan, type ModMailbox } from '@ligungi/protocol';
import type { Db } from './db.ts';
import { composeMail, type MailKind, type MailLang } from './mail-texts.ts';
import type { MailRoutes } from './mail.ts';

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

/** The flow each kind of email belongs to: the flow's mailbox sends it and counts it against its cap. */
export const MAIL_FLOW_OF: Readonly<Record<MailKind, MailFlow>> = {
  verify: 'signup',
  change: 'email',
  changeNotice: 'email',
  discordNotice: 'email',
  reset: 'password',
};

/** The flow that keeps a reserve of a mailbox it shares, so whoever forgot their password still gets the link on a busy day. */
const RESERVED_FLOW: MailFlow = 'password';

/**
 * The caps of each plan of the mail provider, per mailbox and 24 hours, a little under its own limit (100 a day on the
 * free plan, 1,000 on the business one), so a player is told to try later instead of being told a link was sent that
 * the server would refuse.
 */
export const MAIL_PLAN_LIMITS: Readonly<Record<MailPlan, { readonly dailyCap: number; readonly resetReserve: number }>> = {
  free: { dailyCap: 95, resetReserve: 10 },
  business: { dailyCap: 980, resetReserve: 80 },
};

export interface EmailsOptions {
  readonly now: () => number;
  /** Each flow's mailbox and transport. */
  readonly mail: MailRoutes;
  /** The site's own address, which every link starts with. Never taken from a request, so no one can point it elsewhere. */
  readonly origin: string;
  /** The mail provider's plan, `free` unless set: the caps below default to its own. */
  readonly plan?: MailPlan;
  /** Emails each mailbox sends in 24 hours at most (`MAIL_DAILY_CAP`). */
  readonly dailyCap?: number;
  /** The last of the cap of a mailbox the password flow shares with others, kept for password resets. */
  readonly resetReserve?: number;
}

const DAY_MS = 24 * HOUR_MS;
/** How long each send is remembered: the moderators see the last 30 days. */
const SENDS_KEPT_DAYS = 30;

/**
 * The accounts' email: the address and whether it is confirmed, the one-use links sent to it (stored only as hashes)
 * and the sending, which never waits for the mail server. Also says whether an account may act (`canAct`), which the
 * server checks on every request and socket message.
 */
export class Emails {
  readonly #db: Db;
  readonly #options: EmailsOptions;
  readonly #cap: number;
  readonly #reserve: number;
  /** The flows of each mailbox, in the order of `MAIL_FLOWS`. */
  readonly #mailboxes = new Map<string, MailFlow[]>();
  /** When a refusal was last logged, per mailbox. */
  readonly #warnedAt = new Map<string, number>();

  constructor(db: Db, options: EmailsOptions) {
    this.#db = db;
    this.#options = options;
    const limits = MAIL_PLAN_LIMITS[options.plan ?? 'free'];
    this.#cap = options.dailyCap ?? limits.dailyCap;
    this.#reserve = options.resetReserve ?? limits.resetReserve;
    for (const flow of MAIL_FLOWS) {
      const { mailbox } = options.mail[flow];
      this.#mailboxes.set(mailbox, [...(this.#mailboxes.get(mailbox) ?? []), flow]);
    }
  }

  /** The reserve of a mailbox: only when the password flow shares it with others. */
  #reserveOf(mailbox: string): number {
    const flows = this.#mailboxes.get(mailbox) ?? [];
    return flows.length > 1 && flows.includes(RESERVED_FLOW) ? Math.min(this.#reserve, this.#cap) : 0;
  }

  /** Emails a flow may send through its mailbox in 24 hours: the cap, less the reserve for the flows it does not keep. */
  #limit(flow: MailFlow): number {
    const { mailbox } = this.#options.mail[flow];
    return flow === RESERVED_FLOW ? this.#cap : this.#cap - this.#reserveOf(mailbox);
  }

  #sentSince(mailbox: string, since: number): number {
    return (this.#db.prepare('select count(*) as n from mail_sends where mailbox = ? and at > ?').get(mailbox, since) as { n: number }).n;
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
   * Makes a link of `purpose` for `email` and sends it, in `lang`. A confirmation ends the account's earlier ones, of
   * either kind, so only the latest address can be confirmed. A password reset leaves the earlier ones working for their
   * hour: anyone may ask for one, and that must not end the link the owner is about to open.
   */
  issue(userId: string, purpose: TokenPurpose, email: string, lang: MailLang): void {
    const row = this.#row(userId);
    if (!row) return;
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const now = this.#options.now();
    if (purpose !== 'reset') this.#db.prepare(`delete from email_tokens where user_id = ? and purpose in ('verify', 'change')`).run(userId);
    this.#db
      .prepare('insert into email_tokens (hash, user_id, purpose, email, created_at, expires_at) values (?, ?, ?, ?, ?, ?)')
      .run(hashToken(token), userId, purpose, email, now, now + TOKEN_TTL_MS[purpose]);
    const link = `${this.#options.origin}${PAGES[purpose]}?token=${token}`;
    this.#deliver(purpose === 'verify' ? 'verify' : purpose, lang, email, row.username, link);
  }

  /** Ends every unused link of the account, whatever it does: its password changed, or its address did. */
  dropLinks(userId: string): void {
    this.#db.prepare('delete from email_tokens where user_id = ? and used_at is null').run(userId);
  }

  /** Gives up the change of address waiting for confirmation. Returns whether there was one. */
  cancelChange(userId: string): boolean {
    return this.#db.prepare(`delete from email_tokens where user_id = ? and purpose = 'change' and used_at is null`).run(userId).changes > 0;
  }

  /** A notice without a link to the confirmed address: a change to another one was asked, or a Discord account linked. */
  notice(userId: string, kind: 'changeNotice' | 'discordNotice', lang: MailLang): void {
    const row = this.#row(userId);
    if (row?.email && row.email_verified_at !== null) this.#deliver(kind, lang, row.email, row.username, null);
  }

  /**
   * Whether `count` more emails of `flow` may go out now, counting those its mailbox sent in the last 24 hours in the
   * database, so a restart does not start over. A full mailbox stops only the flows it sends. The first refusal of
   * each hour is logged, per mailbox.
   */
  available(flow: MailFlow, count = 1): boolean {
    const now = this.#options.now();
    const { mailbox } = this.#options.mail[flow];
    const sent = this.#sentSince(mailbox, now - DAY_MS);
    if (sent + count <= this.#limit(flow)) return true;
    if (now - (this.#warnedAt.get(mailbox) ?? Number.NEGATIVE_INFINITY) >= HOUR_MS) {
      this.#warnedAt.set(mailbox, now);
      console.warn(`mail daily cap reached for ${mailbox}: ${sent} emails in the last 24 hours (${flow})`);
    }
    return false;
  }

  /** Each mailbox's flows, cap and sends, for the moderators: counts only, never whom the emails went to. */
  usage(): ModMailbox[] {
    const now = this.#options.now();
    const today = Math.floor(now / DAY_MS);
    const first = today - SENDS_KEPT_DAYS + 1;
    const rows = this.#db
      .prepare('select mailbox, cast(at / ? as integer) as day, count(*) as n from mail_sends where at >= ? group by mailbox, day')
      .all(DAY_MS, first * DAY_MS) as { mailbox: string; day: number; n: number }[];
    return [...this.#mailboxes].map(([address, flows]) => {
      const perDay = new Map(rows.filter((row) => row.mailbox === address).map((row) => [row.day, row.n]));
      return {
        address,
        flows,
        cap: this.#cap,
        reserve: this.#reserveOf(address),
        sent: this.#sentSince(address, now - DAY_MS),
        days: Array.from({ length: SENDS_KEPT_DAYS }, (_, index) => ({
          day: new Date((first + index) * DAY_MS).toISOString().slice(0, 10),
          sent: perDay.get(first + index) ?? 0,
        })),
      };
    });
  }

  /** Sends in the background: a slow or failing mail server never holds a request, and a failure is only logged. */
  #deliver(kind: MailKind, lang: MailLang, to: string, name: string, link: string | null): void {
    const message = composeMail(kind, lang, to, name, link, this.#options.origin);
    const flow = MAIL_FLOW_OF[kind];
    const { mailbox, transport } = this.#options.mail[flow];
    this.#db.prepare('insert into mail_sends (at, flow, mailbox) values (?, ?, ?)').run(this.#options.now(), flow, mailbox);
    void Promise.resolve()
      .then(() => transport.send(message))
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
   * it first. The link works once; the account's other links stop working, those sent to its earlier address included.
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
      this.dropLinks(row.user_id);
      this.#db.exec('commit');
    } catch (error) {
      this.#db.exec('rollback');
      throw error;
    }
    return { userId: row.user_id };
  }

  /** The account a password reset link is for, using it up; `null` for a link that is unknown, expired or used. */
  takeReset(token: unknown): string | null {
    const row = this.#resetToken(token);
    if (!row) return null;
    this.#db.prepare('update email_tokens set used_at = ? where hash = ?').run(this.#options.now(), row.hash);
    this.dropLinks(row.user_id);
    return row.user_id;
  }

  /** A password reset link counts only while the address it was sent to is still the account's confirmed one. */
  #resetToken(token: unknown): (TokenRow & { readonly hash: string }) | null {
    const row = this.#token(token, ['reset']);
    return row && this.isCurrent(row.user_id, row.email) ? row : null;
  }

  /** Whether a password reset link still works, without using it, so the page can say so before asking for a password. */
  resetValid(token: unknown): boolean {
    return this.#resetToken(token) !== null;
  }

  /** The account a forgotten password can be reset for: by username or confirmed email, and only with a confirmed email. */
  recoverable(login: string): { readonly id: string; readonly email: string } | null {
    const key = normalizeEmail(login);
    const row = this.#db
      .prepare(`select id, email from users where ${key.includes('@') ? 'email_key' : 'username_key'} = ? and email_verified_at is not null`)
      .get(key) as { id: string; email: string } | undefined;
    return row ?? null;
  }

  /** Forgets the links that expired or were used over a day ago, and the sends older than the moderators see. */
  sweep(): void {
    const now = this.#options.now();
    this.#db.prepare('delete from email_tokens where expires_at < ? or used_at < ?').run(now, now - DAY_MS);
    this.#db.prepare('delete from mail_sends where at <= ?').run(now - SENDS_KEPT_DAYS * DAY_MS);
  }
}
