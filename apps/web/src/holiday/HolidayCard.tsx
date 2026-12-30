// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { HOLIDAY_GIFTS } from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { Swatch } from '../prefs/appearanceOptions.tsx';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { holiday, offeredBoards, type Holiday } from './holiday.ts';
import { HOLIDAY_BOARD_FACES } from './looks.ts';
import { useHolidays } from './useHolidays.ts';

export const HOLIDAY_CARD_KEY = 'ligungi.holidayCard';

const closedFor = (): string | null => {
  try {
    return localStorage.getItem(HOLIDAY_CARD_KEY);
  } catch {
    return null;
  }
};

/** Invites the player to dress the site up; each holiday asks once, until closed in this browser. */
export const HolidayCard = () => {
  const t = useT();
  const now = useStore(holiday);
  const { user } = useStore(session);
  const [closed, setClosed] = useState<string | null>(closedFor);
  const shown = now !== null && closed !== now;
  const view = useHolidays(shown && user !== null);
  if (!shown) return null;
  const close = (which: Holiday) => {
    setClosed(which);
    try {
      localStorage.setItem(HOLIDAY_CARD_KEY, which);
    } catch {}
  };
  return (
    <section class="ligungi-card ligungi-home__holiday" aria-labelledby="home-holiday-title">
      <button
        type="button"
        class="ligungi-home__holiday-close"
        aria-label={t.common.close}
        title={t.common.close}
        data-icon={icons.X}
        onClick={() => close(now)}
      />
      <h2 id="home-holiday-title">{t.holiday.titles[now]}</h2>
      <p>{t.holiday.card}</p>
      <p class="ligungi-home__holiday-boards">
        {offeredBoards(now).map((board) => (
          <Swatch key={board} faces={HOLIDAY_BOARD_FACES[board]} />
        ))}
      </p>
      {user && (
        <p class={view ? undefined : 'ligungi-home__pending'}>
          {t.holiday.cardProgress(view?.gifts.filter((gift) => view.earned.includes(gift.id)).length ?? 0, view?.gifts.length ?? HOLIDAY_GIFTS.length)}
        </p>
      )}
      <a class="button" href="/holidays">
        {t.holiday.try}
      </a>
    </section>
  );
};
