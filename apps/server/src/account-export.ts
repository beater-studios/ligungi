// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from './app.ts';
import type { UserRecord } from './users.ts';

/**
 * Everything the site keeps about an account, for its owner to download (LGPD access right). `sessionId` is the
 * session asking, marked as the current one.
 */
export const accountExport = (deps: AppDeps, user: UserRecord, sessionId: string) => {
  const {
    arenas,
    challengeStore,
    chats,
    config,
    discord,
    emails,
    games,
    moderation,
    komugiTries,
    networks,
    notices,
    posts,
    push,
    puzzles,
    racers,
    scheduled,
    seekStore,
    sessions,
    studies,
    swiss,
    twoFactor,
    users,
    wrapped,
  } = deps;

  const userId = user.id;
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    about: 'Personal data held by ligungi for this account (LGPD access right). Display preferences live only in your browser.',
    exportedAt: iso(config.now()),
    account: { id: user.id, username: user.name, createdAt: iso(user.createdAt), role: moderation.isModerator(userId) ? 'moderator' : 'player' },
    // The address and whether it is confirmed; never the links sent to it, which are only kept as hashes.
    email: (() => {
      const state = emails.state(userId);
      return state ? { address: state.address, confirmed: state.verified, waitingForConfirmation: state.pending } : null;
    })(),
    settings: {
      challengePolicy: users.social.challengePolicy(userId),
      followPolicy: users.social.followPolicy(userId),
      chat: users.social.chatEnabled(userId),
      puzzleRanking: puzzles.onRanking(userId),
    },
    profile: users.details(userId),
    look: users.looks.look(userId),
    achievements: users.looks.achievements(userId).map(({ id, at, game, levels }) => ({
      achievement: id,
      date: iso(at),
      game,
      ...(levels ? { levels: levels.map(({ level, at: reached }) => ({ level, date: iso(reached) })) } : {}),
    })),
    // The contributor mark on the profile, given by the maintainers.
    contributions: users.contributors.exportFor(userId).map(({ area, at }) => ({ area, date: iso(at) })),
    puzzles: (() => {
      const { rating, history } = puzzles.dashboard(userId);
      const { best } = puzzles.runs(userId);
      const votes = puzzles.votes(userId).map(({ at, ...vote }) => ({ ...vote, date: iso(at) }));
      return {
        rating,
        tries: history,
        solved: puzzles.solved(userId),
        runs: puzzles.allRuns(userId),
        best,
        votes,
        opened: puzzles.openings(userId).map(({ puzzle, at }) => ({ puzzle, date: iso(at) })),
        holidays: puzzles.holidaySolves(userId).map(({ at, ...solve }) => ({ ...solve, date: iso(at) })),
        dailyDays: puzzles.dailySolvedDays(userId),
      };
    })(),
    // Each race with how its score went up: milliseconds from the start and the score then.
    racer: racers.allResults(userId).map(({ score, points, at }) => ({ score, points, at: iso(at) })),
    bookmarks: games.bookmarks(userId).map((bookmark) => ({ game: bookmark.game.id, note: bookmark.note, bookmarkedAt: iso(bookmark.bookmarkedAt) })),
    likedStudies: studies.likesBy(userId).map(({ studyId, at }) => ({ study: studyId, likedAt: iso(at) })),
    studies: studies.byOwner(userId).map((study) => ({
      id: study.id,
      title: study.title,
      description: study.description,
      visibility: study.visibility,
      topics: study.topics,
      updatedAt: iso(study.updatedAt),
      chapters: studies.chapters(study.id),
    })),
    lessons: users.training.lessonProgress(userId),
    // Kept from the first time it was opened after the year was over; the other players in it are only their ids.
    wrapped: wrapped.exportFor(userId).map(({ createdAt, ...kept }) => ({ ...kept, createdAt: iso(createdAt) })),
    wrappedTotals: wrapped.totalsFor(userId),
    practice: users.training.practiceProgress(userId),
    // The player's own messages, never the opponent's. Whether the account passed the age check of the chat, never the date of birth.
    ageChecked: users.ageChecked(userId),
    chat: chats.exportFor(userId).map(({ at, ...line }) => ({ ...line, date: iso(at) })),
    // The games whose chat the player muted, kept while the game or its messages are.
    mutedChats: chats.mutedBy(userId),
    // What moderation holds about the account: the suspension in force, the reports it made and the actions taken on
    // it (without naming the moderator).
    moderation: {
      suspension: moderation.suspension(userId),
      chatSuspension: moderation.chatSuspension(userId),
      reportsMade: moderation.reportsBy(userId).map((report) => ({
        createdAt: iso(report.createdAt),
        player: report.target.name,
        reason: report.reason,
        details: report.details,
        gameId: report.gameId,
        studyId: report.studyId,
        status: report.status,
      })),
      actionsOnAccount: moderation.entries(userId, -1).map((entry) => ({ action: entry.action, date: iso(entry.createdAt), details: entry.details })),
    },
    // Whether it is on, never the secret or the recovery codes (stored only as hashes).
    twoFactor: (({ enabled, enabledAt, recoveryCodesLeft }) => ({
      enabled,
      enabledAt: enabledAt === null ? null : iso(enabledAt),
      recoveryCodesLeft,
    }))(twoFactor.state(userId)),
    ratings: users.ratings(userId),
    trophies: arenas.trophiesOf(userId).map(({ at, ...trophy }) => ({ ...trophy, date: iso(at) })),
    arenas: arenas.exportFor(userId).map(({ joinedAt, ...entry }) => ({ ...entry, joinedAt: iso(joinedAt) })),
    swiss: swiss.exportFor(userId).map(({ joinedAt, ...entry }) => ({ ...entry, joinedAt: iso(joinedAt) })),
    discord: discord.exportFor(userId),
    discordPosts: posts.exportFor(userId).map(({ postedAt, ...post }) => ({ ...post, postedAt: iso(postedAt) })),
    scheduledGames: (({ games: proposed, attendance }) => ({
      games: proposed.map(({ startsAt, createdAt, ...game }) => ({ ...game, startsAt: iso(startsAt), createdAt: iso(createdAt) })),
      attendance: attendance.map(({ at, ...entry }) => ({ ...entry, date: iso(at) })),
    }))(scheduled.exportFor(userId)),
    following: users.social.following(userId).map((entry) => entry.name),
    followers: users.social.followers(userId).map((entry) => entry.name),
    blocked: users.social.blocked(userId).map((entry) => entry.name),
    notices: notices
      .exportFor(userId)
      .map(({ kind, actor, subject, ref, createdAt, read }) => ({ kind, player: actor, subject, ref, date: iso(createdAt), read })),
    sessions: sessions.listForUser(userId).map((session) => ({
      current: session.id === sessionId,
      createdAt: iso(session.createdAt),
      lastActive: iso(session.seenAt),
      browser: session.userAgent,
    })),
    // The networks the account was used from in the last 30 days, as the keyed hash the server keeps, never the address.
    networks: networks
      .exportFor(userId)
      .map(({ hash, firstSeen, lastSeen, seen }) => ({ fingerprint: hash, firstSeen: iso(firstSeen), lastSeen: iso(lastSeen), seen })),
    // The devices with notifications on while the site is closed: the browser's push service and when, never the keys.
    pushDevices: push.exportFor(userId).map(({ service, createdAt }) => ({ service, since: iso(createdAt) })),
    // Each game with the player's own fair play signals while they are kept (90 days after it ended): the think time of
    // their moves, the rhythm measured from them and what their page reported during their own turns.
    games: (() => {
      const signals = games.signals.exportFor(userId);
      return games.history.exportFor(userId).map((game) => ({ ...game, fairPlay: signals.get(game.id) ?? null }));
    })(),
    // Tries to load Komugi while the engines rested for a tournament, made signed in with this account, kept 30 days.
    komugiTries: komugiTries.exportFor(userId).map(({ at, tournament, fingerprint, browser }) => ({ date: iso(at), tournament, fingerprint, browser })),
    // Only correspondence challenges and seeks are stored; the others live in memory for at most two hours.
    seeks: seekStore.forUser(userId).map((seek) => ({ id: seek.id, createdAt: iso(seek.createdAt), settings: seek.settings })),
    challenges: challengeStore.forUser(userId).map((challenge) => ({
      id: challenge.id,
      createdAt: iso(challenge.createdAt),
      sent: challenge.owner.userId === userId,
      opponent: challenge.owner.userId === userId ? (challenge.destination?.name ?? null) : challenge.owner.name,
      status: challenge.status,
      settings: challenge.settings,
      gameId: challenge.gameId,
    })),
  };
};
