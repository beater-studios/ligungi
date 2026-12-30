// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { ageOn, CHAT_MIN_AGE, MIN_ACCOUNT_AGE, normalizeEmail, type Me, type TwoFactorSetup, type TwoFactorView } from '@ligungi/protocol';
import { hashPassword, needsRehash, type Session } from '../auth.ts';
import { HttpError, sendJson, type Router } from '../http.ts';
import { checkPassword, requirePassword, requireUser } from './guards.ts';
import { otpauthUri } from '../totp.ts';
import { USERNAME_PATTERN } from '../users.ts';
import { mailLang } from '../mail-texts.ts';
import { parseEmail, requireMailDomain } from './email.ts';

/** Signing up, in and out, the session bootstrap (`/api/me`) and two-step verification. */
export const registerAuthRoutes = (router: Router, deps: AppDeps): void => {
  const {
    authLimiter,
    closeSessionSockets,
    config,
    discord,
    emails,
    games,
    holidays,
    loginFailures,
    mailDomains,
    mailIpLimiter,
    mailTargetLimiter,
    milestones,
    moderation,
    networks,
    puzzles,
    rotateSession,
    sessions,
    toPlayer,
    twoFactor,
    users,
    wrapped,
  } = deps;

  /**
   * A code typed on the account page by a user with two-factor on. Wrong codes count with the failed logins of the
   * account, so an open session does not give more guesses than the sign-in form.
   */
  const checkAccountCode = (userId: string, code: unknown): void => {
    const key = users.findById(userId)?.name.toLowerCase() ?? userId;
    if (loginFailures.blocked(key)) throw new HttpError('tooManyAttempts');
    if (typeof code !== 'string' || !twoFactor.verify(userId, code)) {
      loginFailures.allow(key);
      throw new HttpError('wrongTwoFactorCode');
    }
  };

  const userPayload = (session: Session) => {
    const player = toPlayer(session);
    return player.userId ? { id: player.userId, name: player.name } : null;
  };

  router
    .add('GET', '/api/me', (ctx) => {
      if (ctx.session.userId) milestones.visited(ctx.session.userId);
      const me: Me = {
        user: userPayload(ctx.session),
        playing: games.playingFor(ctx.session.id, ctx.session.userId),
        moderator: moderation.isModerator(ctx.session.userId),
        puzzleRating: ctx.session.userId ? puzzles.ratingView(ctx.session.userId) : null,
        holidays: holidays.on,
        email: ctx.session.userId ? emails.state(ctx.session.userId) : null,
        wrapped: ctx.session.userId ? wrapped.visited(ctx.session.userId) : null,
        now: config.now(),
      };
      sendJson(ctx.res, 200, me);
    })
    .add('POST', '/api/signup', async (ctx) => {
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { username, password, birthDate, email, lang } = (await ctx.body()) as Record<string, unknown>;
      if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
        throw new HttpError('invalidUsername');
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
        throw new HttpError('invalidPassword');
      }
      // The date only decides whether the account may exist and use the chat; it is never stored.
      const age = typeof birthDate === 'string' ? ageOn(birthDate, new Date().toISOString().slice(0, 10)) : null;
      if (age === null) throw new HttpError('invalidBirthDate');
      if (age < MIN_ACCOUNT_AGE) throw new HttpError('tooYoungForAccount');
      const address = parseEmail(email);
      if (users.findByName(username)) throw new HttpError('usernameTaken');
      if (emails.taken(address)) throw new HttpError('emailTaken');
      await requireMailDomain(mailDomains, address);
      // Each signup sends an email: the IP's limit keeps a script from mailing strangers through new accounts.
      if (!emails.available('signup')) throw new HttpError('mailUnavailable');
      if (!mailIpLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const user = users.create(username, await hashPassword(password));
      if (!user) throw new HttpError('usernameTaken');
      emails.setUnconfirmed(user.id, address, true);
      if (mailTargetLimiter.allow(normalizeEmail(address))) emails.issue(user.id, 'verify', address, mailLang(lang, ctx.req.headers['accept-language']));
      if (age >= CHAT_MIN_AGE) users.setAgeChecked(user.id);
      else users.social.setChatEnabled(user.id, false);
      // A game the guest is playing becomes the new account's.
      networks.record(user.id, ctx.ip, 'signup', rotateSession(ctx, user.id, true).id);
      sendJson(ctx.res, 200, { user: { id: user.id, name: user.name } });
    })
    .add('POST', '/api/login', async (ctx) => {
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { username, password, code } = (await ctx.body()) as { username?: unknown; password?: unknown; code?: unknown };
      if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) throw new HttpError('wrongCredentials');
      const key = username.toLowerCase();
      if (loginFailures.blocked(key)) throw new HttpError('tooManyAttempts');
      // Counted before the password is checked, which takes a moment, so tries sent together all count.
      loginFailures.allow(key);
      const found = users.findByName(username);
      const user = found ? await checkPassword(users, found.id, password) : null;
      if (!user) throw new HttpError('wrongCredentials');
      loginFailures.refund(key);
      const suspension = moderation.suspension(user.id);
      if (suspension) throw new HttpError('accountSuspended', { until: suspension.until, reason: suspension.reason });
      // The client sends the password again with the code, so no half signed-in state lives on the server.
      if (twoFactor.isEnabled(user.id)) {
        if (code === undefined || code === '') throw new HttpError('twoFactorRequired');
        if (typeof code !== 'string' || !twoFactor.verify(user.id, code)) {
          loginFailures.allow(key);
          throw new HttpError('wrongTwoFactorCode');
        }
      }
      if (needsRehash(user.passwordHash) && !users.rehashPassword(user.id, user.passwordHash, await hashPassword(String(password)))) {
        if (!(await checkPassword(users, user.id, password))) throw new HttpError('wrongCredentials');
      }
      networks.record(user.id, ctx.ip, 'login', rotateSession(ctx, user.id).id);
      sendJson(ctx.res, 200, { user: { id: user.id, name: user.name } });
    })
    .add('POST', '/api/logout', (ctx) => {
      rotateSession(ctx, null);
      sendJson(ctx.res, 200, { user: null });
    })
    .add('GET', '/api/account/two-factor', (ctx) => {
      const userId = requireUser(ctx);
      const { enabled, recoveryCodesLeft } = twoFactor.state(userId);
      const view: TwoFactorView = { enabled, recoveryCodesLeft };
      sendJson(ctx.res, 200, view);
    })
    .add('POST', '/api/account/two-factor/setup', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      // The password, so that someone using a forgotten open session cannot lock the owner out.
      const { password } = (await ctx.body()) as { password?: unknown };
      const user = await requirePassword(users, userId, password);
      const secret = twoFactor.begin(userId);
      if (!secret) throw new HttpError('twoFactorEnabled');
      const setup: TwoFactorSetup = { secret, uri: otpauthUri(user.name, secret) };
      ctx.res.setHeader('cache-control', 'no-store');
      sendJson(ctx.res, 200, setup);
    })
    .add('DELETE', '/api/account/two-factor/setup', (ctx) => {
      twoFactor.cancel(requireUser(ctx));
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/account/two-factor/enable', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { code, signOutOthers } = (await ctx.body()) as { code?: unknown; signOutOthers?: unknown };
      const result = twoFactor.confirm(userId, typeof code === 'string' ? code : '');
      if (!Array.isArray(result)) throw new HttpError(result);
      // Sessions opened before only had to pass the password: whoever turns this on may want them gone.
      const revoked = signOutOthers === true ? sessions.deleteOtherSessions(userId, ctx.session.id) : [];
      if (signOutOthers === true) discord.stopSignIn(userId);
      closeSessionSockets(revoked);
      ctx.res.setHeader('cache-control', 'no-store');
      sendJson(ctx.res, 200, { recoveryCodes: result, revoked: revoked.length });
    })
    .add('POST', '/api/account/two-factor/recovery', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { code } = (await ctx.body()) as { code?: unknown };
      checkAccountCode(userId, code);
      ctx.res.setHeader('cache-control', 'no-store');
      sendJson(ctx.res, 200, { recoveryCodes: twoFactor.regenerate(userId) });
    })
    .add('POST', '/api/account/two-factor/disable', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { password, code } = (await ctx.body()) as { password?: unknown; code?: unknown };
      await requirePassword(users, userId, password);
      checkAccountCode(userId, code);
      twoFactor.disable(userId);
      sendJson(ctx.res, 200, { ok: true });
    });
};
