// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { serverNow } from '../../core/serverClock.ts';
import { arenaSeason } from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { inActivity } from '../../discord/activity.ts';
import { LINKS } from '../../i18n/content/shared.tsx';
import { useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';

export const SUPPORT_CARD_KEY = 'ligungi.supportCard';
const VISITS_KEY = 'ligungi.visits';

/** Days with a visit before the card shows: by then a player knows the site well enough to judge whether to help. */
export const SUPPORT_AFTER_DAYS = 5;

type Visits = { readonly days: number; readonly last: string };

const readVisits = (): Visits => {
  try {
    const value = JSON.parse(localStorage.getItem(VISITS_KEY) ?? 'null') as Partial<Visits> | null;
    return typeof value?.days === 'number' && typeof value.last === 'string' ? { days: value.days, last: value.last } : { days: 0, last: '' };
  } catch {
    return { days: 0, last: '' };
  }
};

/**
 * Counts the days this browser opened the site, kept only in this browser and never sent: just how many days, and
 * the last one, so the support card waits for a returning player.
 */
export const recordVisit = (now: number = serverNow()): void => {
  const today = new Date(now).toISOString().slice(0, 10);
  const visits = readVisits();
  if (visits.last === today || visits.days >= SUPPORT_AFTER_DAYS) return;
  try {
    localStorage.setItem(VISITS_KEY, JSON.stringify({ days: visits.days + 1, last: today }));
  } catch {}
};

/** Closing it holds for the current Arena season only, so a player who closed it sees it once more each season. */
const dismissed = (season: string): boolean => {
  try {
    return localStorage.getItem(SUPPORT_CARD_KEY) === season;
  } catch {
    return false;
  }
};

/** The card itself, also shown on the design page. */
export const SupportCardView = ({ onClose }: { onClose: () => void }) => {
  const s = useT().home.support;
  return (
    <section class="ligungi-card ligungi-home__support" aria-labelledby="home-support-title">
      <button type="button" class="ligungi-home__support-close" aria-label={s.close} title={s.close} data-icon={icons.X} onClick={onClose} />
      <div class="ligungi-home__support-head">
        <span class="ligungi-home__support-icon" data-icon={icons.Heart} aria-hidden="true" />
        <h2 id="home-support-title">{s.title}</h2>
      </div>
      <p>{s.text}</p>
      <a class="button ligungi-home__support-go" href={LINKS.support} target="_blank" rel="noopener noreferrer">
        {s.go}
      </a>
    </section>
  );
};

/**
 * Asks returning players to help pay for the site: shown from the fifth day this browser visits it, never inside the
 * Discord Activity, and closed with the X until the next Arena season. A newcomer does not know the site yet, so it waits.
 */
export const SupportCard = () => {
  const [season] = useState(() => arenaSeason(serverNow()));
  const [hidden, setHidden] = useState(() => inActivity || dismissed(season) || readVisits().days < SUPPORT_AFTER_DAYS);
  if (hidden) return null;
  const close = () => {
    try {
      localStorage.setItem(SUPPORT_CARD_KEY, season);
    } catch {}
    setHidden(true);
  };
  return <SupportCardView onClose={close} />;
};
