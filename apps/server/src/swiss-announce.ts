// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SWISS, formatTimeControl, type UserRef } from '@ligungi/protocol';
import type { ArenaMessage } from './arena-announce.ts';
import type { SwissEvent } from './swiss.ts';

const ORDINALS = ['1st', '2nd', '3rd'];

/** Discord shows `<t:…:F>` in each reader's own time zone and language. */
const when = (at: number, style: 'F' | 't' = 'F') => `<t:${Math.floor(at / 1000)}:${style}>`;

/** Points as the standings show them: "3", "2.5". */
const points = (value: number) => `${value} point${value === 1 ? '' : 's'}`;

/**
 * The text the bot posts in the tournaments channel, in English, as for the Arena. Players who linked their Discord
 * account are mentioned; the others are named as on the site.
 */
export const swissMessage = (event: SwissEvent, origin: string, roleId: string | null, discordId: (userId: string) => string | null): ArenaMessage => {
  const users: string[] = [];
  const name = (user: UserRef) => {
    const id = user.deleted ? null : discordId(user.id);
    if (!id) return user.name;
    users.push(id);
    return `<@${id}>`;
  };
  const link = `${origin}/swiss/${event.swiss}`;
  switch (event.kind) {
    case 'soon': {
      const ping = roleId ? `<@&${roleId}> ` : '';
      const joined = event.joined === 1 ? '1 player is in so far' : `${event.joined} players are in so far`;
      return {
        content: `${ping}The Swiss tournament starts in 1 hour, at ${when(event.startsAt, 't')}.\nAdvanced · ${formatTimeControl(event.timeControl)} · ${SWISS.rounds} rounds · rated. Join before the start: every round pairs everyone, so be there for all ${SWISS.rounds}. ${joined}.\nJoin: ${link}`,
        roles: roleId ? [roleId] : [],
        users,
      };
    }
    case 'canceled': {
      const next = event.next ? ` See you next time, ${when(event.next)}.` : '';
      const joined = event.joined === 1 ? '1 player joined' : `${event.joined} players joined`;
      // With enough players, only the site being down at its time keeps a Swiss from starting.
      const why = event.joined >= SWISS.minPlayers ? 'the site was down at its time, sorry about that' : `${joined}, and it needs ${SWISS.minPlayers}`;
      return {
        content: `The Swiss tournament did not start: ${why}.${next}\nUp for a game now? ${origin}`,
        roles: [],
        users,
      };
    }
    case 'finished': {
      const rounds = event.rounds === 1 ? '1 round' : `${event.rounds} rounds`;
      const lines = [`Swiss tournament results, ${event.players} players, ${rounds}:`];
      for (const place of event.podium) lines.push(`${ORDINALS[place.rank - 1] ?? `${place.rank}th`} ${name(place.user)}, ${points(place.points)}`);
      lines.push(`Full standings: ${link}`);
      if (event.next) lines.push(`Next Swiss: ${when(event.next)}`);
      return { content: lines.join('\n'), roles: [], users: [...new Set(users)] };
    }
  }
};
