// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { isErrorCode, parsePushSubscription, type PushInfo } from '@ligungi/protocol';
import { HttpError, sendJson, type Router } from '../http.ts';
import { isDeviceKey } from '../push.ts';
import { requireUser } from './guards.ts';

/** Notifications with the site closed: the server's public key, and turning them on or off for this device. */
export const registerPushRoutes = (router: Router, deps: AppDeps): void => {
  const { push, pushLimiter } = deps;
  const enabled = (): void => {
    if (push.publicKey === null) throw new HttpError('pushDisabled');
  };
  router
    .add('GET', '/api/push', (ctx) => sendJson(ctx.res, 200, { publicKey: push.publicKey } satisfies PushInfo))
    .add('POST', '/api/push/subscribe', async (ctx) => {
      const userId = requireUser(ctx);
      enabled();
      if (!pushLimiter.allow(ctx.session.id)) throw new HttpError('tooManyAttempts');
      const device = parsePushSubscription(await ctx.body());
      if (isErrorCode(device)) throw new HttpError(device);
      if (!isDeviceKey(device.p256dh)) throw new HttpError('invalidPushSubscription');
      push.subscribe(userId, ctx.session.id, device);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/push/unsubscribe', async (ctx) => {
      const userId = requireUser(ctx);
      if (!pushLimiter.allow(ctx.session.id)) throw new HttpError('tooManyAttempts');
      const { endpoint } = (await ctx.body()) as { endpoint?: unknown };
      if (typeof endpoint === 'string') push.unsubscribe(userId, endpoint);
      sendJson(ctx.res, 200, { ok: true });
    });
};
