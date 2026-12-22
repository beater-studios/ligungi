// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { HttpError, sendJson, type Context, type Router } from '../http.ts';
import { requireUser } from './guards.ts';

/** The Swiss tournament: the current and recent ones, one Swiss's page, joining and withdrawing. */
export const registerSwissRoutes = (router: Router, deps: AppDeps): void => {
  const { swissLimiter, swiss, scheduled } = deps;

  const act = (ctx: Context, action: 'join' | 'withdraw') => {
    const userId = requireUser(ctx);
    if (!swissLimiter.allow(ctx.session.id)) throw new HttpError('tooManyAttempts');
    const id = ctx.params.id!;
    // The Swiss is rated: a no-show in a rated scheduled game keeps the player out of it too.
    if (action === 'join' && scheduled.ratedBlocked(userId)) throw new HttpError('ratedBlocked');
    const error = action === 'join' ? swiss.join(id, userId) : swiss.withdraw(id, userId);
    if (error) throw new HttpError(error);
    sendJson(ctx.res, 200, swiss.view(id, userId));
  };

  router
    .add('GET', '/api/swiss', (ctx) => sendJson(ctx.res, 200, swiss.list(ctx.session.userId)))
    .add('GET', '/api/swiss/:id', (ctx) => {
      const view = swiss.view(ctx.params.id!, ctx.session.userId);
      if (!view) throw new HttpError('swissNotFound');
      sendJson(ctx.res, 200, view);
    })
    .add('POST', '/api/swiss/:id/join', (ctx) => act(ctx, 'join'))
    .add('POST', '/api/swiss/:id/withdraw', (ctx) => act(ctx, 'withdraw'));
};
