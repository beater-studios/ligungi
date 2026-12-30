// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isErrorCode, parseSchedule, type ErrorCode } from '@ligungi/protocol';
import type { AppDeps } from '../app.ts';
import { HttpError, sendJson, type Context, type Router } from '../http.ts';
import { requireUser } from './guards.ts';

/** Scheduled games: the list, one game's page, proposing, signing up, leaving and "I'm here", and a player's open ones. */
export const registerScheduledRoutes = (router: Router, deps: AppDeps): void => {
  const { config, findUser, lobbyLimiter, posts, scheduled, statsIpLimiter } = deps;

  /** A signed-in player's write, within the lobby's rate limit; answers with the game as it is now. */
  const act = (ctx: Context, action: (id: string, userId: string) => ErrorCode | null) => {
    const userId = requireUser(ctx);
    if (!lobbyLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
    const id = ctx.params.id!;
    const error = action(id, userId);
    if (error) throw new HttpError(error);
    sendJson(ctx.res, 200, scheduled.view(id, userId));
  };

  router
    .add('GET', '/api/scheduled', (ctx) => {
      if (!statsIpLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      sendJson(ctx.res, 200, scheduled.list(ctx.session.userId));
    })
    .add('POST', '/api/scheduled', async (ctx) => {
      const userId = requireUser(ctx);
      if (!lobbyLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const body = await ctx.body();
      const input = parseSchedule(body, config.now());
      if (isErrorCode(input)) throw new HttpError(input);
      const post = (body as { discord?: unknown }).discord === true;
      if (post) {
        const refusal = posts.refusal(userId);
        if (refusal) throw new HttpError(refusal);
      }
      const result = scheduled.create(userId, input.settings, input.startsAt);
      if (isErrorCode(result)) throw new HttpError(result);
      const view = scheduled.view(result.id, userId);
      if (post && view) posts.postScheduled(userId, view);
      sendJson(ctx.res, 200, view);
    })
    .add('GET', '/api/scheduled/:id', (ctx) => {
      const game = scheduled.view(ctx.params.id!, ctx.session.userId);
      if (!game) throw new HttpError('scheduledNotFound');
      sendJson(ctx.res, 200, game);
    })
    .add('POST', '/api/scheduled/:id/join', (ctx) => act(ctx, (id, userId) => scheduled.join(id, userId)))
    .add('POST', '/api/scheduled/:id/leave', (ctx) => act(ctx, (id, userId) => scheduled.leave(id, userId)))
    .add('POST', '/api/scheduled/:id/here', (ctx) => act(ctx, (id) => scheduled.checkIn(id, ctx.player)))
    .add('GET', '/api/users/:name/scheduled', (ctx) => sendJson(ctx.res, 200, scheduled.openBy(findUser(ctx.params.name!).id, ctx.session.userId)));
};
