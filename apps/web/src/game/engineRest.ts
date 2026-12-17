// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ARENA, nextArenaStart, type EngineRest } from '@ligungi/protocol';
import { socket } from '../core/socket.ts';
import { createStore } from '../core/store.ts';
import type { Messages } from '../i18n/index.ts';

/**
 * Whether the engines rest for an Arena (see `EngineRest`), as the server last said over the page's socket: on connecting
 * and at each change, so a page left open stops with the others. Without a connection, the weekly schedule says it.
 */
export const engineRest = createStore<EngineRest | null>(null);

const MINUTE = 60_000;
/** An Arena is over by then, its last games included. */
const LASTS_MS = (ARENA.durationMinutes + ARENA.overtimeMinutes) * MINUTE;

/** What the server said last, and when. */
let told: { readonly rest: EngineRest | null; readonly at: number } = { rest: null, at: 0 };

/**
 * The rest without a connection, or an unplugged computer would have Komugi during an Arena. The Arena the server told of
 * last, else the weekly one, rests the engines from its time until it can only be over; not when the server already said
 * that they no longer rest for it.
 */
export const offlineRest = (now: number, last: { readonly rest: EngineRest | null; readonly at: number }): EngineRest | null => {
  const startsAt = last.rest && now < last.rest.startsAt + LASTS_MS ? last.rest.startsAt : nextArenaStart(now - LASTS_MS);
  if (now < startsAt - ARENA.engineRestMinutes * MINUTE || (!last.rest && last.at >= startsAt)) return null;
  return { stage: now < startsAt ? 'soon' : 'on', arena: last.rest?.startsAt === startsAt ? last.rest.arena : null, startsAt };
};

socket.on((message) => {
  if (message.t !== 'engineRest') return;
  told = { rest: message.rest, at: Date.now() };
  engineRest.set(message.rest);
});
// Without a connection the socket tries again every few seconds, which also keeps this up to date.
socket.status.subscribe(() => {
  if (socket.status.get() === 'open') return;
  const rest = offlineRest(Date.now(), told);
  if (JSON.stringify(rest) !== JSON.stringify(engineRest.get())) engineRest.set(rest);
});

/** When the Arena starts, as a time of the player's day. */
export const restTime = (t: Messages, rest: EngineRest): string => new Date(rest.startsAt).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });
