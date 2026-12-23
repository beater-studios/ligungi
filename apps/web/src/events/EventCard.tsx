// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from 'preact/hooks';
import { useNow } from '../arena/arena.ts';
import { useStore } from '../core/store.ts';
import { EmblemPicture } from '../emblems/Emblem.tsx';
import { holiday } from '../holiday/holiday.ts';
import { useT } from '../i18n/index.ts';
import { ANNOUNCE_DAYS, eventsAt, type EventView } from './events.ts';

const UNITS = [
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
] as const;

/** Days, hours, minutes and seconds, each number over its name in the reader's language. */
export const Countdown = ({ ms, small = false }: { readonly ms: number; readonly small?: boolean }) => {
  const { locale } = useT();
  let rest = Math.max(0, Math.ceil(ms / 1000));
  return (
    <p class={`ligungi-countdown${small ? ' ligungi-countdown--small' : ''}`} role="timer">
      {UNITS.map(([unit, seconds]) => {
        const value = Math.floor(rest / seconds);
        rest %= seconds;
        const parts = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long', useGrouping: false }).formatToParts(value);
        return (
          <span key={unit}>
            <b>{parts.find(({ type }) => type === 'integer')?.value}</b> <small>{parts.find(({ type }) => type === 'unit')?.value}</small>
          </span>
        );
      })}
    </p>
  );
};

/** One event: how long until it starts, or that it is on, with a link to its page. */
export const EventCard = ({ event, heading: Heading = 'h2' }: { readonly event: EventView; readonly heading?: 'h1' | 'h2' }) => {
  const t = useT();
  const words = t.events;
  const { name, text } = words.list[event.id];
  const now = useNow();
  // The page is also drawn at build time, for crawlers, when nobody knows the date it will be read on.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  // For the holidays the site's own answer counts more than the calendar: a moderator may have turned them off, or it is a preview.
  const festive = useStore(holiday) !== null;
  const on = event.id === 'holidays' ? festive : event.running;
  // The days of UTC the events are set in.
  const day = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <section class="ligungi-card ligungi-event">
      {ready && <span class={`ligungi-event__state${on ? ' is-on' : ''}`}>{on ? words.on : event.running ? words.paused : words.next}</span>}
      <Heading>{name}</Heading>
      <p class="ligungi-event__dates">{event.to ? words.dates(day.format(event.from), day.format(event.to)) : day.format(event.from)}</p>
      <p class="ligungi-event__pictures" aria-hidden="true">
        <EmblemPicture emblem={{ symbol: 'tree', color: 'fir', pattern: 'plain', frame: 'lights' }} size={64} />
        <EmblemPicture emblem={{ symbol: 'gift', color: 'berry', pattern: 'plain', frame: 'plain' }} size={64} />
        <EmblemPicture emblem={{ symbol: 'mochi', color: 'vermilion', pattern: 'plain', frame: 'shimenawa' }} size={64} />
      </p>
      <p>{text}</p>
      {on ? (
        <a class="button" href={event.href}>
          {words.open}
        </a>
      ) : (
        !event.running && (
          <div class={ready ? undefined : 'ligungi-home__pending'}>
            <Countdown ms={event.from.getTime() - now} />
          </div>
        )
      )}
    </section>
  );
};

/** On the home page, the next event from a few days before it starts, until it does. */
export const NextEventCard = () => {
  const t = useT();
  const now = useNow();
  const festive = useStore(holiday) !== null;
  const event = eventsAt(new Date(now))[0];
  if (!event || event.running || festive || event.from.getTime() - now > ANNOUNCE_DAYS * 86_400_000) return null;
  const { name } = t.events.list[event.id];
  return (
    <section class="ligungi-card ligungi-home__event" aria-labelledby="home-event-title">
      <span class="ligungi-event__state">{t.events.next}</span>
      <h2 id="home-event-title">{name}</h2>
      <Countdown ms={event.from.getTime() - now} small />
      <a class="button" href={event.href}>
        {t.events.see}
      </a>
    </section>
  );
};
