// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useNow } from '../arena/arena.ts';
import { EventCard } from '../events/EventCard.tsx';
import { eventsAt } from '../events/events.ts';
import { useT } from '../i18n/index.ts';

/** The events of the site: the one going on or the next, then the others, always from the calendar. */
export const EventsPage = () => {
  const t = useT();
  const events = eventsAt(new Date(useNow(true, 60_000)));
  return (
    <main class="ligungi-page ligungi-events">
      <h1>{t.events.title}</h1>
      {events.map((event) => (
        <EventCard key={event.id} event={event} />
      ))}
    </main>
  );
};
