// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, HOLIDAYS } from '@ligungi/protocol';
import { countdown, useNow } from '../arena/arena.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { holiday } from './holiday.ts';
import { useHolidays } from './useHolidays.ts';

/**
 * On the last day of the year, how long until the first mate of 2027 counts, which is at 0:00 UTC for everyone; on the
 * first one, whether somebody gave it.
 */
export const NewYearStrip = () => {
  const { holiday: h, locale } = useT();
  const festive = useStore(holiday) === 'newYear';
  const left = HOLIDAYS.newYear - useNow(festive);
  const shown = festive && left <= DAY_MS && left > -DAY_MS;
  const started = left <= 0;
  // Until somebody wins the prize, a page left open would go on saying the race is on.
  const view = useHolidays(shown && started, (known) => !known?.firstMate?.player);
  if (!shown) return null;
  const time = new Date(HOLIDAYS.newYear).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const { player = null, pending = false } = view?.firstMate ?? {};
  return (
    <section class="ligungi-card ligungi-live-strip ligungi-new-year">
      <span class="ligungi-live-strip__text">
        <strong role={started ? undefined : 'timer'}>{started ? h.yearStarted : h.yearStartsIn(countdown(left))}</strong>
        <small class="ligungi-live-strip__deadline">
          {!started ? h.raceStarts(time) : player ? h.firstMateWon(player.name) : pending ? h.firstMatePending : h.raceOn}
        </small>
      </span>
      <a class="button" href="/holidays#holiday-first-mate">
        {h.seePrize}
      </a>
    </section>
  );
};
