// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { isValidEmail, normalizeEmail, type AccountEmail, type MailFlow } from '@ligungi/protocol';
import { hashPassword } from '../auth.ts';
import { MAIL_FLOW_OF } from '../emails.ts';
import { HttpError, sendJson, type Context, type Router } from '../http.ts';
import type { MailDomains } from '../mail-domains.ts';
import { mailLang } from '../mail-texts.ts';
import { requirePassword, requireStillSignedIn, requireUser } from './guards.ts';

/** An address typed by a player, trimmed, once it is valid; otherwise the request is refused with `invalidEmail`. */
export const parseEmail = (value: unknown): string => {
  const address = typeof value === 'string' ? value.trim() : '';
  if (!isValidEmail(address)) throw new HttpError('invalidEmail');
  return address;
};

/** Refuses with `emailDomain` an address whose domain takes no mail, before anything is stored or sent to it. */
export const requireMailDomain = async (mailDomains: MailDomains, address: string): Promise<void> => {
  if (!(await mailDomains.receives(address))) throw new HttpError('emailDomain');
};

/** The account's email, confirming it and changing it, and the forgotten password. */
export const registerEmailRoutes = (router: Router, deps: AppDeps): void => {
  const {
    authLimiter,
    closeUserSockets,
    discord,
    emails,
    forgotLimiter,
    mailAccountLimiter,
    mailDomains,
    mailIpLimiter,
    mailTargetLimiter,
    resendCooldown,
    resetAccountLimiter,
    resetSenderLimiter,
    rotateSession,
    sessions,
    tokenFailures,
    users,
  } = deps;

  const langOf = (ctx: Context, body: { lang?: unknown }) => mailLang(body.lang, ctx.req.headers['accept-language']);

  /**
   * Room for `count` emails in the daily cap of the flow's mailbox, then the account and IP limits; the address's own
   * limit is checked last.
   */
  const allowSend = (ctx: Context, userId: string, address: string, flow: MailFlow, count = 1): void => {
    if (!emails.available(flow, count)) throw new HttpError('mailUnavailable');
    if (!mailIpLimiter.allow(ctx.ipKey) || !mailAccountLimiter.allow(userId) || !mailTargetLimiter.allow(normalizeEmail(address))) {
      throw new HttpError('tooManyAttempts');
    }
  };

  const view = (userId: string): AccountEmail => {
    const state = emails.state(userId);
    if (!state) throw new HttpError('loginRequired');
    return state;
  };

  /** A wrong link counts against the IP, so links cannot be guessed even in part. */
  const checkTokenLimit = (ctx: Context): void => {
    if (tokenFailures.blocked(ctx.ipKey)) throw new HttpError('tooManyAttempts');
  };
  const wrongToken = (ctx: Context): never => {
    tokenFailures.allow(ctx.ipKey);
    throw new HttpError('invalidToken');
  };

  router
    .add('GET', '/api/account/email', (ctx) => sendJson(ctx.res, 200, view(requireUser(ctx))))
    .add('POST', '/api/account/email', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const body = (await ctx.body()) as { email?: unknown; password?: unknown; lang?: unknown };
      // The password, so that someone at a forgotten open session cannot move the account to their own address.
      await requirePassword(users, userId, body.password);
      const address = parseEmail(body.email);
      if (emails.isCurrent(userId, address)) throw new HttpError('emailUnchanged');
      if (emails.taken(address, userId)) throw new HttpError('emailTaken');
      await requireMailDomain(mailDomains, address);
      requireStillSignedIn(sessions, ctx);
      const verified = view(userId).verified;
      // A change sends two emails: the link to the new address and the notice to the confirmed one.
      allowSend(ctx, userId, address, MAIL_FLOW_OF[verified ? 'change' : 'verify'], verified ? 2 : 1);
      const lang = langOf(ctx, body);
      if (verified) {
        // The confirmed address stays until the new one is confirmed, and hears of the change.
        emails.issue(userId, 'change', address, lang);
        emails.notice(userId, 'changeNotice', lang);
      } else {
        emails.setUnconfirmed(userId, address);
        emails.issue(userId, 'verify', address, lang);
      }
      sendJson(ctx.res, 200, view(userId));
    })
    .add('DELETE', '/api/account/email/pending', (ctx) => {
      const userId = requireUser(ctx);
      if (!emails.cancelChange(userId)) throw new HttpError('nothingToConfirm');
      sendJson(ctx.res, 200, view(userId));
    })
    .add('POST', '/api/account/email/resend', async (ctx) => {
      const userId = requireUser(ctx);
      const body = (await ctx.body()) as { lang?: unknown };
      const state = view(userId);
      const target = state.pending ?? (!state.verified ? state.address : null);
      if (!target) throw new HttpError('nothingToConfirm');
      if (!resendCooldown.allow(userId)) throw new HttpError('emailCooldown');
      const purpose = state.pending ? 'change' : 'verify';
      allowSend(ctx, userId, target, MAIL_FLOW_OF[purpose]);
      emails.issue(userId, purpose, target, langOf(ctx, body));
      sendJson(ctx.res, 200, view(userId));
    })
    .add('POST', '/api/account/email/verify', async (ctx) => {
      checkTokenLimit(ctx);
      const { token } = (await ctx.body()) as { token?: unknown };
      const result = emails.confirm(token);
      if (result === 'invalidToken') return wrongToken(ctx);
      if (result === 'emailTaken') throw new HttpError('emailTaken');
      // The link may be opened in another browser, which stays as it was: confirming signs no one in.
      sendJson(ctx.res, 200, { ok: true, email: ctx.session.userId === result.userId ? view(result.userId) : null });
    })
    .add('POST', '/api/account/password/forgot', async (ctx) => {
      if (!forgotLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const body = (await ctx.body()) as { login?: unknown; lang?: unknown };
      const login = typeof body.login === 'string' ? body.login.trim() : '';
      if (login.length === 0 || login.length > 254) throw new HttpError('invalidUsername');
      // The same answer whether or not the account exists or has a confirmed email, and the email goes out in the
      // background, so neither the answer nor its time tells anything.
      const account = emails.recoverable(login);
      // Past the limits or the cap of its mailbox (resets keep a reserve of a shared one) nothing is sent, with the same
      // answer, which must not tell whether the account exists. These limits are apart from those of the account's own
      // emails, and one address can use only part of the account's, since anyone may ask for a reset.
      if (account && emails.available('password') && resetSenderLimiter.allow(`${account.id} ${ctx.ipKey}`) && resetAccountLimiter.allow(account.id)) {
        emails.issue(account.id, 'reset', account.email, langOf(ctx, body));
      }
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/account/password/reset/check', async (ctx) => {
      checkTokenLimit(ctx);
      const { token } = (await ctx.body()) as { token?: unknown };
      if (!emails.resetValid(token)) return wrongToken(ctx);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/account/password/reset', async (ctx) => {
      checkTokenLimit(ctx);
      const { token, password } = (await ctx.body()) as { token?: unknown; password?: unknown };
      if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw new HttpError('invalidPassword');
      const userId = emails.takeReset(token);
      if (!userId) return wrongToken(ctx);
      users.updatePasswordHash(userId, await hashPassword(password));
      emails.dropLinks(userId);
      discord.stopSignIn(userId);
      // Every session of the account ends, this browser's too: it signs in with the new password, and with its
      // two-step code when it has one, which a link by email must not stand in for.
      sessions.deleteOtherSessions(userId, ctx.session.id);
      closeUserSockets(userId);
      if (ctx.session.userId === userId) rotateSession(ctx, null);
      sendJson(ctx.res, 200, { ok: true });
    });
};
