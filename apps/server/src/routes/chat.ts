// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ageOn, CHAT_REFUSALS, MIN_ACCOUNT_AGE, parseChatText, toChatPhrase } from '@ligungi/protocol';
import type { AppDeps } from '../app.ts';
import { HttpError, sendJson, type Context, type Router } from '../http.ts';
import { requireUser } from './guards.ts';

/** The chat between the two players of a game, and the age check that accounts from before it was recorded pass to use the chat. */
export const registerChatRoutes = (router: Router, deps: AppDeps): void => {
  const { authLimiter, chatLimiter, chats, games, publishChatLine, refreshChats, sendChat, users } = deps;

  const seat = (ctx: Context) => {
    const userId = requireUser(ctx);
    const room = games.get(ctx.params.id!);
    if (!room) throw new HttpError('gameNotFound');
    const color = chats.colorOf(room, userId);
    if (!color) throw new HttpError('chatUnavailable');
    if (!chatLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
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
      if (!authLimiter.allow(ctx.ip)) throw new HttpError('tooManyAttempts');
      const { birthDate } = (await ctx.body()) as { birthDate?: unknown };
      // As at signup, the date only decides the answer; it is never stored.
      const age = typeof birthDate === 'string' ? ageOn(birthDate, new Date().toISOString().slice(0, 10)) : null;
      if (age === null) throw new HttpError('invalidBirthDate');
      if (age < MIN_ACCOUNT_AGE) {
        // Only the setting changes: nothing says why, and turning the chat on again asks for the date again.
        users.social.setChatEnabled(userId, false);
        refreshChats(userId);
        throw new HttpError('tooYoungForChat');
      }
      users.setAgeChecked(userId);
      refreshChats(userId);
      sendJson(ctx.res, 200, { ok: true });
    });
};
