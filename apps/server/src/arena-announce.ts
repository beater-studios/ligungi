// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ARENA, type UserRef } from '@ligungi/protocol';
import type { ArenaEvent } from './arenas.ts';

/** A message for the Discord channel: its text and who it may mention. */
export interface ArenaMessage {
  readonly content: string;
  readonly roles: readonly string[];
  readonly users: readonly string[];
}

const ORDINALS = ['1st', '2nd', '3rd'];

/** A season's name in English: "Season 0", then "the Q1 2027 season". */
const seasonName = (season: string): string => {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(season);
  return quarter ? `the Q${quarter[2]} ${quarter[1]} season` : 'Season 0';
};

/** The weekly Arena's clock and length, as the announcements say them: "10+5", "2 hours". */
const clock = `${ARENA.timeControl.initial / 60}+${ARENA.timeControl.increment}`;
const hours = ARENA.durationMinutes / 60;
const length = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? '' : 's'}` : `${ARENA.durationMinutes} minutes`;

/** Discord shows `<t:…:F>` in each reader's own time zone and language. */
const when = (at: number, style: 'F' | 't' = 'F') => `<t:${Math.floor(at / 1000)}:${style}>`;

/**
 * The text the bot posts, in English (the server's main language). Players who linked their Discord account are
 * mentioned; the others are named as on the site. `discordId` returns the linked account, if any.
 */
export const arenaMessage = (event: ArenaEvent, origin: string, roleId: string | null, discordId: (userId: string) => string | null): ArenaMessage => {
  const users: string[] = [];
  const name = (user: UserRef) => {
    const id = discordId(user.id);
    if (!id) return user.name;
    users.push(id);
    return `<@${id}>`;
  };
  if (event.kind === 'season') {
    const champion = name(event.champion);
    const best = event.counted === 1 ? 'their best Arena' : `their best ${event.counted} Arenas`;
    const title = seasonName(event.season);
    return {
      content: `${title.charAt(0).toUpperCase()}${title.slice(1)} is over! ${champion} is the season champion, with ${event.points} points from ${best}, among ${event.players} players.\nFull standings: ${origin}/arena/season/${event.season}`,
      roles: [],
      users,
    };
  }
  const link = `${origin}/arena/${event.arena}`;
  switch (event.kind) {
    case 'soon': {
      const ping = roleId ? `<@&${roleId}> ` : '';
      const joined = event.joined === 1 ? '1 player is in so far' : `${event.joined} players are in so far`;
      return {
        content: `${ping}The Weekly Arena starts in 1 hour, at ${when(event.startsAt, 't')}.\nAdvanced · ${clock} · ${length} · rated. ${joined}.\nJoin: ${link}`,
        roles: roleId ? [roleId] : [],
        users,
      };
    }
    case 'started':
      return { content: `The Weekly Arena has started with ${event.joined} players! Jump in anytime in the next ${length}: ${link}`, roles: [], users };
    case 'canceled': {
      const next = event.next ? ` See you next time, ${when(event.next)}.` : '';
      const joined = event.joined === 1 ? '1 player joined' : `${event.joined} players joined`;
      return { content: `This week's Arena did not start: ${joined}, and it needs 4.${next}\nUp for a game now? ${origin}`, roles: [], users };
    }
    case 'finished': {
      const lines = [`Weekly Arena results, ${event.players} players:`];
      for (const place of event.podium) lines.push(`${ORDINALS[place.rank - 1] ?? `${place.rank}th`} ${name(place.user)}, ${place.score} points`);
      if (event.champion) lines.push(`${name(event.champion)} is this week's Weekly Champion. Congratulations!`);
      lines.push(`Full standings: ${link}`);
      if (event.next) lines.push(`Next Arena: ${when(event.next)}`);
      return { content: lines.join('\n'), roles: [], users: [...new Set(users)] };
    }
  }
};
