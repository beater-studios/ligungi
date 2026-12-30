// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ARENA, SWISS, nextArenaStart, nextSwissStart, type EngineRest } from '@ligungi/protocol';
import { serverNow } from '../core/serverClock.ts';
import { socket } from '../core/socket.ts';
import { createStore } from '../core/store.ts';
import type { Messages } from '../i18n/index.ts';

/**
 * Whether the engines rest for a tournament, the weekly Arena or the Swiss (see `EngineRest`), as the server last said
 * over the page's socket: on connecting and at each change, so a page left open stops with the others. Without a
 * connection, the tournaments' schedules say it.
 */
export const engineRest = createStore<EngineRest | null>(null);

const MINUTE = 60_000;

/** Each tournament's schedule: its next start, how long before it the engines rest, and when it is over for sure. */
const SCHEDULES = [
  {
    kind: 'arena',
    next: nextArenaStart,
    before: ARENA.engineRestMinutes * MINUTE,
    // An Arena is over by then, its last games included.
    lasts: (ARENA.durationMinutes + ARENA.overtimeMinutes) * MINUTE,
  },
  { kind: 'swiss', next: nextSwissStart, before: SWISS.engineRestMinutes * MINUTE, lasts: SWISS.lastsMinutes * MINUTE },
] as const;

/** What the server said last, and when. */
let told: { readonly rest: EngineRest | null; readonly at: number } = { rest: null, at: 0 };

/**
 * The rest without a connection, or an unplugged computer would have Komugi during a tournament. For each schedule, the
 * tournament the server told of last, else the next one on the schedule, rests the engines from its time until it can
 * only be over; not when the server already said, after its start, that they no longer rest for it. A tournament under
 * way goes before one about to start.
 */
export const offlineRest = (now: number, last: { readonly rest: EngineRest | null; readonly at: number }): EngineRest | null => {
  const rests = SCHEDULES.flatMap(({ kind, next, before, lasts }): EngineRest[] => {
    const mine = last.rest?.kind === kind ? last.rest : null;
    const startsAt = mine && now < mine.startsAt + lasts ? mine.startsAt : next(now - lasts);
    if (now < startsAt - before || (!mine && last.at >= startsAt)) return [];
    return [{ stage: now < startsAt ? 'soon' : 'on', kind, id: mine?.startsAt === startsAt ? mine.id : null, startsAt }];
  });
  return rests.find((rest) => rest.stage === 'on') ?? rests[0] ?? null;
};

socket.on((message) => {
  if (message.t !== 'engineRest') return;
  told = { rest: message.rest, at: serverNow() };
  engineRest.set(message.rest);
});
// Without a connection the socket tries again every few seconds, which also keeps this up to date.
socket.status.subscribe(() => {
  if (socket.status.get() === 'open') return;
  const rest = offlineRest(serverNow(), told);
  if (JSON.stringify(rest) !== JSON.stringify(engineRest.get())) engineRest.set(rest);
});

/** When the tournament starts, as a time of the player's day. */
export const restTime = (t: Messages, rest: EngineRest): string => new Date(rest.startsAt).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });

/** The page of the tournament the engines rest for. */
export const restPath = (rest: EngineRest | null): string => {
  const kind = rest?.kind ?? 'arena';
  return rest?.id ? `/${kind}/${rest.id}` : `/${kind}`;
};

/** The link to that page: "See the Arena", "See the Swiss". */
export const restLink = (t: Messages, rest: EngineRest | null): string => (rest?.kind === 'swiss' ? t.computer.rest.swiss : t.computer.rest.arena);
