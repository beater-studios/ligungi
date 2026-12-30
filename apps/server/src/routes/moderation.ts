// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import {
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  SUSPENSION_DAYS,
  type ModEmails,
  type ModFairPlay,
  type ModHolidays,
  type ModPuzzles,
  type ModRatings,
  type ModUserView,
  type ReportReason,
  type StudyRoot,
} from '@ligungi/protocol';
import { HttpError, sendJson, type Router, type Context } from '../http.ts';
import { requireUser } from './guards.ts';
import type { StudyRecord } from '../studies.ts';
import { USERNAME_PATTERN } from '../users.ts';

/** Report reasons as the moderators read them on Discord. */
const REPORT_LABELS: Readonly<Record<ReportReason, string>> = {
  cheating: 'Cheating',
  name: 'Offensive name or profile',
  behavior: 'Behavior',
  content: 'Offensive content',
  other: 'Other',
};

/** A player's text in a Discord message: shown as typed, never as formatting. */
const discordText = (text: string): string => text.replace(/[\\`*_~|>#\[\]()-]/g, '\\$&');

/** A moderator's reason or note: required, at most as long as a report. */
const reasonOf = (value: unknown): string => {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (!reason || reason.length > REPORT_DETAILS_MAX) throw new HttpError('reasonRequired');
  return reason;
};

/**
 * Reports, and what moderators do: reports, the log, sanctions, voided games and studies, the site's email sends, the
 * accounts seen on the same network and the fair play signals.
 */
export const registerModerationRoutes = (router: Router, deps: AppDeps): void => {
  const {
    achievements,
    chats,
    closeSessionSockets,
    closeUserSockets,
    config,
    discord,
    emails,
    findUser,
    games,
    holidays,
    hub,
    milestones,
    lobby,
    moderation,
    networks,
    komugiTries,
    notice,
    publishGame,
    explorer,
    puzzles,
    refreshChats,
    reportLimiter,
    scheduled,
    sessions,
    studies,
    users,
    wrapped,
  } = deps;

  /** The signed-in moderator, with their name for the log. */
  const requireModerator = (ctx: Context): { id: string; name: string } => {
    const userId = requireUser(ctx);
    const user = users.findById(userId);
    if (!user || !moderation.isModerator(userId)) throw new HttpError('notModerator');
    return { id: user.id, name: user.name };
  };

  /** A player a moderator acts on; moderators are out of reach (only the server command changes them). */
  const sanctionable = (name: string) => {
    const user = findUser(name);
    if (moderation.isModerator(user.id)) throw new HttpError('cannotModerateModerator');
    return user;
  };

  /** A study a moderator acts on: anyone's but their own, which another moderator looks at. */
  const studyToModerate = (ctx: Context, moderatorId: string): StudyRecord => {
    const study = studies.get(ctx.params.id!);
    if (!study) throw new HttpError('studyNotFound');
    if (study.ownerId === moderatorId) throw new HttpError('ownCase');
    return study;
  };

  router
    .add('POST', '/api/reports', async (ctx) => {
      const userId = requireUser(ctx);
      reportLimiter.require(userId);
      const { username, reason, details, gameId, studyId, chapterId, chapterPath } = (await ctx.body()) as Record<string, unknown>;
      const study = typeof studyId === 'string' ? studies.get(studyId) : undefined;
      if (studyId !== undefined && (!study || !studies.canRead(study, userId, false))) throw new HttpError('studyNotFound');
      // The chapter and move the reporter was on, so a moderator lands on the drawing or comment reported.
      const chapter =
        study && typeof chapterId === 'string' && studies.chapter(study.id, chapterId)
          ? { id: chapterId, path: typeof chapterPath === 'string' && /^\d{1,3}(\.\d{1,3}){0,199}$/.test(chapterPath) ? chapterPath : '' }
          : null;
      const target = study ? users.findById(study.ownerId) : typeof username === 'string' ? users.findByName(username) : undefined;
      if (!target) throw new HttpError('userNotFound');
      if (target.id === userId) throw new HttpError('cannotReportSelf');
      const text = typeof details === 'string' ? details.trim() : '';
      if (!REPORT_REASONS.includes(reason as ReportReason) || text.length > REPORT_DETAILS_MAX) throw new HttpError('invalidReport');
      // Only a game the reported player was in says something about them.
      const reported = typeof gameId === 'string' ? games.get(gameId) : undefined;
      const game = reported && Object.values(reported.seats).some((seat) => seat.userId === target.id) ? reported.id : null;
      // A game in progress keeps its page leave counts in memory until its next move: the report reads them saved.
      if (game) games.save(game);
      // The chat goes along only between the two players of the game: nobody else could read it to report it.
      const room = game && !study ? games.get(game) : undefined;
      const chat = Boolean(room && chats.colorOf(room, userId) && chats.colorOf(room, target.id) && chats.hasLines(room.id));
      const result = moderation.report(userId, target.id, reason as ReportReason, text, game, study?.id ?? null, chapter, chat);
      if (result === 'alreadyReported') throw new HttpError('alreadyReported');
      sendJson(ctx.res, 200, { ok: true });
      // The moderators hear of it on Discord at once, with a link to what was reported.
      const origin = discord.siteOrigin;
      if (origin) {
        // The moderators read this channel: one who is reported is not told by whom, which a game would also give away.
        const hidden = moderation.isModerator(target.id);
        const where = study
          ? `${origin}/study/${study.id}${chapter ? `?chapter=${chapter.id}${chapter.path ? `&move=${chapter.path}` : ''}` : ''}`
          : game && !hidden
            ? `${origin}/${game}`
            : `${origin}/@/${target.name}`;
        const lines = [
          `**New report** · ${REPORT_LABELS[reason as ReportReason]}${study ? ` · study "${discordText(study.title)}"` : ''}${chat && !hidden ? ' · with the chat of the game' : ''}`,
          `${discordText(target.name)}${hidden ? '' : `, reported by ${discordText(users.findById(userId)?.name ?? '?')}`}`,
          ...(text && !hidden ? [`> ${discordText(text).replace(/\n/g, '\n> ')}`] : []),
          `<${where}> · <${origin}/mod>`,
        ];
        void discord.notifyModerators(lines.join('\n'));
      }
    })
    .add('POST', '/api/mod/studies/:id/hide', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { hidden, reason } = (await ctx.body()) as { hidden?: unknown; reason?: unknown };
      const text = reasonOf(reason);
      const study = studyToModerate(ctx, moderator.id);
      const hide = hidden !== false;
      studies.setHidden(study.id, hide);
      moderation.log(
        hide ? 'hideStudy' : 'unhideStudy',
        moderator.name,
        { id: study.ownerId, name: study.ownerName },
        `${study.title} (${study.id}) · ${text}`,
      );
      if (hide !== study.hidden) notice(study.ownerId, hide ? 'studyHidden' : 'studyRestored', { subject: study.title, ref: study.id });
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/studies/:id/chapters/:chapterId/clear-drawings', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { reason } = (await ctx.body()) as { reason?: unknown };
      const text = reasonOf(reason);
      const study = studyToModerate(ctx, moderator.id);
      const chapter = studies.chapter(study.id, ctx.params.chapterId!);
      if (!chapter) throw new HttpError('studyNotFound');
      // Every arrow and painted square of the chapter goes; the moves and comments stay.
      const strip = <T extends StudyRoot>(node: T): T => ({ ...node, shapes: [], children: node.children.map(strip) });
      studies.updateChapter(study.id, chapter.id, { root: strip(chapter.root) });
      moderation.log('clearDrawings', moderator.name, { id: study.ownerId, name: study.ownerName }, `${study.title} (${study.id}) · ${chapter.name} · ${text}`);
      notice(study.ownerId, 'studyDrawingsCleared', { subject: study.title, ref: study.id });
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/studies/:id/delete', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { reason } = (await ctx.body()) as { reason?: unknown };
      const text = reasonOf(reason);
      const study = studyToModerate(ctx, moderator.id);
      studies.delete(study.id);
      moderation.log('deleteStudy', moderator.name, { id: study.ownerId, name: study.ownerName }, `${study.title} (${study.id}) · ${text}`);
      notice(study.ownerId, 'studyDeleted', { subject: study.title });
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('GET', '/api/mod/reports', (ctx) => {
      const { id } = requireModerator(ctx);
      const status = ctx.url.searchParams.get('status') === 'closed' ? 'closed' : 'open';
      sendJson(ctx.res, 200, moderation.reports(status, id));
    })
    .add('POST', '/api/mod/reports/:id/close', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { resolution } = (await ctx.body()) as { resolution?: unknown };
      const text = reasonOf(resolution);
      const report = moderation.reportById(ctx.params.id!);
      if (!report) throw new HttpError('reportNotFound');
      const involved = [report.reporter.id, report.target.id].includes(moderator.id);
      if (involved && moderation.hasOther(moderator.id)) throw new HttpError('ownCase');
      if (!moderation.closeReport(report.id, moderator.name, text)) throw new HttpError('reportClosed');
      // Old messages kept only for this report go now.
      chats.sweep();
      // The game would tell a moderator who reported them.
      moderation.log('closeReport', moderator.name, report.target, text, moderation.isModerator(report.target.id) ? null : report.gameId);
      notice(report.reporter.id, 'reportClosed', { ref: report.target.id });
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('GET', '/api/mod/puzzles', (ctx) => {
      requireModerator(ctx);
      const view: ModPuzzles = { fast: puzzles.fastSolvers(), disliked: puzzles.disliked() };
      sendJson(ctx.res, 200, view);
    })
    .add('GET', '/api/mod/ratings', (ctx) => {
      requireModerator(ctx);
      const view: ModRatings = { concentrated: users.rankings.concentratedRatings() };
      sendJson(ctx.res, 200, view);
    })
    .add('GET', '/api/mod/holidays', (ctx) => {
      requireModerator(ctx);
      const view: ModHolidays = { on: holidays.on, firstMate: holidays.firstMate() };
      sendJson(ctx.res, 200, view);
    })
    .add('POST', '/api/mod/holidays', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { on } = (await ctx.body()) as { on?: unknown };
      if (typeof on !== 'boolean') throw new HttpError('invalidHolidays');
      if (on !== holidays.on) {
        holidays.turn(on);
        moderation.log(on ? 'holidaysOn' : 'holidaysOff', moderator.name, null, null);
        for (const client of hub.clients()) hub.send(client, { t: 'holidays', on });
      }
      const view: ModHolidays = { on, firstMate: holidays.firstMate() };
      sendJson(ctx.res, 200, view);
    })
    .add('POST', '/api/mod/holidays/first-mate', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { game } = (await ctx.body()) as { game?: unknown };
      // Another game may have come first since the page was loaded, or this one been voided.
      if (typeof game !== 'string' || !holidays.confirmFirstMate(game)) throw new HttpError('gameNotFound');
      moderation.log('firstMate', moderator.name, holidays.firstMate()!.winner, null, game);
      sendJson(ctx.res, 200, holidays.firstMate());
    })
    .add('GET', '/api/mod/emails', (ctx) => {
      requireModerator(ctx);
      const view: ModEmails = { plan: config.mailPlan, mailboxes: emails.usage() };
      sendJson(ctx.res, 200, view);
    })
    .add('GET', '/api/mod/log', (ctx) => {
      requireModerator(ctx);
      sendJson(ctx.res, 200, moderation.entries());
    })
    .add('GET', '/api/mod/users/:name', (ctx) => {
      requireModerator(ctx);
      const user = findUser(ctx.params.name!);
      const view: ModUserView = {
        user: { id: user.id, name: user.name },
        moderator: moderation.isModerator(user.id),
        suspension: moderation.suspension(user.id),
        chatSuspension: moderation.chatSuspension(user.id),
        openReports: moderation.openReportsAbout(user.id),
        log: moderation.entries(user.id, 50),
      };
      sendJson(ctx.res, 200, view);
    })
    .add('GET', '/api/mod/users/:name/networks', (ctx) => {
      requireModerator(ctx);
      sendJson(ctx.res, 200, networks.sharedWith(findUser(ctx.params.name!).id));
    })
    .add('GET', '/api/mod/users/:name/fair-play', (ctx) => {
      requireModerator(ctx);
      const { id } = findUser(ctx.params.name!);
      const view: ModFairPlay = { games: games.signals.forPlayer(id), tries: komugiTries.forPlayer(id), networks: networks.configured };
      sendJson(ctx.res, 200, view);
    })
    .add('POST', '/api/mod/users/:name/suspend', async (ctx) => {
      const moderator = requireModerator(ctx);
      const target = sanctionable(ctx.params.name!);
      const { days, reason } = (await ctx.body()) as { days?: unknown; reason?: unknown };
      if (!SUSPENSION_DAYS.includes(days as number | null)) throw new HttpError('invalidSuspension');
      const text = reasonOf(reason);
      moderation.suspend(target.id, days as number | null, text);
      puzzles.rankingChanged();
      // Out everywhere at once: no session, no socket, nothing left waiting in the lobby nor scheduled before the
      // suspension ends, and the games in progress lost.
      lobby.cancelUser(target.id);
      scheduled.suspend(target.id, moderation.suspension(target.id)?.until ?? null);
      games.forfeitAll(target.id);
      closeSessionSockets(sessions.deleteOtherSessions(target.id, ''));
      closeUserSockets(target.id);
      moderation.log('suspend', moderator.name, { id: target.id, name: target.name }, `${days === null ? '∞' : `${String(days)}d`} · ${text}`);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/users/:name/unsuspend', async (ctx) => {
      const moderator = requireModerator(ctx);
      const target = findUser(ctx.params.name!);
      if (!moderation.suspension(target.id)) throw new HttpError('notSuspended');
      const { reason } = (await ctx.body()) as { reason?: unknown };
      const text = reasonOf(reason);
      moderation.unsuspend(target.id);
      puzzles.rankingChanged();
      moderation.log('unsuspend', moderator.name, { id: target.id, name: target.name }, text);
      notice(target.id, 'suspensionLifted');
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/users/:name/suspend-chat', async (ctx) => {
      const moderator = requireModerator(ctx);
      const target = sanctionable(ctx.params.name!);
      const { days, reason } = (await ctx.body()) as { days?: unknown; reason?: unknown };
      if (!SUSPENSION_DAYS.includes(days as number | null)) throw new HttpError('invalidSuspension');
      const text = reasonOf(reason);
      moderation.suspendChat(target.id, days as number | null, text);
      moderation.log('suspendChat', moderator.name, { id: target.id, name: target.name }, `${days === null ? '∞' : `${String(days)}d`} · ${text}`);
      notice(target.id, 'chatSuspended', days === null ? {} : { subject: String(days) });
      refreshChats(target.id);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/users/:name/unsuspend-chat', async (ctx) => {
      const moderator = requireModerator(ctx);
      const target = findUser(ctx.params.name!);
      if (!moderation.chatSuspension(target.id)) throw new HttpError('chatNotSuspended');
      const { reason } = (await ctx.body()) as { reason?: unknown };
      const text = reasonOf(reason);
      moderation.unsuspendChat(target.id);
      moderation.log('unsuspendChat', moderator.name, { id: target.id, name: target.name }, text);
      notice(target.id, 'chatRestored');
      refreshChats(target.id);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/users/:name/rename', async (ctx) => {
      const moderator = requireModerator(ctx);
      const target = sanctionable(ctx.params.name!);
      const { username, reason } = (await ctx.body()) as { username?: unknown; reason?: unknown };
      if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) throw new HttpError('invalidUsername');
      const text = reasonOf(reason);
      if (!users.rename(target.id, username)) throw new HttpError('usernameTaken');
      puzzles.rankingChanged();
      games.renameUser(target.id, username);
      lobby.renameUser(target.id, username);
      // Their sockets carry the old name: reconnecting picks up the new one.
      closeUserSockets(target.id);
      moderation.log('rename', moderator.name, { id: target.id, name: username }, `${target.name} → ${username} · ${text}`);
      notice(target.id, 'renamed', { subject: username });
      sendJson(ctx.res, 200, { user: { id: target.id, name: username } });
    })
    .add('POST', '/api/mod/users/:name/clear-profile', async (ctx) => {
      const moderator = requireModerator(ctx);
      const target = sanctionable(ctx.params.name!);
      const { reason } = (await ctx.body()) as { reason?: unknown };
      const text = reasonOf(reason);
      // The bio and the linked profiles are what can offend; the country stays.
      users.setDetails(target.id, { ...users.details(target.id), bio: '', links: {} });
      moderation.log('clearProfile', moderator.name, { id: target.id, name: target.name }, text);
      notice(target.id, 'profileCleared');
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/mod/games/:id/void', async (ctx) => {
      const moderator = requireModerator(ctx);
      const { reason } = (await ctx.body()) as { reason?: unknown };
      const text = reasonOf(reason);
      // Undoing a game gives its points back: never decided by one of its players.
      if (Object.values(games.get(ctx.params.id!)?.seats ?? {}).some((seat) => seat.userId === moderator.id)) throw new HttpError('ownCase');
      const room = games.voidGame(ctx.params.id!);
      if (room === 'gameNotFound') throw new HttpError('gameNotFound');
      if (room === 'gameNotVoidable') throw new HttpError('gameNotVoidable');
      achievements.gameVoided(room);
      holidays.gameVoided([room.seats.white.userId, room.seats.black.userId]);
      milestones.gameVoided([room.seats.white.userId, room.seats.black.userId]);
      wrapped.gameVoided(room.id);
      explorer.gameVoided(room.id);
      moderation.log('void', moderator.name, null, text, room.id);
      for (const seat of Object.values(room.seats)) if (seat.userId) notice(seat.userId, 'gameVoided', { ref: room.id });
      publishGame(room);
      sendJson(ctx.res, 200, { ok: true });
    });
};
