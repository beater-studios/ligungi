// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountEmail, Me, UserRef, WrappedInvite } from '@ligungi/protocol';
import { rememberPlaying } from '../game/playing.ts';
import { api } from './api.ts';
import { socket } from './socket.ts';
import { createStore } from './store.ts';

/** `moderator`: the user moderates the site, which shows the moderation links and tools. */
export const session = createStore<{ loaded: boolean; user: UserRef | null; moderator: boolean }>({ loaded: false, user: null, moderator: false });

/**
 * The signed-in account's email (`null` signed out or before `/api/me` answers). While `restricted`, the server refuses
 * everything but the email, signing out, the data download and deleting the account, and the site shows why.
 */
export const accountEmail = createStore<AccountEmail | null>(null);

/** The signed-in player's invitation to the year in review, while there is one. */
export const wrappedInvite = createStore<WrappedInvite | null>(null);

export const loadSession = async (): Promise<Me> => {
  const me = await api.get<Me>('/api/me');
  session.set({ loaded: true, user: me.user, moderator: me.moderator });
  accountEmail.set(me.email);
  wrappedInvite.set(me.wrapped);
  rememberPlaying(me.playing);
  return me;
};

/**
 * `code` is the two-factor code, sent with the password again once the server asked for it. A signup also sends the
 * date of birth (`YYYY-MM-DD`), for the server to check the minimum age, and the email with the page's language, for
 * the confirmation link it sends.
 */
export const login = async (
  username: string,
  password: string,
  signup: boolean,
  code?: string,
  details?: { readonly birthDate: string; readonly email: string; readonly lang: string },
): Promise<void> => {
  const { user } = await api.post<{ user: UserRef }>(signup ? '/api/signup' : '/api/login', {
    username,
    password,
    ...(code ? { code } : {}),
    ...(signup && details ? details : {}),
  });
  session.set({ loaded: true, user, moderator: false });
  accountEmail.set(null);
  socket.reset();
  // Whether the account moderates, and its email, come with /api/me.
  await loadSession().catch(() => undefined);
};

export const logout = async (): Promise<void> => {
  await api.post('/api/logout');
  rememberPlaying([]);
  session.set({ loaded: true, user: null, moderator: false });
  accountEmail.set(null);
  wrappedInvite.set(null);
  socket.reset();
};
