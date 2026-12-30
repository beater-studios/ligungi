// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FriendView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { usePolling } from '../core/hooks.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';

const REFRESH_MS = 20_000;

/** Online friends first, then those playing, then by name. */
export const sortFriends = (list: readonly FriendView[]): FriendView[] =>
  [...list].sort(
    (a, b) => Number(b.online) - Number(a.online) || Number(Boolean(b.playing)) - Number(Boolean(a.playing)) || a.user.name.localeCompare(b.user.name),
  );

/** Followed players, refreshed periodically while the user is signed in. `error`: why there is no list; a failed refresh keeps the last one. */
export const useFriends = (): { readonly friends: FriendView[] | null; readonly error: Error | null; readonly reload: () => void } => {
  const { user } = useStore(session);
  const [friends, setFriends] = useState<FriendView[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => setFriends(null), [user?.id]);
  usePolling(
    (alive) =>
      api
        .get<FriendView[]>('/api/following')
        .then((list) => {
          if (!alive()) return;
          setFriends(sortFriends(list));
          setError(null);
        })
        .catch((err: Error) => alive() && setError(err)),
    REFRESH_MS,
    [user?.id, asked],
    user !== null,
  );
  return { friends, error: friends ? null : error, reload: () => (setError(null), setAsked((n) => n + 1)) };
};
