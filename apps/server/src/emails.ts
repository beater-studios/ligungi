// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash, randomBytes } from 'node:crypto';
import { EMAIL_REQUIRED_FROM, MAIL_FLOWS, normalizeEmail, type AccountEmail, type MailFlow, type MailPlan, type ModMailbox } from '@ligungi/protocol';
import { transaction, type Db } from './db.ts';
import { composeMail, type MailKind, type MailLang } from './mail-texts.ts';
import { SmtpError, type MailMessage, type MailRoutes } from './mail.ts';

/** What a link sent by email does: confirm the first address, confirm a new one, or reset the password. */
export type TokenPurpose = 'verify' | 'change' | 'reset';

const HOUR_MS = 3_600_000;
/** How long each link works: a few days to confirm an address, an hour to reset a password. */
export const TOKEN_TTL_MS: Readonly<Record<TokenPurpose, number>> = { verify: 72 * HOUR_MS, change: 72 * HOUR_MS, reset: HOUR_MS };
const PAGES: Readonly<Record<TokenPurpose, string>> = { verify: '/account/verify', change: '/account/verify', reset: '/account/reset' };
/** 256 random bits, written in base64url (43 characters). */
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Waits before an email the mail server could not take for now is tried again. */
const RETRY_MS: readonly number[] = [30_000, 5 * 60_000];
/** How long a stopping server waits for the emails under way (`Emails.close`). */
const CLOSE_WAIT_MS = 6_000;

/** Domains whose mailboxes ignore the dots of the name. */
const DOTLESS_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/**
 * The mailbox an address delivers to, for the limit on what one inbox receives: without what follows a `+`, and without
 * the dots Gmail ignores. Accounts are still told apart by the address as written.
 */
