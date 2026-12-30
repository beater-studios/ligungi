// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useHiddenPieces, type Training } from './pieceVisibility.ts';
import { prefs } from './prefs.ts';
import { useStore } from '../core/store.ts';
import { ONE_COLUMN, UPRIGHT, useMediaQuery } from '../core/useMediaQuery.ts';

/**
 * How a tapped tower is shown on a phone or a tablet held upright, from the preference: a balloon next to the square or
 * a strip under the board. Elsewhere the side panel shows the hovered tower, so neither is used. With the pieces hidden
 * for training, neither shows what the pieces are (unless peeking is allowed), as the side panel does.
 */
export const useTowerTap = (training: Training): { balloon: boolean; strip: boolean } => {
  const { towerTap } = useStore(prefs);
  const { secret } = useHiddenPieces(training);
  const phone = useMediaQuery(ONE_COLUMN);
  const tablet = useMediaQuery(UPRIGHT);
  const allowed = (phone || tablet) && !secret;
  return { balloon: allowed && towerTap === 'balloon', strip: allowed && towerTap === 'strip' };
};
