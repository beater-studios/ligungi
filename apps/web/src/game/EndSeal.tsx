// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Outcome } from '@ligungi/engine';
import { END_SEALS, SEAL_HEIGHT } from './endSeals.ts';

/**
 * The seal of how a game ended, drawn as a red stamp. Decoration: the text beside it says the same, translated.
 * `stamped`: the game ended just now, so it comes down on the card.
 */
export const EndSeal = ({ reason, stamped = false }: { readonly reason: Outcome['reason']; readonly stamped?: boolean }) => {
  const seal = END_SEALS[reason];
  if (!seal) return null;
  const { word, reading, width, path } = seal;
  return (
    <span class={`ligungi-end-seal${stamped ? ' is-stamped' : ''}`} title={`${word} (${reading})`} aria-hidden="true">
      <svg viewBox={`0 0 ${width} ${SEAL_HEIGHT}`}>
        <rect width={width} height={SEAL_HEIGHT} rx="6" />
        <rect class="ligungi-end-seal__edge" x="3.5" y="3.5" width={width - 7} height={SEAL_HEIGHT - 7} rx="3.5" />
        <path d={path} />
      </svg>
    </span>
  );
};
