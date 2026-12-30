// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { EmblemPart } from '@ligungi/protocol';

/** The emblem parts a player has seen unlocked, by account, so the ones earned since show as new. */
const key = (name: string) => `ligungi.seenParts.${name}`;

export const partKey = (part: EmblemPart, value: string): string => `${part}.${value}`;

/**
 * The parts seen so far, or `null` the first time in this browser: then everything unlocked counts as seen, so a player
 * is not shown everything they have as new.
 */
export const seenParts = (name: string): Set<string> | null => {
  try {
    const stored = localStorage.getItem(key(name));
    return stored === null ? null : new Set(JSON.parse(stored) as string[]);
  } catch {
    return null;
  }
};

export const markSeen = (name: string, parts: Iterable<string>): void => {
  try {
    const seen = seenParts(name) ?? new Set<string>();
    for (const part of parts) seen.add(part);
    localStorage.setItem(key(name), JSON.stringify([...seen]));
  } catch {
    // Without storage nothing shows as new.
  }
};

/** For an account deleted: this browser keeps nothing under its name. */
export const forgetSeen = (name: string): void => {
  try {
    localStorage.removeItem(key(name));
  } catch {
    // Without storage there is nothing to forget.
  }
};
