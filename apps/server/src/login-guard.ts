// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RateLimiter, tooManyAttempts } from './http.ts';

const WINDOW_MS = 15 * 60_000;
/** Wrong tries at an account from one address, and from all of them together, in 15 minutes. */
export const LOGIN_FAILURES = { perAddress: 20, total: 100 } as const;

/**
 * Wrong passwords and two-step codes per account, wherever they are typed: the sign-in form and the account page. Each
 * address has its own few, so someone else's wrong tries do not keep the owner out, and the total is held too, so many
 * addresses together still cannot try a password list.
 */
export class LoginGuard {
  readonly #near: RateLimiter;
  readonly #total: RateLimiter;

  constructor(now: () => number) {
    this.#near = new RateLimiter(LOGIN_FAILURES.perAddress, WINDOW_MS, now);
    this.#total = new RateLimiter(LOGIN_FAILURES.total, WINDOW_MS, now);
  }

  /**
   * Counts a try at `username` before it is checked, which takes a moment, so tries sent together all count; past the
   * limit it is refused. The returned function takes the try back, once it turned out right.
   */
  attempt(username: string, ipKey: string): () => void {
    const name = username.toLowerCase();
    const near = `${name} ${ipKey}`;
    for (const [limiter, key] of [
      [this.#near, near],
      [this.#total, name],
    ] as const) {
      if (limiter.blocked(key)) throw tooManyAttempts(limiter.wait(key));
    }
    this.#near.allow(near);
    this.#total.allow(name);
    return () => {
      this.#near.refund(near);
      this.#total.refund(name);
    };
  }
}
