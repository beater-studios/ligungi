// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED } from '@ligungi/protocol';

export const WRAPPED_SEEN_KEY = 'ligungi.wrapped';

/** Whether this browser opened the year in review. */
export const wrappedSeen = (): boolean => {
  try {
    return localStorage.getItem(WRAPPED_SEEN_KEY) === String(WRAPPED.year);
  } catch {
    return false;
  }
};

export const markWrappedSeen = (): void => {
  try {
    localStorage.setItem(WRAPPED_SEEN_KEY, String(WRAPPED.year));
  } catch {}
};
