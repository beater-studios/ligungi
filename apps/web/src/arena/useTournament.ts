// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ServerMessage } from '@ligungi/protocol';
import { useEffect } from 'preact/hooks';
import { api, notFound } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { socket } from '../core/socket.ts';

interface List<V, R> {
  readonly current: V | null;
  readonly recent: readonly R[];
}

/**
 * A tournament followed live: `id` names one, or, without it, the one running or the next, with the latest finished ones.
 * `viewOf` reads it from a message of the socket.
 */
export const useTournament = <V extends { readonly id: string }, R>(
  kind: 'arena' | 'swiss',
  id: string | null,
  viewOf: (message: ServerMessage) => V | null,
) => {
  const { data, error, reload, set } = useLoad<List<V, R>>(`${kind}/${id ?? ''}`, async () =>
    id ? { current: await api.get<V>(`/api/${kind}/${id}`), recent: [] } : api.get<List<V, R>>(`/api/${kind}`),
  );
  const view = data?.current ?? null;
  const setView = (current: V) => set((list) => ({ recent: list?.recent ?? [], current }));
  const followed = id ?? view?.id ?? null;

  useEffect(() => {
    if (!followed) return;
    const unsubscribe = socket.subscribe(`${kind}:${followed}`);
    const off = socket.on((message) => {
      const next = viewOf(message);
      if (next?.id === followed) setView(next);
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [followed, set]);

  const missing = notFound(error) || (data !== null && view === null);
  return { view, setView, recent: data?.recent ?? [], missing, error: missing ? null : error, reload };
};
