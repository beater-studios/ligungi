// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { setImmediate as nextTurn } from 'node:timers/promises';

/** How long one slice may hold the process: moves, clocks and other requests wait for it. */
const SLICE_MS = 8;

/**
 * Runs `work` on every item, giving way to everything else the server has to do every few milliseconds. Stops early,
 * returning false, once `stopped` says so.
 */
export const inSlices = async <T>(items: Iterable<T>, work: (item: T) => void, stopped: () => boolean): Promise<boolean> => {
  let until = performance.now() + SLICE_MS;
  for (const item of items) {
    if (stopped()) return false;
    work(item);
    if (performance.now() < until) continue;
    await nextTurn();
    until = performance.now() + SLICE_MS;
  }
  return !stopped();
};
