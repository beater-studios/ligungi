// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Below this the difference is the delay of the answer as much as the clock: following it would make countdowns jump. */
const NOTICEABLE_MS = 1_000;

let offset = 0;

/**
 * The time by the server's clock, for anything compared with a time the server gave (a start, a deadline, the day of a
 * puzzle): the device's own clock may be minutes or days off.
 */
export const serverNow = (): number => Date.now() + offset;

/** The server said it was `now` in an answer that took `tripMs` to come and go. */
export const noteServerTime = (now: number, tripMs: number): void => {
  const seen = now + tripMs / 2 - Date.now();
  if (Math.abs(seen) < NOTICEABLE_MS) offset = 0;
  else if (Math.abs(seen - offset) >= NOTICEABLE_MS) offset = seen;
};
