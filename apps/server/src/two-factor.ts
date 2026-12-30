// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { transaction, type Db } from './db.ts';
import { seal, unseal } from './seal.ts';
import { hashRecoveryCode, isRecoveryCode, matchStep, newRecoveryCodes, newSecret, normalizeCode, TOTP_STEP_MS } from './totp.ts';

/** A setup not confirmed within 30 minutes is dropped: its secret is of no use and should not linger. */
const PENDING_STEPS = (30 * 60_000) / TOTP_STEP_MS;

/** How a secret stored encrypted starts; the ones in base32, stored before the key was set, have no such mark. */
const SEALED = 'sealed:';

export interface TwoFactorState {
  readonly enabled: boolean;
  readonly enabledAt: number | null;
  readonly recoveryCodesLeft: number;
}

/**
 * Opt-in two-factor authentication. Setup stores a secret that only counts once a first code from the app confirms it;
 * after that, signing in needs a code from the app (each one works once) or one of the single-use recovery codes.
 * With a key (`TWO_FACTOR_KEY`) the secrets are stored encrypted under it, the ones from before it included; with the
 * wrong one the codes of the app stop working, and the recovery codes, which are hashes, still do.
 * `last_step` holds the step of the last code accepted, or, while setup is pending, the step it started at.
 */
export class TwoFactor {
  readonly #db: Db;
  readonly #now: () => number;
  readonly #key: Buffer | null;

  constructor(db: Db, now: () => number, key: Buffer | null = null) {
    this.#db = db;
    this.#now = now;
    this.#key = key;
    this.#sealStored();
  }

  /** Encrypts the secrets stored before the key was set, and says when some cannot be read with it. */
  #sealStored(): void {
    const rows = this.#db.prepare('select user_id, secret from two_factor').all() as Array<{ user_id: string; secret: string }>;
    const update = this.#db.prepare('update two_factor set secret = ? where user_id = ?');
    let unreadable = 0;
    transaction(this.#db, () => {
      for (const { user_id: userId, secret } of rows) {
        if (secret.startsWith(SEALED)) unreadable += this.#open(secret) === null ? 1 : 0;
        else if (this.#key) update.run(this.#store(secret), userId);
      }
    });
    if (unreadable) console.error(`TWO_FACTOR_KEY cannot read ${unreadable} two-step verification keys: those accounts can only use recovery codes`);
  }

  #store(secret: string): string {
    return this.#key ? `${SEALED}${seal(this.#key, secret)}` : secret;
  }

  /** The secret as the authenticator app has it; `null` when this server's key cannot read it. */
  #open(stored: string): string | null {
    if (!stored.startsWith(SEALED)) return stored;
    try {
      return this.#key ? unseal(this.#key, stored.slice(SEALED.length)) : null;
    } catch {
      return null;
    }
  }

  #match(stored: string, code: string): number | null {
    const secret = this.#open(stored);
    return secret === null ? null : matchStep(secret, code, this.#now());
  }

  #row(userId: string): { secret: string; enabled_at: number | null; last_step: number } | undefined {
    return this.#db.prepare('select secret, enabled_at, last_step from two_factor where user_id = ?').get(userId) as
      { secret: string; enabled_at: number | null; last_step: number } | undefined;
  }

  state(userId: string): TwoFactorState {
    const row = this.#row(userId);
    const enabled = row?.enabled_at != null;
    const left = enabled ? (this.#db.prepare('select count(*) as n from recovery_codes where user_id = ?').get(userId) as { n: number }).n : 0;
    return { enabled, enabledAt: row?.enabled_at ?? null, recoveryCodesLeft: left };
  }

  isEnabled(userId: string): boolean {
    return this.#row(userId)?.enabled_at != null;
  }

  #step(): number {
    return Math.floor(this.#now() / TOTP_STEP_MS);
  }

  /** A new secret for the app, replacing one never confirmed. `null` when two-factor is already on. */
  begin(userId: string): string | null {
    if (this.isEnabled(userId)) return null;
    const secret = newSecret();
    this.#db
      .prepare(
        'insert into two_factor (user_id, secret, enabled_at, last_step) values (?, ?, null, ?) on conflict (user_id) do update set secret = excluded.secret, last_step = excluded.last_step',
      )
      .run(userId, this.#store(secret), this.#step());
    return secret;
  }

  /** Drops a setup the user gave up on. Two-factor already on is left alone. */
  cancel(userId: string): void {
    this.#db.prepare('delete from two_factor where user_id = ? and enabled_at is null').run(userId);
  }

  /** Drops setups left unconfirmed for over 30 minutes. Returns how many were removed. */
  sweep(): number {
    const result = this.#db.prepare('delete from two_factor where enabled_at is null and last_step < ?').run(this.#step() - PENDING_STEPS);
    return Number(result.changes);
  }

  /** Turns two-factor on once the app shows the right code, and returns the first recovery codes. */
  confirm(userId: string, input: string): string[] | 'twoFactorNotSetUp' | 'wrongTwoFactorCode' {
    const row = this.#row(userId);
    if (!row || row.enabled_at !== null) return 'twoFactorNotSetUp';
    if (row.last_step < this.#step() - PENDING_STEPS) {
      this.cancel(userId);
      return 'twoFactorNotSetUp';
    }
    const step = this.#match(row.secret, normalizeCode(input));
    if (step === null) return 'wrongTwoFactorCode';
    return transaction(this.#db, () => {
      this.#db.prepare('update two_factor set enabled_at = ?, last_step = ? where user_id = ?').run(this.#now(), step, userId);
      return this.#replaceRecoveryCodes(userId);
    });
  }

  /**
   * Checks a code for an account with two-factor on: one from the app that was not used yet (its time step is kept, so
   * a code seen by someone else cannot be replayed), or a recovery code, which is used up.
   */
  verify(userId: string, input: string): boolean {
    const row = this.#row(userId);
    if (!row || row.enabled_at === null) return false;
    const code = normalizeCode(input);
    if (isRecoveryCode(code)) {
      const result = this.#db.prepare('delete from recovery_codes where user_id = ? and code_hash = ?').run(userId, hashRecoveryCode(code));
      return Number(result.changes) > 0;
    }
    const step = this.#match(row.secret, code);
    if (step === null || step <= row.last_step) return false;
    this.#db.prepare('update two_factor set last_step = ? where user_id = ?').run(step, userId);
    return true;
  }

  /** New recovery codes; the old ones stop working. */
  regenerate(userId: string): string[] {
    return transaction(this.#db, () => this.#replaceRecoveryCodes(userId));
  }

  disable(userId: string): void {
    transaction(this.#db, () => {
      this.#db.prepare('delete from recovery_codes where user_id = ?').run(userId);
      this.#db.prepare('delete from two_factor where user_id = ?').run(userId);
    });
  }

  #replaceRecoveryCodes(userId: string): string[] {
    const codes = newRecoveryCodes();
    this.#db.prepare('delete from recovery_codes where user_id = ?').run(userId);
    const insert = this.#db.prepare('insert into recovery_codes (user_id, code_hash) values (?, ?)');
    for (const code of codes) insert.run(userId, hashRecoveryCode(normalizeCode(code)));
    return codes;
  }
}
