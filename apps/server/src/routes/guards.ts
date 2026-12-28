// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { verifyPassword } from '../auth.ts';
import { HttpError, type Context } from '../http.ts';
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

/** The signed-in user, once `password` is their current password; otherwise the request is refused with `wrongPassword`. */
export const requirePassword = async (users: Users, userId: string, password: unknown): Promise<UserRecord> => {
  const user = users.findById(userId);
  if (!user || typeof password !== 'string' || !(await verifyPassword(password, user.passwordHash))) throw new HttpError('wrongPassword');
  return user;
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
