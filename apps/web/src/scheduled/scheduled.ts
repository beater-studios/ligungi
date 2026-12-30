// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { serverNow } from '../core/serverClock.ts';
import { formatTimeControl, type ScheduledGameView, type ScheduledPlayer } from '@ligungi/protocol';
import type { Messages } from '../i18n/index.ts';

const MINUTE = 60_000;

/** The day and time in the reader's language and time zone, short enough for a list row. */
export const scheduledShort = (t: Messages, ms: number): string =>
  new Date(ms).toLocaleString(t.locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** "showed up for 7 of 8", once the player has enough scheduled games for it to mean something. */
export const attendanceText = (t: Messages, player: ScheduledPlayer): string | null =>
  player.attendance ? t.scheduled.attendance(player.attendance.attended, player.attendance.total) : null;

/** A rough length for the calendar entry: both clocks used up, with the increment over forty moves each. */
const lengthMinutes = (game: ScheduledGameView): number => {
  const tc = game.settings.timeControl;
  if (!tc) return 60;
  const perPlayer = tc.initial + 40 * (tc.increment + (tc.byoyomi ?? 0));
  return Math.max(15, Math.ceil((2 * perPlayer * 1000) / MINUTE / 5) * 5);
};

const icsDate = (ms: number): string =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Text in an iCalendar value: backslashes, commas, semicolons and line breaks are escaped. */
const icsText = (text: string): string => text.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

/** The game as an iCalendar file (RFC 5545), with an alarm when "I'm here" opens. */
export const icsFile = (t: Messages, game: ScheduledGameView, origin: string, now = serverNow()): string => {
  const url = `${origin}/scheduled/${game.id}`;
  const title = t.scheduled.calendarTitle(t.modes[game.settings.mode], formatTimeControl(game.settings.timeControl));
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ligungi//scheduled games//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:scheduled-${game.id}@${new URL(origin).host}`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(game.startsAt)}`,
    `DURATION:PT${lengthMinutes(game)}M`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(t.scheduled.calendarText(url))}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(title)}`,
    'TRIGGER:-PT10M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
};

/** A link that downloads the calendar file, with no request to the server. */
export const icsHref = (ics: string): string => `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
