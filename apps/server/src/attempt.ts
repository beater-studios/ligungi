// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Runs work that no request waits for (a timer, a message on a socket), where an exception nobody catches would end the
 * process: a failure is logged under `what` and returned as false.
 */
export const attempt = (what: string, work: () => void): boolean => {
  try {
    work();
    return true;
  } catch (error) {
    console.error(`${what} failed`, error);
    return false;
  }
};

/** `tell`, with each failure logged instead of thrown: for what is told once a change is made, which must not stop halfway. */
export const attempted =
  <A extends readonly unknown[]>(what: string, tell: (...args: A) => unknown) =>
  (...args: A): void => {
    attempt(what, () => tell(...args));
  };
