// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore } from '../core/store.ts';
import { prefs } from '../prefs/prefs.ts';
import { holiday, type Holiday } from './holiday.ts';

/** A little longer than the animations of `holiday.scss`. */
export const CHEER_MS = 2800;
const PARTS: Readonly<Record<Holiday, number>> = { christmas: 36, newYear: 7 };

/** A number from 0 to 1 that looks random but is always the same, so the parts never land in a heap. */
const scattered = (i: number, seed: number): number => {
  const value = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

/**
 * Snow or fireworks over the board for whoever wins a game while looking at it. A game opened already won shows nothing.
 * The styles hide it from who asked for less motion, and where the page stays bare.
 */
export const HolidayCheer = ({ won }: { readonly won: boolean }) => {
  const now = useStore(holiday);
  const { holidayDecor } = useStore(prefs);
  const before = useRef(won);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const justWon = won && !before.current;
    before.current = won;
    if (!justWon) return;
    setOn(true);
    const timer = setTimeout(() => setOn(false), CHEER_MS);
    return () => {
      clearTimeout(timer);
      setOn(false);
    };
  }, [won]);
  if (!on || !now || !holidayDecor) return null;
  return (
    <div class={`ligungi-cheer ligungi-cheer--${now}`} aria-hidden="true">
      {Array.from({ length: PARTS[now] }, (_, i) => (
        <i key={i} style={{ '--x': scattered(i, 1).toFixed(3), '--y': scattered(i, 2).toFixed(3), '--s': scattered(i, 3).toFixed(3), '--i': i }} />
      ))}
    </div>
  );
};
