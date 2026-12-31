// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { BOOKMARK_NOTE_MAX, DAY_MS, dayStart, isErrorCode, parseGameSearch, parseSettings, type GameSearchResult, type UserRef } from '@ligungi/protocol';
import { BUILD } from '../build.ts';
import { exportGame } from '../game-export.ts';
import type { SearchCriteria } from '../game-history.ts';
import { HttpError, sendJson, sendText, type Context, type Router } from '../http.ts';
import type { GameRoom } from '../room.ts';
import { requireSearch, requireUser } from './guards.ts';

const SITE_NAME = 'ligungi';

/** Games: the lobby, seeks, challenges, game pages, the TV, bookmarks and search; also the health and version checks. */
export const registerPlayRoutes = (router: Router, deps: AppDeps): void => {
  const {
    db,
    gameIpLimiter,
    games,
    guestChallengeLimiter,
    hub,
    lobby,
    lobbyLimiter,
    lobbyView,
    posts,
    publishLobby,
    sendIncoming,
    socialLimiter,
    tv,
    tvGames,
    correspondenceGames,
    users,
  } = deps;
  const lobbyWrite = ({ session }: Context) => {
    if (!lobbyLimiter.allow(session.userId ?? session.id)) throw new HttpError('tooManyAttempts');
  };
  const openGame = (ctx: Context): GameRoom => {
    if (!gameIpLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
    const room = games.get(ctx.params.id!);
    if (!room) throw new HttpError('gameNotFound');
    return room;
  };
  router
    .add('GET', '/api/health', (ctx) => {
      try {
        db.prepare('select 1').get();
        sendJson(ctx.res, 200, { ok: true, ...BUILD });
      } catch {
        sendJson(ctx.res, 503, { ok: false, ...BUILD });
      }
    })
    .add('GET', '/api/bookmarks', (ctx) => sendJson(ctx.res, 200, games.bookmarks(requireUser(ctx))))
    .add('GET', '/api/games/:id/bookmark', (ctx) => {
      const userId = requireUser(ctx);
      if (!games.exists(ctx.params.id!)) throw new HttpError('gameNotFound');
      sendJson(ctx.res, 200, games.bookmark(userId, ctx.params.id!));
    })
    .add('POST', '/api/games/:id/bookmark', async (ctx) => {
      const userId = requireUser(ctx);
      if (!socialLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      if (!games.exists(ctx.params.id!)) throw new HttpError('gameNotFound');
      const { note = '' } = (await ctx.body()) as { note?: unknown };
      if (typeof note !== 'string' || note.length > BOOKMARK_NOTE_MAX) throw new HttpError('invalidBookmarkNote');
      const saved = games.saveBookmark(userId, ctx.params.id!, note.trim());
      if (saved === 'tooManyBookmarks') throw new HttpError(saved);
      sendJson(ctx.res, 200, saved);
    })
    .add('DELETE', '/api/games/:id/bookmark', (ctx) => {
      const userId = requireUser(ctx);
      if (!socialLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      if (!games.exists(ctx.params.id!)) throw new HttpError('gameNotFound');
      sendJson(ctx.res, 200, games.removeBookmark(userId, ctx.params.id!));
    })
    .add('GET', '/api/games/search', (ctx) => {
      requireSearch(deps, ctx);
      const search = parseGameSearch(ctx.url.searchParams);
      if (isErrorCode(search)) throw new HttpError(search);
      const { player, vs, from, to, page, ...rest } = search;
      const playerId = player ? users.findByName(player)?.id : undefined;
      const vsId = vs ? users.findByName(vs)?.id : undefined;
      const empty: GameSearchResult = { games: [], more: false };
      // An unknown name matches no game, the same as a known one with no games.
      if ((player && !playerId) || (vs && !vsId)) return sendJson(ctx.res, 200, empty);
      const criteria: SearchCriteria = {
        ...rest,
        ...(playerId ? { playerId } : {}),
        ...(vsId ? { vsId } : {}),
        ...(from ? { from: dayStart(from)! } : {}),
        ...(to ? { to: dayStart(to)! + DAY_MS } : {}),
      };
      sendJson(ctx.res, 200, games.history.search(criteria, page ?? 1));
    })
    .add('GET', '/api/games/:id', (ctx) => {
      sendJson(ctx.res, 200, openGame(ctx).view(ctx.session.id, ctx.session.userId));
    })
    .add('GET', '/api/games/:id/export', (ctx) => {
      const room = openGame(ctx);
      const origin = `${ctx.req.headers['x-forwarded-proto'] ?? 'http'}://${ctx.req.headers.host ?? SITE_NAME}`;
      sendText(ctx.res, 200, exportGame(room, origin));
    })
    .add('GET', '/api/tv', (ctx) => sendJson(ctx.res, 200, tvGames()))
    .add('GET', '/api/tv/channels', (ctx) => sendJson(ctx.res, 200, tv.channels()))
    .add('GET', '/api/tv/correspondence', (ctx) => sendJson(ctx.res, 200, correspondenceGames()))
    .add('GET', '/api/version', (ctx) => sendJson(ctx.res, 200, BUILD))
    .add('GET', '/api/lobby', (ctx) => sendJson(ctx.res, 200, lobbyView(ctx.player)))
    .add('POST', '/api/seeks', async (ctx) => {
      lobbyWrite(ctx);
      const body = await ctx.body();
      const settings = parseSettings(body);
      if (isErrorCode(settings)) throw new HttpError(settings);
      // "Post on Discord": checked before the seek exists, so a refusal leaves nothing behind.
      const post = (body as { discord?: unknown }).discord === true;
      const userId = ctx.session.userId;
      if (post) {
        if (!userId) throw new HttpError('loginRequired');
        const refusal = posts.refusal(userId);
        if (refusal) throw new HttpError(refusal);
      }
      const result = lobby.createSeek(ctx.player, settings, hub.hasSession(ctx.session.id));
      if (isErrorCode(result)) throw new HttpError(result);
      // A seek paired at once is already a game: there is nothing left to post.
      if (post && userId && 'seekId' in result) {
        const seek = lobby.seek(result.seekId);
        if (seek) posts.postSeek(userId, seek);
      }
      sendJson(ctx.res, 200, result);
    })
    // A seek already waiting, posted on Discord from the quick game's queue: the same rules as "Post on Discord".
    .add('POST', '/api/seeks/:id/discord', (ctx) => {
      lobbyWrite(ctx);
      const userId = ctx.session.userId;
      if (!userId) throw new HttpError('loginRequired');
      const seek = lobby.seek(ctx.params.id!);
      if (!seek || seek.owner.userId !== userId) throw new HttpError('seekNotFound');
      if (!posts.postedSeek(seek.id)) {
        const refusal = posts.refusal(userId);
        if (refusal) throw new HttpError(refusal);
        posts.postSeek(userId, seek);
        publishLobby();
      }
      sendJson(ctx.res, 200, { posted: true });
    })
    .add('POST', '/api/seeks/:id/accept', (ctx) => {
      lobbyWrite(ctx);
      const result = lobby.acceptSeek(ctx.params.id!, ctx.player);
      if (isErrorCode(result)) throw new HttpError(result);
      sendJson(ctx.res, 200, result);
    })
    .add('DELETE', '/api/seeks/:id', (ctx) => {
      lobbyWrite(ctx);
      if (!lobby.cancelSeek(ctx.params.id!, ctx.player)) throw new HttpError('seekNotFound');
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/challenges', async (ctx) => {
      lobbyWrite(ctx);
      const body = await ctx.body();
      const settings = parseSettings(body);
      if (isErrorCode(settings)) throw new HttpError(settings);
      if (!ctx.session.userId) guestChallengeLimiter.require(ctx.ipKey);
      const to = (body as { to?: unknown }).to;
      let destination: UserRef | null = null;
      if (to !== undefined) {
        // A challenge from a profile: the sender needs an account and a live connection (it is withdrawn when they leave).
        const userId = requireUser(ctx);
        const target = typeof to === 'string' ? users.findByName(to) : undefined;
        if (!target) throw new HttpError('userNotFound');
        if (target.id === userId) throw new HttpError('cannotChallengeSelf');
        if (!users.social.canChallenge(userId, target.id)) throw new HttpError('challengeRefused');
        if (!hub.hasSession(ctx.session.id)) throw new HttpError('connectionRequired');
        destination = { id: target.id, name: target.name };
      }
      const challenge = lobby.createChallenge(ctx.player, settings, destination);
      // With the sender's own challenges that are in the way, so the page can offer to cancel one.
      if (challenge === 'tooManyChallenges') {
        const pending = lobby.blocking(ctx.player, settings, destination).map((blocking) => lobby.challengeView(blocking, ctx.player));
        throw new HttpError(challenge, { pending });
      }
      if (isErrorCode(challenge)) throw new HttpError(challenge);
      if (destination) sendIncoming(destination.id);
      sendJson(ctx.res, 200, lobby.challengeView(challenge, ctx.player));
    })
    .add('POST', '/api/challenges/:id/decline', (ctx) => {
      lobbyWrite(ctx);
      if (!lobby.declineChallenge(ctx.params.id!, ctx.player)) throw new HttpError('challengeNotFound');
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('GET', '/api/challenges/:id', (ctx) => {
      const challenge = lobby.challenge(ctx.params.id!);
      if (!challenge) throw new HttpError('challengeNotFound');
      sendJson(ctx.res, 200, lobby.challengeView(challenge, ctx.player));
    })
    .add('POST', '/api/challenges/:id/accept', (ctx) => {
      lobbyWrite(ctx);
      const result = lobby.acceptChallenge(ctx.params.id!, ctx.player);
      if (isErrorCode(result)) throw new HttpError(result);
      sendJson(ctx.res, 200, result);
    })
    .add('DELETE', '/api/challenges/:id', (ctx) => {
      lobbyWrite(ctx);
      if (!lobby.cancelChallenge(ctx.params.id!, ctx.player)) throw new HttpError('challengeNotFound');
      sendJson(ctx.res, 200, { ok: true });
    });
};
