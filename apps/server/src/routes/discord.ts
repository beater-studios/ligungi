// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import type { DiscordLinkResult } from '@ligungi/protocol';
import { HttpError, redirect, sendJson, type Router } from '../http.ts';
import { mailLang } from '../mail-texts.ts';
import { requireUser } from './guards.ts';

/** Linking a Discord account, and the rank roles and Linked Roles that follow. */
export const registerDiscordRoutes = (router: Router, deps: AppDeps): void => {
  const { discord, discordLimiter, discordNoticeLimiter, emails, notice, posts, sessions, twoFactor } = deps;
  const view = (userId: string) => discord.view(userId, twoFactor.isEnabled(userId));
  router
    .add('GET', '/api/discord/link', (ctx) => {
      if (!discord.enabled) return redirect(ctx.res, '/account?discord=disabled');
      // Discord's Linked Roles page sends people here, signed in or not.
      if (!ctx.session.userId) return redirect(ctx.res, `/login?next=${encodeURIComponent('/api/discord/link')}`);
      // A page visit, not a fetch: a refusal goes back to the account page instead of showing raw JSON.
      if (!discordLimiter.allow(ctx.session.userId)) return redirect(ctx.res, '/account?discord=failed');
      const back = ctx.url.searchParams.get('back');
      redirect(ctx.res, discord.authorizeUrl(ctx.session.userId, back === 'create' || back === 'home' ? back : null));
    })
    .add('GET', '/api/discord/callback', async (ctx) => {
      if (!discord.enabled) return redirect(ctx.res, '/account?discord=disabled');
      const code = ctx.url.searchParams.get('code');
      const state = ctx.url.searchParams.get('state');
      if (!ctx.session.userId) {
        if (state) discord.dropState(state);
        return redirect(ctx.res, '/account?discord=failed');
      }
      // Linking from Create a game ("Post on Discord") returns to the dialog, which keeps what the player had chosen; from
      // the quick game's queue, to the home page, where the game waits for them.
      const back = state ? discord.backOf(state) : null;
      const done = (result: DiscordLinkResult) =>
        redirect(ctx.res, back === 'create' ? `/?create=lobby&discord=${result}` : back === 'home' ? `/?discord=${result}` : `/account?discord=${result}`);
      let result: DiscordLinkResult;
      const userId = ctx.session.userId;
      if (code && state) {
        result = await discord.complete(
          userId,
          state,
          code,
          () => sessions.get(ctx.session.id)?.userId === userId,
          // A linked account signs the player in inside Discord, so they hear of it in case it was not them.
          (discordName) => {
            notice(userId, 'discordLinked', { subject: discordName });
            if (emails.available('email') && discordNoticeLimiter.allow(userId)) {
              emails.notice(userId, 'discordNotice', mailLang(undefined, ctx.req.headers['accept-language']));
            }
          },
        );
      } else {
        if (state) discord.dropState(state);
        result = ctx.url.searchParams.get('error') === 'access_denied' ? 'denied' : 'failed';
      }
      done(result);
    })
    .add('GET', '/api/account/discord', (ctx) => sendJson(ctx.res, 200, view(requireUser(ctx))))
    .add('POST', '/api/account/discord/check', async (ctx) => {
      const userId = requireUser(ctx);
      if (!discord.enabled) throw new HttpError('discordDisabled');
      if (!view(userId).link) throw new HttpError('discordNotLinked');
      if (!discordLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      await discord.check(userId).catch((error: unknown) => {
        console.warn(`discord: check failed: ${error instanceof Error ? error.message : String(error)}`);
        throw new HttpError('discordUnavailable');
      });
      sendJson(ctx.res, 200, view(userId));
    })
    .add('DELETE', '/api/account/discord', async (ctx) => {
      const userId = requireUser(ctx);
      // Unlinking withdraws the consent to show the player's Discord account: their posts come down.
      posts.forgetUser(userId);
      await discord.unlink(userId);
      sendJson(ctx.res, 200, view(userId));
    });
};
