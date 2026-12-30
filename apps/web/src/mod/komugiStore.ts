// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Where the comparisons with Komugi are kept, in the moderator's browser only, never sent anywhere. */
export const KOMUGI_COMPARE_KEY = 'ligungi.komugiCompare';

/** Drops them: they are about other players, so they stay only while a moderator is signed in. */
export const forgetKomugiComparisons = (): void => {
  try {
    localStorage.removeItem(KOMUGI_COMPARE_KEY);
  } catch {
    // Without storage none were kept.
  }
};