export const mailboxKey = (address: string): string => {
  const normalized = normalizeEmail(address);
  const at = normalized.lastIndexOf('@');
  const domain = normalized.slice(at + 1);
  const name = normalized.slice(0, at).replace(/(?<=.)\+.*$/, '');
  return DOTLESS_DOMAINS.has(domain) ? `${name.replaceAll('.', '')}@gmail.com` : `${name}@${domain}`;
};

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
  verifyTaken: 'signup',
  change: 'email',
  changeTaken: 'email',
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
  /** The sends under way, and those waiting to be tried again, for a stopping server. */
  readonly #sending = new Set<Promise<void>>();
  readonly #waiting = new Set<{ readonly timer: NodeJS.Timeout; readonly giveUp: () => void }>();
  #closed = false;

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
    return (this.#db.prepare('select count(*) as n from mail_sends where mailbox = ? and at > ? and failed = 0').get(mailbox, since) as { n: number }).n;
  }

  #failedSince(mailbox: string, since: number): number {
    return (this.#db.prepare('select count(*) as n from mail_sends where mailbox = ? and at > ? and failed = 1').get(mailbox, since) as { n: number }).n;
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

  /** The account that confirmed this address. */
  #ownerOf(address: string): { readonly id: string; readonly username: string } | undefined {
    return this.#db.prepare('select id, username from users where email_key = ?').get(normalizeEmail(address)) as { id: string; username: string } | undefined;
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
   * Makes a link of `purpose` for `email` and sends it, in `lang`. A confirmation ends the account's earlier ones to other
   * addresses, so only the latest address can be confirmed, by whichever of its emails arrives. A password reset leaves
   * the earlier ones working for their hour: anyone may ask for one, and that must not end the link the owner is about
   * to open.
   * An address another account already confirmed gets a notice with that account's name instead of the link, and the one
   * who typed it is told nothing: only the inbox's owner learns that it is in use.
   */
  issue(userId: string, purpose: TokenPurpose, email: string, lang: MailLang): void {
    const row = this.#row(userId);
    if (!row) return;
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const now = this.#options.now();
    if (purpose !== 'reset') {
      this.#db
        .prepare(`delete from email_tokens where user_id = ? and purpose in ('verify', 'change') and lower(email) != ?`)
        .run(userId, normalizeEmail(email));
    }
    this.#db
      .prepare('insert into email_tokens (hash, user_id, purpose, email, created_at, expires_at) values (?, ?, ?, ?, ?, ?)')
      .run(hashToken(token), userId, purpose, email, now, now + TOKEN_TTL_MS[purpose]);
    const owner = purpose === 'reset' ? undefined : this.#ownerOf(email);
    if (owner && owner.id !== userId) {
      return this.#deliver(purpose === 'verify' ? 'verifyTaken' : 'changeTaken', lang, email, owner.username, null);
    }
    const link = `${this.#options.origin}${PAGES[purpose]}?token=${token}`;
    this.#deliver(purpose, lang, email, row.username, link, () => this.#token(token, [purpose]) !== null);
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
      .prepare('select mailbox, cast(at / ? as integer) as day, count(*) as n, sum(failed) as failed from mail_sends where at >= ? group by mailbox, day')
      .all(DAY_MS, first * DAY_MS) as { mailbox: string; day: number; n: number; failed: number }[];
    return [...this.#mailboxes].map(([address, flows]) => {
      const perDay = new Map(rows.filter((row) => row.mailbox === address).map((row) => [row.day, row]));
      return {
        address,
        flows,
        cap: this.#cap,
        reserve: this.#reserveOf(address),
        sent: this.#sentSince(address, now - DAY_MS),
        failed: this.#failedSince(address, now - DAY_MS),
        days: Array.from({ length: SENDS_KEPT_DAYS }, (_, index) => {
          const row = perDay.get(first + index);
          return { day: new Date((first + index) * DAY_MS).toISOString().slice(0, 10), sent: row ? row.n - row.failed : 0 };
        }),
      };
    });
  }

  /**
   * Sends in the background: a slow or failing mail server never holds a request. What it could not take for now is tried
   * again after a while, unless `wanted` says the email is no longer of use; what never went out does not count against
   * the cap, and is logged.
   */
  #deliver(kind: MailKind, lang: MailLang, to: string, name: string, link: string | null, wanted: () => boolean = () => true): void {
    const message = composeMail(kind, lang, to, name, link, this.#options.origin);
    const flow = MAIL_FLOW_OF[kind];
    const { mailbox } = this.#options.mail[flow];
    const { lastInsertRowid: id } = this.#db.prepare('insert into mail_sends (at, flow, mailbox) values (?, ?, ?)').run(this.#options.now(), flow, mailbox);
    this.#send(kind, message, wanted, Number(id), 0);
  }

  #send(kind: MailKind, message: MailMessage, wanted: () => boolean, id: number, tries: number): void {
    const { transport } = this.#options.mail[MAIL_FLOW_OF[kind]];
    const sending = Promise.resolve()
      .then(() => transport.send(message))
      .catch((error: unknown) => {
        const outcome = error instanceof SmtpError ? error.outcome : 'later';
        const wait = outcome === 'later' ? RETRY_MS[tries] : undefined;
        console.error(`mail not sent (${kind}): ${error instanceof Error ? error.message : 'unknown error'}${wait && !this.#closed ? ', trying again' : ''}`);
        // The server may have taken it: it counts, and a second try could send it twice.
        if (outcome === 'unknown') return;
        if (wait === undefined || this.#closed) return this.#failed(id);
        this.#later(wait, id, () => (wanted() ? this.#send(kind, message, wanted, id, tries + 1) : this.#failed(id)));
      })
      .finally(() => this.#sending.delete(sending));
    this.#sending.add(sending);
  }

  #later(wait: number, id: number, run: () => void): void {
    const entry = {
      giveUp: () => this.#failed(id),
      timer: setTimeout(() => {
        this.#waiting.delete(entry);
        run();
      }, wait),
    };
    entry.timer.unref();
    this.#waiting.add(entry);
  }

  /** Marks a send that never went out, so it does not count against the cap. */
  #failed(id: number): void {
    if (this.#db.isOpen) this.#db.prepare('update mail_sends set failed = 1 where rowid = ?').run(id);
  }

  /** Before the database closes: gives up the tries that were waiting, and waits a little for the emails under way. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const { timer, giveUp } of this.#waiting) {
      clearTimeout(timer);
      giveUp();
    }
    this.#waiting.clear();
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CLOSE_WAIT_MS);
    });
    await Promise.race([Promise.all(this.#sending), limit]);
    clearTimeout(timer);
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
    return transaction(this.#db, () => {
      this.#db.prepare('update email_tokens set used_at = ? where hash = ?').run(now, row.hash);
      const owner = this.#ownerOf(row.email);
      if (owner && owner.id !== row.user_id) return 'emailTaken';
      this.#db
        .prepare('update users set email = ?, email_key = ?, email_verified_at = ? where id = ?')
        .run(row.email, normalizeEmail(row.email), now, row.user_id);
      this.dropLinks(row.user_id);
      return { userId: row.user_id };
    });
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
