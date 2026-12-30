// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import { MODES, type Mode } from '@ligungi/engine';
import {
  isErrorCode,
  LEADERBOARD_MAX,
  LEADERBOARD_TOP,
  MAX_BLOCKS,
  MAX_FOLLOWS,
  parseGameFilters,
  wrappedOpen,
  type FriendView,
  type Leaderboard,
  type LiveGame,
  type AchievementsView,
  type UserProfile,
  type UserRef,
  type UserSearchResult,
} from '@ligungi/protocol';
import { HttpError, intParam, sendJson, type Router } from '../http.ts';
import { followingFeed, profileActivity } from '../feed.ts';
import { requireSearch, requireUser } from './guards.ts';

/** Players found by the name search. */
const SEARCH_LIMIT = 10;

/** Players: profiles, stats, games, the feed, follows, blocks, the players page, the ranking and the leaderboards. */
export const registerCommunityRoutes = (router: Router, deps: AppDeps): void => {
  const {
    findUser,
    games,
    holidays,
    leaders,
    lobby,
    notice,
    onlineUsers,
    playersView,
    puzzles,
    statsIpLimiter,
    rankingView,
    refreshChats,
    socialLimiter,
    users,
    moderation,
    scheduled,
    wrapped,
    config,
  } = deps;

  /** The game each signed-in player is playing at the board right now, by user id. */
  const playingByUser = () => {
    const map = new Map<string, string>();
    for (const room of games.live()) {
      for (const seat of Object.values(room.seats)) if (seat.userId) map.set(seat.userId, room.id);
    }
    return map;
  };

  router
    .add('GET', '/api/users', (ctx) => {
      const query = ctx.url.searchParams.get('q')?.trim() ?? '';
      if (!/^[A-Za-z0-9_-]{2,20}$/.test(query)) return sendJson(ctx.res, 200, []);
      const online = onlineUsers(ctx.session.userId);
      const results: UserSearchResult[] = users.search(query, SEARCH_LIMIT).map((user) => ({ user, online: online.has(user.id) }));
      sendJson(ctx.res, 200, results);
    })
    .add('GET', '/api/achievements', (ctx) => {
      const userId = ctx.session.userId;
      const view: AchievementsView = { players: users.looks.holders(), yours: userId ? users.looks.achievements(userId) : null };
      sendJson(ctx.res, 200, view);
    })
    .add('GET', '/api/holidays', (ctx) => sendJson(ctx.res, 200, holidays.view(ctx.session.userId)))
    // The moderators see it before it opens, to check it.
    .add('GET', '/api/wrapped', async (ctx) => {
      if (!wrappedOpen(config.now()) && !moderation.isModerator(ctx.session.userId)) throw new HttpError('wrappedClosed');
      requireSearch(deps, ctx);
      sendJson(ctx.res, 200, await wrapped.view(ctx.session.userId, ctx.url.searchParams.get('tz')));
    })
    .add('GET', '/api/users/:name', (ctx) => {
      const user = findUser(ctx.params.name!);
      const profile: UserProfile = {
        user: { id: user.id, name: user.name },
        createdAt: user.createdAt,
        online: onlineUsers(ctx.session.userId).has(user.id),
        ratings: users.ratings(user.id),
        ranks: Object.fromEntries(MODES.map((mode) => [mode, users.rankings.rank(user.id, mode)])) as Record<Mode, number | null>,
        counts: games.history.counts(user.id),
        records: games.history.records(user.id),
        ...users.social.followCounts(user.id),
        followed: ctx.session.userId ? users.social.isFollowing(ctx.session.userId, user.id) : false,
        blocked: ctx.session.userId ? users.social.hasBlocked(ctx.session.userId, user.id) : false,
        canChallenge: ctx.session.userId ? users.social.canChallenge(ctx.session.userId, user.id) : false,
        canFollow: ctx.session.userId ? users.social.canFollow(ctx.session.userId, user.id) : false,
        details: users.details(user.id),
        look: users.looks.look(user.id),
        achievements: users.looks.achievements(user.id),
        contributions: users.contributors.areas(user.id),
        playing: games
          .ongoing()
          .filter((room) => room.colorOf('', user.id))
          .map((room) => room.summary()),
        recent: games.history.recentFor(user.id, 20),
      };
      sendJson(ctx.res, 200, profile);
    })
    .add('GET', '/api/users/:name/live', (ctx) => {
      const live: LiveGame = { gameId: games.liveGameOf(findUser(ctx.params.name!).id) };
      sendJson(ctx.res, 200, live);
    })
    .add('GET', '/api/users/:name/stats/:mode', (ctx) => {
      const user = findUser(ctx.params.name!);
      const mode = ctx.params.mode as Mode;
      if (!MODES.includes(mode)) throw new HttpError('invalidMode');
      sendJson(ctx.res, 200, games.history.modeStats(user.id, mode));
    })
    .add('GET', '/api/users/:name/games', (ctx) => {
      const user = findUser(ctx.params.name!);
      const filters = parseGameFilters(ctx.url.searchParams);
      if (isErrorCode(filters)) throw new HttpError(filters);
      const { vs, ...rest } = filters;
      let vsId: string | undefined;
      if (vs) {
        const opponent = users.findByName(vs);
        if (!opponent) return sendJson(ctx.res, 200, []);
        vsId = opponent.id;
      }
      const before = Number(ctx.url.searchParams.get('before')) || undefined;
      sendJson(ctx.res, 200, games.history.recentFor(user.id, 20, before, { ...rest, ...(vsId ? { vsId } : {}) }));
    })
    .add('GET', '/api/crosstable/:a/:b', (ctx) => {
      // Only id and name leave the server: the stored user also holds the password hash.
      const [a, b] = [findUser(ctx.params.a!), findUser(ctx.params.b!)].map((user) => ({ id: user.id, name: user.name })) as [UserRef, UserRef];
      if (a.id === b.id) throw new HttpError('invalidFilter');
      sendJson(ctx.res, 200, games.history.crosstable(a, b));
    })
    .add('GET', '/api/users/:name/puzzles', (ctx) => sendJson(ctx.res, 200, puzzles.fromGamesOf(findUser(ctx.params.name!).id, ctx.session.userId)))
    .add('GET', '/api/users/:name/activity', (ctx) => {
      const user = findUser(ctx.params.name!);
      const mine = ctx.session.userId === user.id;
      sendJson(ctx.res, 200, profileActivity(deps, user, mine));
    })
    .add('GET', '/api/users/:name/insights/:mode', (ctx) => {
      requireSearch(deps, ctx);
      const user = findUser(ctx.params.name!);
      const mode = ctx.params.mode as Mode;
      if (!(MODES as readonly string[]).includes(mode)) throw new HttpError('invalidMode');
      sendJson(ctx.res, 200, games.history.insights(user.id, mode));
    })
    .add('GET', '/api/feed', (ctx) => {
      const userId = requireUser(ctx);
      sendJson(ctx.res, 200, followingFeed(deps, userId));
    })
    .add('GET', '/api/users/:name/counts', (ctx) => {
      const user = findUser(ctx.params.name!);
      const filters = parseGameFilters(ctx.url.searchParams);
      if (isErrorCode(filters)) throw new HttpError(filters);
      let vsId: string | undefined;
      if (filters.vs) {
        const opponent = users.findByName(filters.vs);
        if (!opponent) return sendJson(ctx.res, 200, { games: 0, rated: 0, wins: 0, losses: 0, draws: 0 });
        vsId = opponent.id;
      }
      sendJson(
        ctx.res,
        200,
        games.history.counts(user.id, {
          ...(filters.mode ? { mode: filters.mode } : {}),
          ...(filters.color ? { color: filters.color } : {}),
          ...(vsId ? { vsId } : {}),
        }),
      );
    })
    .add('POST', '/api/users/:name/follow', (ctx) => {
      const userId = requireUser(ctx);
      if (!socialLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const target = findUser(ctx.params.name!);
      if (target.id === userId) throw new HttpError('cannotFollowSelf');
      if (!users.social.isFollowing(userId, target.id) && users.social.followCounts(userId).following >= MAX_FOLLOWS) {
        throw new HttpError('tooManyFollows');
      }
      if (!users.social.isFollowing(userId, target.id) && !users.social.canFollow(userId, target.id)) throw new HttpError('followRefused');
      if (users.social.follow(userId, target.id)) notice(target.id, 'follow', { actorId: userId });
      sendJson(ctx.res, 200, { followed: true, canFollow: true, ...users.social.followCounts(target.id) });
    })
    .add('DELETE', '/api/users/:name/follow', (ctx) => {
      const userId = requireUser(ctx);
      if (!socialLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const target = findUser(ctx.params.name!);
      users.social.unfollow(userId, target.id);
      sendJson(ctx.res, 200, { followed: false, canFollow: users.social.canFollow(userId, target.id), ...users.social.followCounts(target.id) });
    })
    .add('POST', '/api/users/:name/block', (ctx) => {
      const userId = requireUser(ctx);
      if (!socialLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const target = findUser(ctx.params.name!);
      if (target.id === userId) throw new HttpError('cannotBlockSelf');
      if (!users.social.hasBlocked(userId, target.id) && users.social.blockCount(userId) >= MAX_BLOCKS) throw new HttpError('tooManyBlocks');
      users.social.block(userId, target.id);
      lobby.cancelBetween(userId, target.id);
      scheduled.cancelBetween(userId, target.id);
      refreshChats(userId);
      sendJson(ctx.res, 200, { blocked: true, followed: false, canFollow: false, canChallenge: false, ...users.social.followCounts(target.id) });
    })
    .add('DELETE', '/api/users/:name/block', (ctx) => {
      const userId = requireUser(ctx);
      if (!socialLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const target = findUser(ctx.params.name!);
      users.social.unblock(userId, target.id);
      refreshChats(userId);
      sendJson(ctx.res, 200, {
        blocked: false,
        followed: false,
        canFollow: users.social.canFollow(userId, target.id),
        canChallenge: users.social.canChallenge(userId, target.id),
        ...users.social.followCounts(target.id),
      });
    })
    .add('GET', '/api/following', (ctx) => {
      const userId = requireUser(ctx);
      const online = onlineUsers(userId);
      const playing = playingByUser();
      const followed = users.social.following(userId);
      const ids = followed.map((user) => user.id);
      const ratings = users.allRatingsOf(ids);
      const challengeable = users.social.challengeable(userId, ids);
      const list: FriendView[] = followed.map((user) => ({
        user,
        online: online.has(user.id),
        playing: playing.get(user.id) ?? null,
        ratings: ratings(user.id),
        canChallenge: challengeable.has(user.id),
      }));
      sendJson(ctx.res, 200, list);
    })
    .add('GET', '/api/players', (ctx) => sendJson(ctx.res, 200, playersView(ctx.session.userId, ctx.session.id)))
    .add('GET', '/api/ranking', (ctx) => sendJson(ctx.res, 200, rankingView(null, ctx.url.searchParams, ctx.session.userId)))
    .add('GET', '/api/ranking/puzzles', (ctx) => {
      if (!statsIpLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      sendJson(ctx.res, 200, puzzles.ranking(ctx.session.userId));
    })
    .add('GET', '/api/ranking/:mode', (ctx) => {
      const mode = ctx.params.mode as Mode;
      if (!MODES.includes(mode)) throw new HttpError('invalidMode');
      sendJson(ctx.res, 200, rankingView(mode, ctx.url.searchParams, ctx.session.userId));
    })
    .add('GET', '/api/leaderboard', (ctx) => {
      const online = onlineUsers(ctx.session.userId);
      const board = Object.fromEntries(MODES.map((mode) => [mode, leaders(mode, LEADERBOARD_TOP, online)])) as unknown as Leaderboard;
      sendJson(ctx.res, 200, board);
    })
    .add('GET', '/api/leaderboard/:mode', (ctx) => {
      const mode = ctx.params.mode as Mode;
      if (!MODES.includes(mode)) throw new HttpError('invalidMode');
      const limit = intParam(ctx.url.searchParams, 'limit', 1, LEADERBOARD_MAX, LEADERBOARD_MAX);
      sendJson(ctx.res, 200, leaders(mode, limit, onlineUsers(ctx.session.userId)));
    });
};
