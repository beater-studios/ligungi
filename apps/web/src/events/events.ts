// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { HOLIDAY_DATES } from '../holiday/holiday.ts';

export type EventId = 'holidays';

/** How many days before an event the home page starts counting down to it. */
export const ANNOUNCE_DAYS = 7;

interface SeasonalEvent {
  readonly id: EventId;
  readonly href: string;
  /** Programmed dates (`YYYY-MM-DD`, both included, days of UTC, the same moment for every player), the earliest first. */
  readonly editions: ReadonlyArray<{ readonly from: string; readonly to: string }>;
}

/**
 * The events of the site that come once a year. The page of events and the countdowns follow this list by themselves. The
 * dates of the holidays are the protocol's (`HOLIDAYS`), since the server follows them too: next year's are set there.
 */
const EVENTS: readonly SeasonalEvent[] = [{ id: 'holidays', href: '/holidays', editions: [HOLIDAY_DATES] }];

export interface EventView {
  readonly id: EventId;
  readonly href: string;
  readonly running: boolean;
  readonly from: Date;
  /** Null while next year's dates are not set, and only its first day is expected. */
  readonly to: Date | null;
}

const dayOf = (text: string, yearsLater = 0): Date => {
  const [year, month, day] = text.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year + yearsLater, month - 1, day));
};
const dayAfter = (date: Date): Date => new Date(date.getTime() + 86_400_000);

const viewOf = ({ id, href, editions }: SeasonalEvent, now: Date): EventView => {
  for (const edition of editions) {
    const from = dayOf(edition.from);
    const to = dayOf(edition.to);
    if (now < dayAfter(to)) return { id, href, running: now >= from, from, to };
  }
  // No date set yet: it comes back on the same day of the year, so that day is what there is to say.
  const last = editions[editions.length - 1]!;
  let years = 1;
  while (dayOf(last.from, years) <= now) years++;
  return { id, href, running: false, from: dayOf(last.from, years), to: null };
};

/** Every event, the ones going on first and then the soonest. */
export const eventsAt = (now: Date, events: readonly SeasonalEvent[] = EVENTS): EventView[] =>
  events.map((event) => viewOf(event, now)).sort((a, b) => Number(b.running) - Number(a.running) || a.from.getTime() - b.from.getTime());
