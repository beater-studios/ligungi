// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ROLE_INFO, ROLES, type Role } from '@ligungi/engine';
import { PieceGlyph } from '../components/PieceGlyph.tsx';

export const Glyph = ({ role, size, color = 'white' }: { role: Role; size: number; color?: 'white' | 'black' }) => (
  <span class="gg-palette ligungi-wrapped__piece" style={{ '--size': `${size}px` }}>
    <span class={`gg-mini-piece ${color}`}>
      <PieceGlyph role={role} />
    </span>
  </span>
);

/** A number from 0 to 1 that depends only on `seed`, so a screen's background is the same each time. */
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Kanji of the pieces drifting behind a screen, slowly, while it is shown; where they stand without moving is also how
 * they look in its picture.
 */
export const Drift = ({ seed }: { seed: number }) => (
  <div class="ligungi-wrapped__drift" aria-hidden="true">
    {Array.from({ length: 7 }, (_, i) => {
      const at = (k: number) => noise(seed * 31 + i * 7 + k);
      return (
        <span
          key={i}
          style={{
            '--x': `${(i / 7) * 100 + at(1) * 10}%`,
            '--y': `${8 + at(2) * 80}%`,
            '--s': `${34 + Math.round(at(3) * 70)}px`,
            '--r': `${Math.round(at(4) * 50 - 25)}deg`,
            '--d': `${14 + Math.round(at(5) * 12)}s`,
            '--delay': `${-Math.round(at(6) * 12)}s`,
          }}
        >
          {ROLE_INFO[ROLES[Math.floor(at(7) * ROLES.length)]!].kanji}
        </span>
      );
    })}
  </div>
);

/** Pieces going round the player's emblem, on the first screen and on the home page's invitation. */
const ORBIT: readonly Role[] = ['marshal', 'general', 'samurai', 'lancer', 'rider', 'archer', 'cannon', 'fortress'];
export const Orbit = () => (
  <div class="ligungi-wrapped__orbit" aria-hidden="true">
    {ORBIT.map((role, i) => (
      <span key={role} style={{ '--a': `${(i / ORBIT.length) * 360}deg` }}>
        <span>
          <Glyph role={role} size={26} color={i % 2 ? 'black' : 'white'} />
        </span>
      </span>
    ))}
  </div>
);
