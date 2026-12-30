// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameView, ServerMessage } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { useLoad } from '../../core/load.ts';
import { errorText, getT } from '../../i18n/index.ts';
import { socket } from '../../core/socket.ts';
import { playSound } from '../../sound.ts';

/** The clocks run from the moment the game arrived. */
const received = (view: GameView) => ({ view, at: performance.now() });

/**
 * Whether the server refused something of this game. The socket is one for the whole site, so what another part of the
 * page asked for may be refused on it too; only a page that sends too much is told so without a game.
 */
export const refusedIn = (game: string, message: ServerMessage): message is Extract<ServerMessage, { t: 'error' }> =>
  message.t === 'error' && (message.game === game || (message.game === undefined && message.code === 'tooManyAttempts'));

/**
 * The game `id` as the server sends it: loaded once, then each change over the socket, with how many watch it. `onNotice`
 * shows what the server refused, with a sound; a page that only shows the game (a streaming overlay) leaves it out.
 */
export const useGameSocket = (id: string, onNotice?: (text: string) => void) => {
  const { data, error, reload, set } = useLoad(id, async () => received(await api.get<GameView>(`/api/games/${id}`)));
  /** How many people watch the game besides its players, once the socket says. */
  const [spectators, setSpectators] = useState(0);

  useEffect(() => {
    setSpectators(0);
    const unsubscribe = socket.subscribe(`game:${id}`);
    const off = socket.on((message) => {
      if (message.t === 'game' && message.game.id === id) {
        set(() => received(message.game));
      } else if (message.t === 'spectators' && message.game === id) {
        setSpectators(message.count);
      } else if (onNotice && refusedIn(id, message)) {
        onNotice(errorText(getT(), message.code, message.message));
        playSound('error');
      }
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [id, set]);

  return { view: data?.view ?? null, receivedAt: data?.at ?? 0, error, reload, spectators };
};
