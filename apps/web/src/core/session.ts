// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountEmail, Me, UserRef, WrappedInvite } from '@ligungi/protocol';
import { rememberPlaying } from '../game/playing.ts';
import { forgetKomugiComparisons } from '../mod/komugiStore.ts';
import { api } from './api.ts';
import { noteServerTime } from './serverClock.ts';
import { socket } from './socket.ts';
import { createStore } from './store.ts';

export interface Session {
  readonly loaded: boolean;
  readonly user: UserRef | null;
  /** The user moderates the site, which shows the moderation links and tools. */
  readonly moderator: boolean;
  /**
   * The server has not said who is signed in (no connection, or it is restarting): the page shows as signed out
   * meanwhile, but nothing may take the player for a guest for good.
   */
  readonly unknown?: true;
}

export const session = createStore<Session>({ loaded: false, user: null, moderator: false });

/**
 * The signed-in account's email (`null` signed out or before `/api/me` answers). While `restricted`, the server refuses
 * everything but the email, signing out, the data download and deleting the account, and the site shows why.
 */
export const accountEmail = createStore<AccountEmail | null>(null);

/** The signed-in player's invitation to the year in review, while there is one. */
export const wrappedInvite = createStore<WrappedInvite | null>(null);

/** How long the answer about the account can stand in for asking again, for the page that opens right after it. */
const FRESH_MS = 10_000;
let latest: { readonly me: Me; readonly at: number } | null = null;
export const freshMe = (): Me | null => (latest && performance.now() - latest.at < FRESH_MS ? latest.me : null);

/** Counts what tells who is signed in: each question to the server, a sign-in and a sign-out. */
let count = 0;
/** The latest of them the page shows, so an answer that comes late does not undo what came after it was asked for. */
let shown = 0;
const noteAccount = (): void => {
  shown = ++count;
  latest = null;
};

export const loadSession = async (): Promise<Me> => {
  const number = ++count;
  const asked = performance.now();
  const me = await api.get<Me>('/api/me');
  noteServerTime(me.now, performance.now() - asked);
  if (number < shown) return me;
  shown = number;
  latest = { me, at: performance.now() };
  if (!me.moderator) forgetKomugiComparisons();
  session.set({ loaded: true, user: me.user, moderator: me.moderator });
  accountEmail.set(me.email);
  wrappedInvite.set(me.wrapped);
  rememberPlaying(me.playing);
  return me;
};

/** How long the page waits for the server before opening without knowing who is signed in. */
const ANSWER_MS = 5_000;

/** `loadSession`, given up on when it takes too long: the page goes on, and the answer still counts when it comes. */
export const loadSessionSoon = (): Promise<Me> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('No answer yet')), ANSWER_MS);
  });
  return Promise.race([loadSession(), late]).finally(() => clearTimeout(timer));
};

const RETRY_MS = 1_000;
const RETRY_MAX_MS = 30_000;

/**
 * The page opens though the server did not say who is signed in, and keeps asking: at growing intervals, and as soon as
 * the socket connects.
 */
export const openUnanswered = (): void => {
  if (session.get().loaded && !session.get().unknown) return;
  session.set({ loaded: true, user: null, moderator: false, unknown: true });
  let delay = RETRY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking = false;
  const ask = async (): Promise<void> => {
    if (asking) return;
    asking = true;
    clearTimeout(timer);
    await loadSessionSoon().catch(() => undefined);
    asking = false;
    if (!session.get().unknown) return;
    timer = setTimeout(ask, delay);
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  };
  const unwatch = socket.status.subscribe(() => {
    if (socket.status.get() === 'open') void ask();
  });
  const stop = session.subscribe(() => {
    if (session.get().unknown) return;
    clearTimeout(timer);
    unwatch();
    stop();
  });
  timer = setTimeout(ask, delay);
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
  noteAccount();
  session.set({ loaded: true, user, moderator: false });
  accountEmail.set(null);
  socket.reset();
  // Whether the account moderates, and its email, come with /api/me.
  await loadSession().catch(() => undefined);
};

/** What the page shows once the server ended the session: nothing of the account is left on it. */
export const showSignedOut = (): void => {
  noteAccount();
  forgetKomugiComparisons();
  rememberPlaying([]);
  session.set({ loaded: true, user: null, moderator: false });
  accountEmail.set(null);
  wrappedInvite.set(null);
  socket.reset();
};

export const logout = async (): Promise<void> => {
  await api.post('/api/logout');
  showSignedOut();
};
