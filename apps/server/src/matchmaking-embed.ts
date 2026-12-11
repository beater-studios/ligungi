// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AfterDraft } from '@ligungi/engine';
import { formatTimeControl, type Attendance, type GameSettings, type ScheduledStatus } from '@ligungi/protocol';

const MODES = { intro: 'Introductory', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' } as const;
const COLORS = { white: 'White', black: 'Black', random: 'Random' } as const;

/** Blue while a game waits for an opponent, gold for a scheduled one, green once it is taken or under way, grey once closed. */
const TONE = { open: 0x3692e7, scheduled: 0xd9a441, taken: 0x629924, closed: 0x7d8590 } as const;

/** What a post shows, kept with it so each later edit draws the same game. */
export type PostPayload =
  | { readonly kind: 'seek'; readonly discordId: string; readonly settings: GameSettings; readonly rating: number; readonly provisional: boolean }
  | {
      readonly kind: 'scheduled';
      readonly discordId: string;
      readonly settings: GameSettings;
      readonly startsAt: number;
      readonly rating: number;
      readonly provisional: boolean;
      readonly attendance: Attendance | null;
    };

/** A seek's post: open, started (with its game) or closed (taken by nobody: canceled, expired or its player left). */
export type SeekPostState = 'open' | 'started' | 'closed';

const clock = (settings: GameSettings): string =>
  settings.daysPerMove ? `${settings.daysPerMove} days per move` : settings.timeControl ? formatTimeControl(settings.timeControl) : 'No clock';
const AFTER_DRAFT_TEXT: Readonly<Record<AfterDraft, string>> = {
  first: 'first player moves first',
  second: 'second player moves first',
  finishedFirst: 'who finished the draft first moves first',
  finishedLast: 'who finished the draft last moves first',
};

/** The unofficial rules of a casual game come last, so whoever joins from Discord knows what they play. */
const title = (settings: GameSettings): string =>
  [
    MODES[settings.mode],
    clock(settings),
    settings.rated ? 'Rated' : 'Casual',
    ...(settings.blindDraft ? ['blind draft'] : []),
    ...(settings.fullDraft ? ['full draft'] : []),
    ...(settings.freeDraft ? ['free draft'] : []),
    ...(settings.doneWithLast ? ['done with the last piece'] : []),
    ...(settings.afterDraft !== 'first' ? [AFTER_DRAFT_TEXT[settings.afterDraft]] : []),
    ...(settings.partialBetrayal ? ['partial betrayal'] : []),
    ...(settings.randomFirst ? ['first player drawn'] : []),
  ].join(' · ');
const rating = (payload: PostPayload) => ({ name: 'Rating', value: `${payload.rating}${payload.provisional ? '?' : ''}`, inline: true });
const footer = (scheduled: boolean) => ({ text: `Posted from ligungi.org · Create a game${scheduled ? ' > Schedule for later' : ''} > Post on Discord` });

/**
 * The embed of a game posted in the matchmaking channel, in English like the bot's other posts. The player's @ shows
 * in the description, where Discord makes it clickable; an embed never notifies anyone. The opponent is never named:
 * only the player who posted chose to be shown.
 */
export const seekEmbed = (payload: PostPayload, state: SeekPostState, gameId: string | null, ref: string, createdAt: number, origin: string) => {
  const { settings } = payload;
  const correspondence = Boolean(settings.daysPerMove);
  const base = { title: title(settings), footer: footer(false), timestamp: new Date(createdAt).toISOString() };
  if (state === 'started' && gameId)
    return {
      ...base,
      color: TONE.taken,
      author: { name: 'Game started · ligungi.org' },
      url: `${origin}/${gameId}`,
      description: `<@${payload.discordId}> found an opponent.\n**[Watch the game](${origin}/${gameId})**`,
    };
  if (state !== 'open') return { ...base, color: TONE.closed, author: { name: 'No longer open · ligungi.org' }, description: 'This game is no longer open.' };
  const join = `${origin}/?join=${ref}`;
  return {
    ...base,
    color: TONE.open,
    author: { name: `${correspondence ? 'Open correspondence game' : 'Open game'} · ligungi.org` },
    url: join,
    description: `<@${payload.discordId}> is looking for an opponent${correspondence ? ', one move at a time over days' : ''}.\n**[Join the game](${join})**`,
    fields: [
      rating(payload),
      { name: correspondence ? 'Time' : 'Clock', value: clock(settings), inline: true },
      { name: 'Color', value: COLORS[settings.color], inline: true },
    ],
  };
};

export const scheduledEmbed = (payload: PostPayload, status: ScheduledStatus, gameId: string | null, ref: string, createdAt: number, origin: string) => {
  const { settings } = payload;
  const at = payload.kind === 'scheduled' ? Math.floor(payload.startsAt / 1000) : 0;
  const when = `<t:${at}:F> (<t:${at}:R>)`;
  const page = `${origin}/scheduled/${ref}`;
  const base = { title: title(settings), footer: footer(true), timestamp: new Date(createdAt).toISOString() };
  const fields = [
    rating(payload),
    { name: 'Clock', value: clock(settings), inline: true },
    ...(payload.kind === 'scheduled' && payload.attendance
      ? [{ name: 'Showed up', value: `${payload.attendance.attended} of ${payload.attendance.total}`, inline: true }]
      : []),
  ];
  if (status === 'started' && gameId)
    return {
      ...base,
      color: TONE.taken,
      author: { name: 'Game started · ligungi.org' },
      url: `${origin}/${gameId}`,
      description: `<@${payload.discordId}>'s scheduled game is being played.\n**[Watch the game](${origin}/${gameId})**`,
    };
  if (status === 'full')
    return {
      ...base,
      color: TONE.taken,
      author: { name: 'Scheduled game, seat taken · ligungi.org' },
      url: page,
      description: `<@${payload.discordId}> has an opponent for ${when}.\n**[See the game](${page})**`,
      fields,
    };
  if (status !== 'open')
    return { ...base, color: TONE.closed, author: { name: 'Canceled · ligungi.org' }, description: 'This scheduled game did not take place.' };
  return {
    ...base,
    color: TONE.scheduled,
    author: { name: 'Scheduled game · ligungi.org' },
    url: page,
    description: `<@${payload.discordId}> is looking for an opponent on ${when}.\n**[Sign up](${page})**: the first to sign up gets the game.`,
    fields,
  };
};
