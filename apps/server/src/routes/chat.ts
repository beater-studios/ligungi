// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ageAnywhere, CHAT_MIN_AGE, CHAT_REFUSALS, parseChatText, toChatPhrase } from '@ligungi/protocol';
import type { AppDeps } from '../app.ts';
import { HttpError, sendJson, type Context, type Router } from '../http.ts';
import { requireUser } from './guards.ts';

/** The chat between the two players of a game, and the age check that accounts which did not pass it at signup take to use the chat. */
export const registerChatRoutes = (router: Router, deps: AppDeps): void => {
  const { authLimiter, chatLimiter, chats, games, publishChatLine, refreshChats, sendChat, users } = deps;

  const seat = (ctx: Context) => {
    const userId = requireUser(ctx);
    const room = games.get(ctx.params.id!);
    if (!room) throw new HttpError('gameNotFound');
    const color = chats.colorOf(room, userId);
    if (!color) throw new HttpError('chatUnavailable');
    chatLimiter.require(userId);
    return { userId, room, color };
  };

  router
    .add('POST', '/api/games/:id/chat', async (ctx) => {
      const { room, color } = seat(ctx);
      const body = (await ctx.body()) as { text?: unknown; phrase?: unknown };
      const phrase = toChatPhrase(body.phrase);
      const text = phrase ? null : parseChatText(body.text);
      const access = chats.access(room, color);
      if (access !== 'free' && !(access === 'phrases' && phrase)) throw new HttpError(CHAT_REFUSALS[access]);
      const message = phrase ? { phrase } : text !== null ? { text } : null;
      if (!message) throw new HttpError('invalidChatMessage');
      const line = chats.add(room, color, message);
      publishChatLine(room, line);
      sendJson(ctx.res, 200, line);
    })
    .add('POST', '/api/games/:id/chat/mute', async (ctx) => {
      const { userId, room, color } = seat(ctx);
      const { muted } = (await ctx.body()) as { muted?: unknown };
      if (typeof muted !== 'boolean') throw new HttpError('invalidChatSetting');
      chats.mute(room.id, userId, muted);
      sendChat(room, color);
      sendJson(ctx.res, 200, chats.view(room, color));
    })
    .add('POST', '/api/account/age', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { birthDate } = (await ctx.body()) as { birthDate?: unknown };
      // As at signup, the date only decides the answer; it is never stored.
      const age = typeof birthDate === 'string' ? ageAnywhere(birthDate, Date.now()) : null;
      if (age === null) throw new HttpError('invalidBirthDate');
      if (age.surely < CHAT_MIN_AGE) {
        // Only the setting changes: nothing says why, and turning the chat on again asks for the date again. On the
        // birthday itself, which has not come everywhere yet, not even that.
        if (age.atMost < CHAT_MIN_AGE) {
          users.social.setChatEnabled(userId, false);
          refreshChats(userId);
        }
        throw new HttpError('tooYoungForChat');
      }
      users.setAgeChecked(userId);
      refreshChats(userId);
      sendJson(ctx.res, 200, { ok: true });
    });
};
