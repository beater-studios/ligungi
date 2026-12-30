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
