// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { EPHEMERAL_SESSION, verifyPassword, type Sessions } from '../auth.ts';
import { HttpError, type Context } from '../http.ts';
import type { LoginGuard } from '../login-guard.ts';
import type { UserRecord, Users } from '../users.ts';

/** The signed-in user's id; a request without a session user is refused with `loginRequired`. */
export const requireUser = (ctx: Context): string => {
  if (!ctx.session.userId) throw new HttpError('loginRequired');
  return ctx.session.userId;
};

/**
 * Refuses, as if signed out, what the page made as `account` when the session is now someone else's: another tab may have
 * signed in as another account. A request that names no account is taken as the session's.
 */
export const requireAccount = (userId: string, account: unknown): void => {
  if (account !== undefined && account !== userId) throw new HttpError('loginRequired');
};

/**
 * Refuses a read of a large part of the games once its session or its address asked for too many. A request without a
 * session gets a new throwaway one every time, so it counts by its address alone.
 */
export const requireSearch = ({ searchLimiter, searchIpLimiter }: Pick<AppDeps, 'searchLimiter' | 'searchIpLimiter'>, ctx: Context): void => {
  const key = ctx.session.id.startsWith(EPHEMERAL_SESSION) ? ctx.ipKey : ctx.session.id;
  if (!searchLimiter.allow(key) || !searchIpLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
};

/**
 * The user, when `password` is their password, else `null`. Checking takes a moment, in which the password may change:
 * the answer is about the one in use at the end of it.
 */
export const checkPassword = async (users: Users, userId: string, password: unknown): Promise<UserRecord | null> => {
  if (typeof password !== 'string') return null;
  for (;;) {
    const user = users.findById(userId);
    if (!user || !(await verifyPassword(password, user.passwordHash))) return null;
    if (users.findById(userId)?.passwordHash === user.passwordHash) return user;
  }
};

/**
 * The signed-in user, once `password` is their current password; otherwise the request is refused with `wrongPassword`.
 * Wrong ones count with the failed sign-ins of the account, so an open session gives no more guesses than the form.
 */
export const requirePassword = async (
  { users, loginGuard }: { readonly users: Users; readonly loginGuard: LoginGuard },
  ctx: Context,
  password: unknown,
): Promise<UserRecord> => {
  const userId = requireUser(ctx);
  const right = loginGuard.attempt(users.findById(userId)?.name ?? userId, ctx.ipKey);
  const user = await checkPassword(users, userId, password);
  if (!user) throw new HttpError('wrongPassword');
  right();
  return user;
};

/**
 * Refuses, as signed out, a request whose session ended while it waited for something slow (a password hash, the DNS,
 * Discord): signing out the other devices also stops what they had under way.
 */
export const requireStillSignedIn = (sessions: Sessions, ctx: Context): void => {
  if (sessions.get(ctx.session.id)?.userId !== ctx.session.userId) throw new HttpError('loginRequired');
};

/**
 * Writes an account that must confirm its email first may still make: signing in, up and out, its email, the
 * forgotten password, deleting the account and signing out its other devices, and withdrawing a consent (turning off
 * notifications with the site closed, unlinking Discord). The LGPD rights stay open whatever the email.
 */
const EMAIL_FREE_WRITES: ReadonlySet<string> = new Set([
  'POST /api/signup',
  'POST /api/login',
  'POST /api/logout',
  'POST /api/activity/session',
  'POST /api/account/email',
  'POST /api/account/email/resend',
  'POST /api/account/email/verify',
  'DELETE /api/account/email/pending',
  'POST /api/account/password/forgot',
  'POST /api/account/password/reset/check',
  'POST /api/account/password/reset',
  'POST /api/account/delete',
  'DELETE /api/account/sessions',
  'POST /api/push/unsubscribe',
  'DELETE /api/account/discord',
]);

/** Reads that act: linking Discord, and the moderators' tools. Every other read (the data download included) stays open. */
const ACTING_READS = /^\/api\/(?:discord\/(?:link|callback)$|mod\/)/;

/** Whether a request is refused to an account that must confirm its email first (see `Emails.canAct`). */
export const emailGuarded = (method: string, path: string): boolean => {
  if (method === 'GET' || method === 'HEAD') return ACTING_READS.test(path);
  if (method === 'DELETE' && /^\/api\/account\/sessions\/[^/]+$/.test(path)) return false;
  return !EMAIL_FREE_WRITES.has(`${method} ${path}`);
};
