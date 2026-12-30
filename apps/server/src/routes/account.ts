// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import {
  ALL_ACHIEVEMENTS,
  CHALLENGE_POLICIES,
  FOLLOW_POLICIES,
  isErrorCode,
  parseEmblem,
  parseProfileDetails,
  type AccountSettings,
  type SessionView,
} from '@ligungi/protocol';
import { hashPassword, sessionHandle } from '../auth.ts';
import { HttpError, sendJson, type Router } from '../http.ts';
import { accountExport } from '../account-export.ts';
import { requirePassword, requireStillSignedIn, requireUser } from './guards.ts';
import { DELETED_NAME } from '../users.ts';

/** The signed-in player's own account: password, deletion, sessions, data export, settings, profile, blocks and read notices. */
export const registerAccountRoutes = (router: Router, deps: AppDeps): void => {
  const {
    authLimiter,
    closeSessionSockets,
    closeUserSockets,
    discord,
    emails,
    exportLimiter,
    games,
    lobby,
    notices,
    posts,
    puzzles,
    refreshChats,
    rotateSession,
    sendNotices,
    sessions,
    users,
  } = deps;

  const settingsOf = (userId: string): AccountSettings => ({
    challengePolicy: users.social.challengePolicy(userId),
    followPolicy: users.social.followPolicy(userId),
    chat: users.social.chatEnabled(userId),
    puzzleRanking: puzzles.onRanking(userId),
  });

  router
    .add('POST', '/api/account/password', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { current, next } = (await ctx.body()) as { current?: unknown; next?: unknown };
      await requirePassword(users, userId, current);
      if (typeof next !== 'string' || next.length < 8 || next.length > 200) throw new HttpError('invalidPassword');
      const passwordHash = await hashPassword(next);
      requireStillSignedIn(sessions, ctx);
      users.updatePasswordHash(userId, passwordHash);
      // Every other device must sign in again with the new password, and nothing asked before it goes on: the links sent
      // by email and the sign-in through a linked Discord account.
      sessions.deleteOtherSessions(userId, ctx.session.id);
      emails.dropLinks(userId);
      discord.stopSignIn(userId);
      closeUserSockets(userId);
      rotateSession(ctx, userId);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/account/delete', async (ctx) => {
      const userId = requireUser(ctx);
      if (!authLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const { password } = (await ctx.body()) as { password?: unknown };
      await requirePassword(users, userId, password);
      if (games.hasOngoing(userId)) throw new HttpError('activeGame');
      lobby.removeUser(userId);
      games.anonymizeUser(userId, DELETED_NAME);
      posts.forgetUser(userId);
      discord.forget(userId);
      users.delete(userId);
      closeUserSockets(userId);
      rotateSession(ctx, null);
      sendJson(ctx.res, 200, { user: null });
    })
    .add('GET', '/api/account/sessions', (ctx) => {
      const userId = requireUser(ctx);
      const list: SessionView[] = sessions.listForUser(userId).map((session) => ({
        id: sessionHandle(session.id),
        current: session.id === ctx.session.id,
        createdAt: session.createdAt,
        seenAt: session.seenAt,
        userAgent: session.userAgent,
      }));
      sendJson(ctx.res, 200, list);
    })
    .add('DELETE', '/api/account/sessions', (ctx) => {
      const userId = requireUser(ctx);
      const removed = sessions.deleteOtherSessions(userId, ctx.session.id);
      discord.stopSignIn(userId);
      closeSessionSockets(removed);
      sendJson(ctx.res, 200, { revoked: removed.length });
    })
    .add('DELETE', '/api/account/sessions/:id', (ctx) => {
      const userId = requireUser(ctx);
      const removed = sessions.deleteByHandle(userId, ctx.params.id!, ctx.session.id);
      if (!removed) throw new HttpError('sessionNotFound');
      closeSessionSockets([removed]);
      sendJson(ctx.res, 200, { revoked: 1 });
    })
    .add('GET', '/api/account/export', (ctx) => {
      const userId = requireUser(ctx);
      if (!exportLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const user = users.findById(userId);
      if (!user) throw new HttpError('loginRequired');
      const data = accountExport(deps, user, ctx.session.id);
      ctx.res.setHeader('content-disposition', `attachment; filename="ligungi-${user.name}.json"`);
      ctx.res.setHeader('cache-control', 'no-store');
      sendJson(ctx.res, 200, data);
    })
    .add('GET', '/api/account/blocks', (ctx) => {
      const userId = requireUser(ctx);
      sendJson(
        ctx.res,
        200,
        users.social.blocked(userId).map((user) => user.name),
      );
    })
    .add('GET', '/api/account/settings', (ctx) => sendJson(ctx.res, 200, settingsOf(requireUser(ctx))))
    .add('POST', '/api/account/settings', async (ctx) => {
      const userId = requireUser(ctx);
      const { challengePolicy, followPolicy, chat, puzzleRanking } = (await ctx.body()) as Record<string, unknown>;
      const challenge = CHALLENGE_POLICIES.find((value) => value === challengePolicy);
      const follow = FOLLOW_POLICIES.find((value) => value === followPolicy);
      if (challengePolicy !== undefined && !challenge) throw new HttpError('invalidChallengePolicy');
      if (followPolicy !== undefined && !follow) throw new HttpError('invalidFollowPolicy');
      if (chat !== undefined && typeof chat !== 'boolean') throw new HttpError('invalidChatSetting');
      if (puzzleRanking !== undefined && typeof puzzleRanking !== 'boolean') throw new HttpError('invalidPuzzleRanking');
      if (!challenge && !follow && chat === undefined && puzzleRanking === undefined) throw new HttpError('invalidChallengePolicy');
      if (challenge) users.social.setChallengePolicy(userId, challenge);
      if (follow) users.social.setFollowPolicy(userId, follow);
      if (chat !== undefined) {
        users.social.setChatEnabled(userId, chat);
        refreshChats(userId);
      }
      if (puzzleRanking !== undefined) puzzles.setOnRanking(userId, puzzleRanking);
      sendJson(ctx.res, 200, settingsOf(userId));
    })
    .add('GET', '/api/account/look', (ctx) => sendJson(ctx.res, 200, users.looks.account(requireUser(ctx))))
    .add('POST', '/api/account/look', async (ctx) => {
      const userId = requireUser(ctx);
      const body = (await ctx.body()) as { emblem?: unknown; title?: unknown };
      const emblem = body.emblem === null ? null : parseEmblem(body.emblem);
      if (isErrorCode(emblem)) throw new HttpError(emblem);
      const title = body.title === null ? null : ALL_ACHIEVEMENTS.find((id) => id === body.title);
      if (title === undefined) throw new HttpError('invalidEmblem');
      const refused = users.looks.save(userId, emblem, title);
      if (refused) throw new HttpError(refused);
      sendJson(ctx.res, 200, users.looks.account(userId));
    })
    .add('POST', '/api/notices/read', (ctx) => {
      const userId = requireUser(ctx);
      if (notices.markRead(userId)) sendNotices(userId);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('GET', '/api/account/profile', (ctx) => sendJson(ctx.res, 200, users.details(requireUser(ctx))))
    .add('POST', '/api/account/profile', async (ctx) => {
      const userId = requireUser(ctx);
      const details = parseProfileDetails(await ctx.body());
      if (isErrorCode(details)) throw new HttpError(details);
      users.setDetails(userId, details);
      sendJson(ctx.res, 200, details);
    });
};
