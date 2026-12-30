// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color } from '@ligungi/engine';
import type { GameSettings } from '@ligungi/protocol';

/** The color a choice gives, drawn with `random` when it is left to chance. */
export const pickColor = (choice: GameSettings['color'], random: () => number): Color => (choice === 'random' ? (random() < 0.5 ? 'white' : 'black') : choice);
