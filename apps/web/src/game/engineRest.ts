// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { EngineRest } from '@ligungi/protocol';
import { socket } from '../core/socket.ts';
import { createStore } from '../core/store.ts';
import type { Messages } from '../i18n/index.ts';

/**
 * Whether the engines rest for an Arena (see `EngineRest`), as the server last said over the page's socket: on connecting
 * and at each change, so a page left open stops with the others. Without a connection nothing is known, and they work.
 */
export const engineRest = createStore<EngineRest | null>(null);

socket.on((message) => {
  if (message.t === 'engineRest') engineRest.set(message.rest);
});

/** When the Arena starts, as a time of the player's day. */
export const restTime = (t: Messages, rest: EngineRest): string => new Date(rest.startsAt).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });
