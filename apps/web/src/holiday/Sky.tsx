// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useStore } from '../core/store.ts';
import { prefs } from '../prefs/prefs.ts';
import { holiday } from './holiday.ts';

/** Snow or fireworks behind the page. The styles hide it on the screens with a board. */
export const HolidaySky = () => {
  const now = useStore(holiday);
  const { holidayDecor } = useStore(prefs);
  if (!now || !holidayDecor) return null;
  return (
    <div class={`ligungi-sky ligungi-sky--${now}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
};
