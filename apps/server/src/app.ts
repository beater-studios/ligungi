// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { moveToString, opposite, toFen, type Color } from '@ligungi/engine';
import {
  DAY_MS,
  CORRESPONDENCE_WAIT_DAYS,
  ERROR_MESSAGES,
  SHORT_LINKS,
  TV_RECENT_MOVES,
  WRAPPED,
  holidaysOpen,
  type AchievementId,
  type ChatLine,
  type EngineRest,
  type LobbyView,
  type NoticeKind,
  type NoticeView,
  type RaceView,
  type TvGame,
} from '@ligungi/protocol';
import { WebSocketServer } from 'ws';
import { attempt } from './attempt.ts';
import { EPHEMERAL_SESSION, migratedSessionCookies, Sessions, parseCookies, sessionCookie, sessionIdOf, type Session } from './auth.ts';
import { Achievements } from './achievements.ts';
import { Holidays } from './holidays.ts';
import { sweepLeftovers } from './leftovers.ts';
import { Milestones } from './milestones.ts';
import { Wrapped } from './wrapped.ts';
import { arenaMessage } from './arena-announce.ts';
import { Arenas } from './arenas.ts';
import { swissMessage } from './swiss-announce.ts';
import { SwissTournaments } from './swiss.ts';
import { ActivityHalls } from './discordActivity.ts';
import { Racers, samePlayer } from './racer.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerAccountRoutes } from './routes/account.ts';
import { registerEmailRoutes } from './routes/email.ts';
import { emailGuarded } from './routes/guards.ts';
import { Emails } from './emails.ts';
import { MailDomains } from './mail-domains.ts';
import { registerArenaRoutes } from './routes/arena.ts';
import { registerChatRoutes } from './routes/chat.ts';
import { registerScheduledRoutes } from './routes/scheduled.ts';
import { registerSwissRoutes } from './routes/swiss.ts';
import { ScheduledGames } from './scheduled.ts';
import { MatchmakingPosts } from './matchmaking.ts';
import { PROVISIONAL_DEVIATION } from './glicko.ts';
import { registerDiscordActivityRoutes } from './routes/discordActivity.ts';
import { registerDiscordRoutes } from './routes/discord.ts';
import { registerModerationRoutes } from './routes/moderation.ts';
import { registerStudiesRoutes } from './routes/studies.ts';
import { registerCommunityRoutes } from './routes/community.ts';
import { registerPlayRoutes } from './routes/play.ts';
import { registerTrainingRoutes } from './routes/training.ts';
import { registerPushRoutes } from './routes/push.ts';
import { ChallengeStore } from './challenges.ts';
import { Chats } from './chat.ts';
import type { ServerConfig } from './config.ts';
import { openDatabase, transaction, type Db } from './db.ts';
import { DiscordLinks } from './discord.ts';
import { DraftExplorer } from './explorer.ts';
import { Games, type Player } from './games.ts';
import { randomId } from './ids.ts';
import {
  clientIp,
  type Context,
  DISCORD_PROXY,
  HttpError,
  isEngineFile,
  type LayeredLimiter,
  readJson,
  redirect,
  requestUrl,
  Router,
  sendError,
  sendText,
  serveStatic,
} from './http.ts';
import { Hub, type Client } from './hub.ts';
import { ServerLag } from './lag.ts';
import { Lobby, type Challenge } from './lobby.ts';
import { Moderation } from './moderation.ts';
import { AccountNetworks, limitKeyOf } from './networks.ts';
import { KomugiTries } from './komugi-tries.ts';
import { Notices, type NoticeDetails } from './notices.ts';
import { PuzzleStore } from './puzzles.ts';
import { Push } from './push.ts';
import type { GameRoom } from './room.ts';
import { SeekStore } from './seeks.ts';
import { Studies } from './studies.ts';
import { Tv } from './tv.ts';
import { TwoFactor } from './two-factor.ts';
import { DELETED_NAME, ANONYMOUS_NAME, Users } from './users.ts';
import { SOCKETS_PER_SESSION, createLimits, socketsPerNetwork } from './limits.ts';
import { createPlayerLists } from './player-lists.ts';
import { createSocketHandler } from './ws.ts';

const HEARTBEAT_MS = 30_000;
const SESSION_SWEEP_MS = 6 * 3_600_000;
/** An account whose email is never confirmed is deleted after this long, as the privacy page says. */
const UNCONFIRMED_KEPT_DAYS = 7;
/**
 * Expired challenges are canceled within this delay even if nobody opens them (the receiver's list updates), and the
 * seeks of an owner who did not come back close this soon after their grace.
 */
const CHALLENGE_SWEEP_MS = 15_000;
/** How often the Discord posts of games no longer open are looked for, to take them down. */
const POST_SWEEP_MS = 60_000;
/** Live games listed for the TV and the home page. */
const TV_GAMES = 24;
const TV_PUBLISH_MS = 500;
/** The least time between two publications of the scores of a race to the players who did not just move. */
const RACE_PUBLISH_MS = 250;
/** How long the lobby waits to hear that players connected or left, for all of them at once. */
const ONLINE_PUBLISH_MS = 250;
/** How often the Arena and Swiss schedules run: reminders, start, pairings and the end. */
const ARENA_TICK_MS = 2_000;
/** How often the scheduled games are looked at: reminders, starts and no-shows. */
const SCHEDULED_TICK_MS = 5_000;
/** Changes to an Arena (a game ending, a player joining) are gathered and sent at most this often. */
const ARENA_PUBLISH_MS = 250;
/** A game's spectator count is sent at most this often, so a crowd arriving at once is one message, not one each. */
const SPECTATORS_PUBLISH_MS = 2_000;
/** Cloudflare Web Analytics: no cookies, aggregate only; its edge injects this script into the HTML. */
const ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com';
const ANALYTICS_REPORT = 'https://cloudflareinsights.com';

/** Where Discord shows an Activity: its clients (web, desktop, mobile) and the Activity frames themselves. */
const DISCORD_FRAMES = 'https://discord.com https://*.discord.com https://discordapp.com https://*.discordapp.com https://*.discordsays.com';

/**
 * The Komugi worker's script (built from `apps/web/src/komugi/engine.worker.ts`) and onnxruntime-web's runtime modules
 * (`scripts/komugi-assets.sh`). A worker loaded from a same-origin URL runs under the policy of its own response, not
 * the page's, so only these responses get the engine's exceptions and every page keeps the strict policy. The names
 * allow no `%`: the server decodes the path to find the file, so an encoded `/` could name another file than the one
 * matched here (the URL parser already resolves `.` and `..` segments).
 */
const ENGINE_WORKER_PATH = /^\/(?:assets\/engine\.worker-[\w-]+\.js|komugi\/ort-\d[\w.-]*\/[\w.-]+\.mjs)$/;

const contentSecurityPolicy = (analytics: boolean, embedded = false, https = false, engine = false): string =>
  [
    "default-src 'self'",
    // The engine's 'wasm-unsafe-eval' lets onnxruntime-web and Komugi's mate solver compile their WebAssembly; it allows
    // no JavaScript eval.
    `script-src 'self'${engine ? " 'wasm-unsafe-eval'" : ''}${analytics ? ` ${ANALYTICS_SCRIPT}` : ''}`,
    `connect-src 'self'${analytics ? ` ${ANALYTICS_REPORT}` : ''}`,
    // Inside Discord the call's people show with their Discord avatars.
    `img-src 'self' data:${embedded ? ' https://cdn.discordapp.com' : ''}`,
    // Inline style attributes stay allowed (the board and the components set them); a <style> element never is.
    "style-src 'self' 'unsafe-inline'",
    "style-src-elem 'self'",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
    embedded ? `frame-ancestors ${DISCORD_FRAMES}` : "frame-ancestors 'none'",
    // Behind HTTPS only: over plain HTTP in development it would point every request at an HTTPS that is not there.
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');

/** Browser features the site never uses, denied to it and to anything it could embed. */
const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), display-capture=(), browsing-topics=()';

export interface App {
  readonly server: Server;
  readonly db: Db;
  readonly games: Games;
  readonly discord: DiscordLinks;
  readonly arenas: Arenas;
  readonly swiss: SwissTournaments;
  readonly scheduled: ScheduledGames;
  readonly posts: MatchmakingPosts;
  readonly lobby: Lobby;
  close(): Promise<void>;
}

/**
 * Everything the routes, the WebSocket and the timers share: the stores, the live game state, the rate limits and the
 * helpers that act across them. Built once per server.
 */
const createDeps = (config: ServerConfig) => {
  const db = openDatabase(config.databasePath);
  const sessions = new Sessions(db, config.now);
  const twoFactor = new TwoFactor(db, config.now, config.twoFactorKey ?? null);
  const moderation = new Moderation(db, config.now);
  const networks = new AccountNetworks(db, config.ipHashKey ?? null, config.now);
  const komugiTries = new KomugiTries(db, config.ipHashKey ?? null, config.now);
  const users = new Users(db, config.now);
  const emails = new Emails(db, {
    now: config.now,
    mail: config.mail,
    origin: config.siteOrigin,
    plan: config.mailPlan,
    dailyCap: config.mailDailyCap,
    resetReserve: config.mailResetReserve,
  });
  const mailDomains = new MailDomains({ resolver: config.mailDns, now: config.now });
  const notices = new Notices(db, config.now);
  const chats = new Chats(db, users, moderation, config.now);
  const hub = new Hub();
  const lag = new ServerLag();
  const {
    authLimiter,
    loginGuard,
    sessionLimiter,
    writeIpLimiter,
    exportLimiter,
    reportLimiter,
    discordLimiter,
    studyLimiter,
    searchLimiter,
    searchIpLimiter,
    gameIpLimiter,
    statsIpLimiter,
    guestChallengeLimiter,
    activityLimiter,
    puzzleLimiter,
    trainingLimiter,
    raceIpLimiter,
    raceLimiter,
    activityRoomsLimiter,
    activitySignInIpLimiter,
    activitySignInLimiter,
    arenaLimiter,
    swissLimiter,
    lobbyLimiter,
    challengePushLimiter,
    socialLimiter,
    pushLimiter,
    queueLimiter,
    chatLimiter,
    mailAccountLimiter,
    mailIpLimiter,
    mailTargetLimiter,
    resendCooldown,
    forgotLimiter,
    resetAccountLimiter,
    resetSenderLimiter,
    discordNoticeLimiter,
    tokenFailures,
  } = createLimits(config.now, { mailIpLimits: config.mailIpLimits, mailDailyCap: config.mailDailyCap });
  const csp = contentSecurityPolicy(config.cloudflareWebAnalytics, false, config.secureCookies);
  const activityCsp = contentSecurityPolicy(config.cloudflareWebAnalytics, true, config.secureCookies);
  const engineCsp = contentSecurityPolicy(config.cloudflareWebAnalytics, false, config.secureCookies, true);

  const toPlayer = (session: Session): Player => {
    const user = session.userId ? users.findById(session.userId) : undefined;
    return { sessionId: session.id, userId: user?.id ?? null, name: user?.name ?? ANONYMOUS_NAME };
  };

  /** Sends a user, on every device, the correspondence games waiting for their move. */
  const sendTurns = (userId: string): void => {
    const waiting = games
      .ongoing()
      .filter((room) => room.daysPerMove !== null && room.waitingOn().some((color) => room.seats[color].userId === userId))
      .map((room) => room.summary());
    for (const client of hub.ofUser(userId)) hub.send(client, { t: 'turns', games: waiting });
  };

  const sendNotices = (userId: string): void => {
    const pages = hub.ofUser(userId);
    if (pages.length === 0) return;
    const list = notices.list(userId);
    for (const client of pages) hub.send(client, { t: 'notices', notices: list });
  };

  const push = new Push(db, { config: config.push, fetch: config.fetch, now: config.now });
  const connected = (userId: string): boolean => hub.ofUser(userId).some((client) => !client.watching);
  /**
   * The ply each correspondence game last told each player to move at (keyed by game and color, since a blind draft
   * waits on both), so a broadcast without a move tells nobody again.
   */
  const turnPushed = new Map<string, number>();

  /**
   * Tells the player to move in a correspondence game, on the devices where they turned on notifications with the site
   * closed. Only when they have no page of the site open: an open page tells them itself.
   */
  const pushTurn = (room: GameRoom): void => {
    if (room.daysPerMove === null) return;
    if (room.status !== 'started' || room.game.outcome) {
      for (const color of ['white', 'black'] as const) turnPushed.delete(`${room.id}:${color}`);
      return;
    }
    for (const color of room.waitingOn()) {
      const seat = room.seats[color];
      const key = `${room.id}:${color}`;
      if (!seat.userId || turnPushed.get(key) === room.plies) continue;
      turnPushed.set(key, room.plies);
      if (connected(seat.userId)) continue;
      const opponent = room.seats[opposite(color)];
      void push.send(
        seat.userId,
        { kind: 'turn', path: `/${room.id}`, name: opponent.userId ? opponent.name : null, mode: room.mode },
        { ttlSeconds: room.daysPerMove * 86_400, urgency: 'normal', topic: `turn-${room.id}` },
      );
    }
  };

  /** Challenges already sent to their player's devices, while they wait for an answer. */
  const challengePushed = new Set<string>();

  /** Records a notice for the bell and shows it at once wherever the player is connected. */
  const notice = (userId: string, kind: NoticeKind, details?: NoticeDetails): void => {
    if (notices.add(userId, kind, details)) sendNotices(userId);
  };

  const publishRoom = (room: GameRoom) =>
    hub.publish(`game:${room.id}`, (client) => ({
      t: 'game',
      game: room.view(client.player.sessionId, client.player.userId),
    }));
  const publishGame = (room: GameRoom) => {
    publishRoom(room);
    // The other player may be anywhere on the site, waiting for this move.
    if (room.daysPerMove !== null) {
      for (const seat of Object.values(room.seats)) if (seat.userId) sendTurns(seat.userId);
      pushTurn(room);
    } else {
      publishTv();
      watchLiveExpiry();
    }
  };

  /** Sends a player the game's chat as they may see it now, on every page where they have the game open. */
  const sendChat = (room: GameRoom, color: Color): void => {
    for (const client of hub.subscribers(`game:${room.id}`)) {
      if (chats.colorOf(room, client.player.userId) === color) hub.send(client, { t: 'chat', chat: chats.view(room, color) });
    }
  };
  const publishChat = (room: GameRoom): void => {
    sendChat(room, 'white');
    sendChat(room, 'black');
  };
  /** A new message, to the two players only, and only to one who reads the chat (`Chats.reads`). */
  const publishChatLine = (room: GameRoom, line: ChatLine): void => {
    for (const client of hub.subscribers(`game:${room.id}`)) {
      const color = chats.colorOf(room, client.player.userId);
      if (color && chats.reads(room, color)) hub.send(client, { t: 'chatLine', game: room.id, line });
    }
  };
  /** After something about a player changed what they or their opponents may do in the chat of the games they have open. */
  const refreshChats = (userId: string): void => {
    const open = new Set(hub.clients().flatMap((client) => [...client.topics].filter((topic) => topic.startsWith('game:'))));
    // Only the player's own games are loaded: anyone may follow any finished one, and each load replays it.
    for (const id of games.seatedIn(
      userId,
      [...open].map((topic) => topic.slice('game:'.length)),
    )) {
      const room = games.get(id);
      if (room && chats.colorOf(room, userId)) publishChat(room);
    }
  };

  const discord = new DiscordLinks(db, users, { config: config.discord, fetch: config.fetch, now: config.now });

  const games = new Games(db, users, {
    now: config.now,
    abortAfterMs: config.abortAfterMs,
    claimAfterMs: config.claimAfterMs,
    broadcast: publishGame,
    presenceChanged: publishRoom,
    queueChanged: (room, color) => {
      for (const client of hub.subscribers(`game:${room.id}`)) {
        const { sessionId, userId } = client.player;
        if (room.colorOf(sessionId, userId) === color) hub.send(client, { t: 'game', game: room.view(sessionId, userId) });
      }
    },
    ratingsChanged: (userIds) => discord.ratingsChanged(userIds),
    finished: (room) => {
      const players = [room.seats.white.userId, room.seats.black.userId];
      // Each on its own: one that fails must not keep the game out of the others.
      attempt('arena result', () => arenas.gameFinished(room));
      attempt('swiss result', () => swiss.gameFinished(room));
      attempt('achievements', () => achievements.gameFinished(room));
      attempt('holidays', () => holidays.gameFinished(players));
      attempt('milestones', () => milestones.gameFinished(players));
      attempt('draft explorer', () => explorer.gameEnded(room.id));
      // The chat now says when it closes.
      publishChat(room);
    },
  });
  // Games restored on a restart had their turn told before it; only a move from now on tells it again.
  for (const room of games.ongoing()) {
    if (room.daysPerMove !== null) for (const color of room.waitingOn()) turnPushed.set(`${room.id}:${color}`, room.plies);
  }

  /** The session of a client where a player has an Arena, or their last Arena game, open; `null` when away. */
  const arenaPresence = (arenaId: string, userId: string, lastGame: string | null): string | null => {
    for (const client of hub.ofUser(userId)) {
      if (client.watching) continue;
      if (client.topics.has(`arena:${arenaId}`) || (lastGame !== null && client.topics.has(`game:${lastGame}`))) return client.player.sessionId;
    }
    return null;
  };
  const arenaTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const publishArena = (arenaId: string): void => {
    if (arenaTimers.has(arenaId)) return;
    const timer = setTimeout(() => {
      arenaTimers.delete(arenaId);
      attempt('arena publication', () => {
        const view = arenas.viewer(arenaId);
        hub.publish(`arena:${arenaId}`, (client) =>
          view ? { t: 'arena', arena: view(client.player.userId) } : { t: 'error', code: 'arenaNotFound', message: ERROR_MESSAGES.arenaNotFound },
        );
      });
    }, ARENA_PUBLISH_MS);
    timer.unref();
    arenaTimers.set(arenaId, timer);
  };
  const stopArenaPublishing = () => {
    for (const timer of arenaTimers.values()) clearTimeout(timer);
    arenaTimers.clear();
  };
  const arenas: Arenas = new Arenas(db, games, users, {
    now: config.now,
    random: Math.random,
    schedule: config.arenas,
    presence: arenaPresence,
    // An account that must confirm its email first is never paired: it could not play the game.
    busy: (userId) => !emails.canAct(userId) || games.live().some((room) => Object.values(room.seats).some((seat) => seat.userId === userId)),
    changed: publishArena,
    gameStarted: (room) => {
      lobby.playing(Object.values(room.seats));
      for (const seat of Object.values(room.seats)) hub.toSession(seat.sessionId, seat.userId, { t: 'redirect', path: `/${room.id}` });
    },
    notice: (userId, kind, details) => notice(userId, kind, details),
    push: (userId, payload, ttlSeconds) => {
      if (!connected(userId)) void push.send(userId, payload, { ttlSeconds, urgency: 'high', topic: `arena-${payload.path.split('/').pop()}` });
    },
    engineRestChanged: () => refreshEngineRest(),
    announce: (event) => {
      const origin = discord.siteOrigin ?? 'https://ligungi.org';
      void discord.postArena(arenaMessage(event, origin, discord.arenaRoleId, (userId) => discord.linkedDiscordId(userId)));
      if (event.kind === 'finished' || event.kind === 'season') achievements.trophiesGiven();
      if (event.kind === 'finished') holidays.arenaFinished();
      if (event.kind === 'finished' && event.champion) void discord.passArenaChampion(event.previousChampion, event.champion.id);
    },
  });

  const swissTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const publishSwiss = (swissId: string): void => {
    if (swissTimers.has(swissId)) return;
    const timer = setTimeout(() => {
      swissTimers.delete(swissId);
      attempt('swiss publication', () => {
        const view = swiss.viewer(swissId);
        hub.publish(`swiss:${swissId}`, (client) =>
          view ? { t: 'swiss', swiss: view(client.player.userId) } : { t: 'error', code: 'swissNotFound', message: ERROR_MESSAGES.swissNotFound },
        );
      });
    }, ARENA_PUBLISH_MS);
    timer.unref();
    swissTimers.set(swissId, timer);
  };
  const stopSwissPublishing = () => {
    for (const timer of swissTimers.values()) clearTimeout(timer);
    swissTimers.clear();
  };
  /** Whether a player's client has one of their own games under way open: a new Swiss game does not take them from it. */
  const inOwnGame = (client: { readonly topics: ReadonlySet<string> }, userId: string): boolean =>
    [...client.topics].some((topic) => {
      if (!topic.startsWith('game:')) return false;
      const room = games.get(topic.slice('game:'.length));
      return room !== undefined && room.status === 'started' && !room.swiss && room.colorOf('', userId) !== null;
    });
  const swiss: SwissTournaments = new SwissTournaments(db, games, users, {
    now: config.now,
    schedule: config.arenas,
    session: (userId) => hub.ofUser(userId).find((client) => !client.watching)?.player.sessionId ?? null,
    changed: publishSwiss,
    // Every player is paired, on the site or not: each page of theirs goes to the game, unless it shows another game of theirs.
    gameStarted: (room) => {
      lobby.playing(Object.values(room.seats));
      for (const seat of Object.values(room.seats)) {
        if (!seat.userId) continue;
        for (const client of hub.ofUser(seat.userId)) {
          if (!client.watching && !inOwnGame(client, seat.userId)) hub.send(client, { t: 'redirect', path: `/${room.id}` });
        }
      }
    },
    notice: (userId, kind, details) => notice(userId, kind, details),
    push: (userId, payload, ttlSeconds) => {
      if (!connected(userId)) void push.send(userId, payload, { ttlSeconds, urgency: 'high', topic: `swiss-${payload.path.split('/').pop()}` });
    },
    announce: (event) => {
      const origin = discord.siteOrigin ?? 'https://ligungi.org';
      void discord.postArena(swissMessage(event, origin, discord.arenaRoleId, (userId) => discord.linkedDiscordId(userId)));
    },
    engineRestChanged: () => refreshEngineRest(),
    sidelined: (userId) => !emails.canAct(userId) || moderation.suspension(userId) !== null,
  });

  /** The engines rest for whichever tournament asks it: one being played first, else the one starting first. */
  const engineRest = (): EngineRest | null => {
    const rests = [arenas.engineRest(), swiss.engineRest()].filter((rest): rest is EngineRest => rest !== null);
    return rests.find((rest) => rest.stage === 'on') ?? rests.sort((a, b) => a.startsAt - b.startsAt)[0] ?? null;
  };
  /** What every open page was last told about the engines' rest. */
  let toldRest = JSON.stringify(null);
  const refreshEngineRest = (): void => {
    const rest = engineRest();
    const text = JSON.stringify(rest);
    if (text === toldRest) return;
    toldRest = text;
    for (const client of hub.clients()) hub.send(client, { t: 'engineRest', rest });
  };

  const earned = (userId: string, id: AchievementId, game: string | null): void =>
    notice(userId, 'achievement', { subject: id, ...(game ? { ref: game } : {}) });
  const achievements: Achievements = new Achievements(db, games, users, { now: config.now, earned });
  achievements.catchUp();
  const puzzles = new PuzzleStore(db, config.now);
  // A level past the first says so, as `<achievement>/<level>`.
  const milestones: Milestones = new Milestones(db, users, puzzles, {
    now: config.now,
    earned: (userId, id, level) => notice(userId, 'achievement', { subject: level > 1 ? `${id}/${level}` : id }),
  });
  milestones.catchUp();

  const tv = new Tv(games, config.now);
  const holidays: Holidays = new Holidays(db, users, puzzles, { now: config.now, earned });
  const wrapped = new Wrapped(db, users, {
    now: config.now,
    ready: (userId) => notice(userId, 'wrapped', { subject: String(WRAPPED.year) }),
    dailyDays: (userId) => puzzles.dailySolvedDays(userId),
  });
  const racers: Racers = new Racers(db, {
    now: config.now,
    random: Math.random,
    sequence: () => puzzles.sequence('racer'),
    onChange: (raceId) => publishRace(raceId),
    // The player's own pages follow each move of theirs; the others see the scores a moment later, gathered.
    onMove: (raceId, player) => {
      const view = racers.viewer(raceId);
      if (view) for (const client of hub.subscribers(`race:${raceId}`)) if (samePlayer(client.player, player)) sendRace(client, view);
      if (raceTimers.has(raceId)) return;
      const timer = setTimeout(() => attempt('race publication', () => publishRace(raceId)), RACE_PUBLISH_MS);
      timer.unref();
      raceTimers.set(raceId, timer);
    },
  });
  const raceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const sendRace = (client: Client, view: ((viewer: Player) => RaceView) | null): void =>
    hub.send(client, view ? { t: 'race', race: view(client.player) } : { t: 'error', code: 'raceNotFound', message: ERROR_MESSAGES.raceNotFound });
  const publishRace = (raceId: string): void => {
    clearTimeout(raceTimers.get(raceId));
    raceTimers.delete(raceId);
    const view = racers.viewer(raceId);
    for (const client of hub.subscribers(`race:${raceId}`)) sendRace(client, view);
  };
  const stopRacePublishing = () => {
    for (const timer of raceTimers.values()) clearTimeout(timer);
    raceTimers.clear();
  };
  const explorer: DraftExplorer = new DraftExplorer(db, config.now);
  const studies = new Studies(db, config.now);
  /** A live game as the TV lists it: its summary, its spectators and its last moves. */
  const tvGame = (room: GameRoom): TvGame => {
    const { moves, positions } = room.game;
    const from = Math.max(0, moves.length - TV_RECENT_MOVES);
    return {
      ...room.summary(),
      spectators: spectatorCount(room),
      recent: { fen: toFen(positions[from]!), moves: moves.slice(from).map((move) => moveToString(move)) },
    };
  };
  const tvGames = (): TvGame[] => tv.live().slice(0, TV_GAMES).map(tvGame);
  const correspondenceGames = (): TvGame[] => tv.correspondence().slice(0, TV_GAMES).map(tvGame);
  // Every move of every live game changes the list, so changes are gathered and sent at most every TV_PUBLISH_MS.
  let tvTimer: ReturnType<typeof setTimeout> | null = null;
  const publishTv = () => {
    if (tvTimer || hub.subscribers('tv').length === 0) return;
    tvTimer = setTimeout(() => {
      tvTimer = null;
      attempt('tv publication', () => {
        const list = tvGames();
        hub.publish('tv', () => ({ t: 'tv', games: list }));
      });
    }, TV_PUBLISH_MS);
    tvTimer.unref();
  };

  /** The lobby for many viewers: what everyone sees the same is read once. */
  const lobbyViewer = (): ((player: Player) => LobbyView) => {
    const seeks = lobby.seekLister();
    const playing = games.live().length;
    return (player) => ({
      seeks: seeks(player).map((seek) => (seek.mine ? { ...seek, posted: posts.postedSeek(seek.id) } : seek)),
      playing,
      online: onlineCount(player.sessionId),
    });
  };
  const lobbyView = (player: Player): LobbyView => lobbyViewer()(player);
  /** The players online the lobby was last told. */
  let toldOnline = 0;
  let onlineTimer: ReturnType<typeof setTimeout> | null = null;
  const publishLobby = () => {
    toldOnline = hub.onlineCount();
    if (hub.subscribers('lobby').length === 0) return;
    const view = lobbyViewer();
    hub.publish('lobby', (client) => ({ t: 'lobby', lobby: view(client.player) }));
  };
  /** Someone connected or left: the lobby hears of it a moment later, once for all of them, if the count did change. */
  const publishOnline = () => {
    if (onlineTimer) return;
    onlineTimer = setTimeout(() => {
      onlineTimer = null;
      if (hub.onlineCount() !== toldOnline) attempt('online count publication', publishLobby);
    }, ONLINE_PUBLISH_MS);
    onlineTimer.unref();
  };
  const stopOnlinePublishing = () => {
    if (onlineTimer) clearTimeout(onlineTimer);
    onlineTimer = null;
  };

  // A game without a clock leaves the live list a while after its last move, with no event of its own: a timer sends the
  // TV list and the lobby's count of games being played again then, so pages left open drop it too.
  let expiryTimer: ReturnType<typeof setTimeout> | null = null;
  const watchLiveExpiry = () => {
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    const at = games.nextLiveExpiry();
    if (at === null) return;
    expiryTimer = setTimeout(
      () => {
        expiryTimer = null;
        attempt('live games publication', () => {
          publishTv();
          publishLobby();
        });
        watchLiveExpiry();
      },
      Math.max(0, at - config.now()) + 20,
    );
    expiryTimer.unref();
  };
  watchLiveExpiry();
  const stopLiveExpiry = () => {
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
  };

  const challengeStore = new ChallengeStore(db);
  const seekStore = new SeekStore(db);
  const lobby: Lobby = new Lobby(games, users, {
    now: config.now,
    // Called each time, not captured, so a test can fix the colors and the first player.
    random: () => Math.random(),
    challengeStore,
    seekStore,
    onSeeksChange: () => {
      publishLobby();
      posts.reconcileSeeks();
    },
    onSeekStarted: (seekId, gameId) => posts.seekStarted(seekId, gameId),
    onChallengeChange: (challenge) => {
      hub.publish(`challenge:${challenge.id}`, (client) => ({
        t: 'challenge',
        challenge: lobby.challengeView(challenge, client.player),
      }));
      if (challenge.status !== 'open') challengePushed.delete(challenge.id);
      if (challenge.destination) sendIncoming(challenge.destination.id);
    },
    onGameStart: (room) => {
      for (const seat of Object.values(room.seats)) {
        hub.toSession(seat.sessionId, seat.userId, { t: 'redirect', path: `/${room.id}` });
        if (room.daysPerMove !== null && seat.userId) sendTurns(seat.userId);
      }
      pushTurn(room);
      publishLobby();
    },
    ratedBlocked: (userId) => scheduled.ratedBlocked(userId),
    sidelined: (userId) => !emails.canAct(userId),
  });

  /** The games players chose to post in the Discord matchmaking channel. */
  const posts: MatchmakingPosts = new MatchmakingPosts(db, discord, {
    now: config.now,
    origin: () => discord.siteOrigin ?? 'https://ligungi.org',
    rating: (userId, mode) => {
      const stored = users.rating(userId, mode);
      return { rating: Math.round(stored.rating), provisional: stored.deviation > PROVISIONAL_DEVIATION };
    },
    seekOpen: (id) => lobby.seek(id) !== undefined,
    refused: () => publishLobby(),
  });

  const publishScheduledList = () => {
    if (hub.subscribers('scheduled').length === 0) return;
    const list = scheduled.lister();
    hub.publish('scheduled', (client) => ({ t: 'scheduled', list: list(client.player.userId) }));
  };
  const scheduled: ScheduledGames = new ScheduledGames(db, games, users, {
    now: config.now,
    // Called each time, not captured, so a test can fix the colors and the first player.
    random: () => Math.random(),
    notice: (userId, kind, details) => notice(userId, kind, details),
    // An open page shows the reminder in the bell; the devices are told only when no page of the site is open.
    push: (userId, payload, ttlSeconds) => {
      if (!connected(userId)) void push.send(userId, payload, { ttlSeconds, urgency: 'high', topic: payload.path.replaceAll('/', '-').slice(1) });
    },
    changed: (id) => {
      hub.publish(`scheduled:${id}`, (client) => {
        const game = scheduled.view(id, client.player.userId);
        return game ? { t: 'scheduledGame', game } : { t: 'error', code: 'scheduledNotFound', message: ERROR_MESSAGES.scheduledNotFound };
      });
      posts.scheduledChanged(scheduled.view(id, null), id);
    },
    listChanged: publishScheduledList,
    gameStarted: (room) => {
      lobby.playing(Object.values(room.seats));
      for (const seat of Object.values(room.seats)) hub.toSession(seat.sessionId, seat.userId, { t: 'redirect', path: `/${room.id}` });
    },
  });

  /** A new challenge sent from a profile reaches its player's devices when they have no page of the site open. */
  const pushChallenge = (challenge: Challenge, userId: string, online: boolean): void => {
    if (challengePushed.has(challenge.id)) return;
    challengePushed.add(challenge.id);
    if (online) return;
    const { owner, settings } = challenge;
    // The bell shows every challenge; the devices ring once in a while for the same sender.
    if (!challengePushLimiter.allow(`${owner.userId ?? owner.sessionId} ${userId}`)) return;
    void push.send(
      userId,
      { kind: 'challenge', path: `/challenge/${challenge.id}`, name: owner.userId ? owner.name : null, mode: settings.mode },
      // A live challenge is worth little once its sender has moved on; a correspondence one waits for days.
      { ttlSeconds: settings.daysPerMove ? CORRESPONDENCE_WAIT_DAYS * 86_400 : 600, urgency: 'high', topic: `challenge-${challenge.id}` },
    );
  };

  const isSeat = (room: GameRoom, color: Color, player: Player): boolean => {
    const seat = room.seats[color];
    return player.sessionId === seat.sessionId || (seat.userId !== null && player.userId === seat.userId);
  };

  /** Who watches the game besides its players: each account once, and each signed-out browser once. */
  const spectatorCount = (room: GameRoom): number => {
    const watchers = hub.subscribers(`game:${room.id}`).filter((client) => !isSeat(room, 'white', client.player) && !isSeat(room, 'black', client.player));
    return new Set(watchers.map(({ player }) => (player.userId ? `u:${player.userId}` : `s:${player.sessionId}`))).size;
  };
  /** The count each game's watchers were last told, and the games waiting to tell a new one. */
  const spectatorsTold = new Map<string, number>();
  const spectatorTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const publishSpectators = (room: GameRoom): void => {
    if (spectatorTimers.has(room.id)) return;
    const timer = setTimeout(() => {
      spectatorTimers.delete(room.id);
      attempt('spectators publication', () => {
        const topic = `game:${room.id}` as const;
        // Nobody left to tell: forget the game, so a later visitor starts from scratch.
        if (hub.subscribers(topic).length === 0) {
          const told = spectatorsTold.get(room.id) ?? 0;
          spectatorsTold.delete(room.id);
          if (told > 0 && room.status === 'started') publishTv();
          return;
        }
        const count = spectatorCount(room);
        if (spectatorsTold.get(room.id) === count) return;
        spectatorsTold.set(room.id, count);
        hub.publish(topic, () => ({ t: 'spectators', game: room.id, count }));
        // The TV shows each game's spectators too.
        if (room.status === 'started') publishTv();
      });
    }, SPECTATORS_PUBLISH_MS);
    timer.unref();
    spectatorTimers.set(room.id, timer);
  };
  const stopSpectatorPublishing = () => {
    for (const timer of spectatorTimers.values()) clearTimeout(timer);
    spectatorTimers.clear();
  };

  /**
   * A rematch of `previous` started: it opens on the pages of its players still on that game, never on one of theirs
   * showing something else. A correspondence rematch may find a player away, so it is told as any other turn.
   */
  const rematchStarted = (previous: GameRoom, room: GameRoom): void => {
    for (const client of hub.subscribers(`game:${previous.id}`)) {
      if (room.colorOf(client.player.sessionId, client.player.userId)) hub.send(client, { t: 'redirect', path: `/${room.id}` });
    }
    if (room.daysPerMove === null) lobby.playing(Object.values(room.seats));
    else {
      for (const seat of Object.values(room.seats)) if (seat.userId) sendTurns(seat.userId);
      pushTurn(room);
    }
  };

  /** Called whenever a socket subscribes to a game or leaves it: the players' presence, then the spectator count. */
  const updatePresence = (room: GameRoom) => {
    const watchers = hub.subscribers(`game:${room.id}`);
    for (const color of ['white', 'black'] as Color[]) {
      const online = watchers.some((client) => !client.watching && isSeat(room, color, client.player));
      room.setPresence(color, online);
    }
    publishSpectators(room);
  };

  /**
   * Signed-in players with a socket open. Whoever is asking counts too: a page loaded with F5 asks before its socket
   * connects, and would otherwise show its own player offline.
   */
  const onlineUsers = (viewerId: string | null) => {
    const online = new Set(hub.clients().flatMap((client) => (client.player.userId ? [client.player.userId] : [])));
    if (viewerId) online.add(viewerId);
    return online;
  };
  /** Connected browsers, counting the one asking even before its socket opens. */
  const onlineCount = (sessionId: string) => hub.onlineCount() + (hub.hasSession(sessionId) ? 0 : 1);

  /** A finished game between two players where one blocked the other: no rematch between them. */
  const seatsBlocked = (room: { readonly seats: Readonly<Record<'white' | 'black', { readonly userId: string | null }>> }): boolean => {
    const { white, black } = room.seats;
    return white.userId !== null && black.userId !== null && users.social.isBlocked(white.userId, black.userId);
  };

  const findUser = (name: string) => {
    const user = users.findByName(name);
    if (!user) throw new HttpError('userNotFound');
    return user;
  };

  const { rankingView, playersView, leaders } = createPlayerLists({ config, users, games, onlineUsers, onlineCount });

  /**
   * Login, signup and logout replace the session id (against session fixation). Anonymous seats, seeks and
   * challenges follow the browser to the new id, and sockets still holding the old identity are closed so they
   * reconnect with the new cookie.
   */
  const rotateSession = (ctx: Context, userId: string | null, signup = false): Session => {
    const previous = ctx.session.id;
    const next = sessions.rotate(previous, userId, ctx.req.headers['user-agent']);
    games.rebindSession(previous, next.id);
    if (signup && userId) {
      const user = users.findById(userId);
      if (user) games.claimSeats(next.id, { id: user.id, name: user.name });
    }
    lobby.rebindSession(previous, next.id);
    const inCall = activityPlayers.get(previous);
    activityPlayers.delete(previous);
    if (inCall) activityPlayers.set(next.id, inCall);
    ctx.setSession(next);
    for (const client of hub.clients()) {
      if (client.player.sessionId === previous) client.socket.close(4001, 'session changed');
    }
    return next;
  };

  /**
   * The Discord Activity: the site inside Discord, at `<application id>.discordsays.com`, reached through Discord's
   * proxy. Its requests come from that origin, and the page marks its own with `x-ligungi-activity`.
   */
  const activityOrigin = discord.clientId ? `https://${discord.clientId}.discordsays.com` : null;
  const fromActivity = (req: IncomingMessage): boolean =>
    activityOrigin !== null && (req.headers.origin === activityOrigin || req.headers['x-ligungi-activity'] === '1');
  const activities = new ActivityHalls(lobby, games, config.now);
  /** Who each Activity session is on Discord, to check they are in the call they play from; forgotten after a day unused. */
  const activityPlayers = new Map<string, { discordId: string; at: number }>();
  const rememberActivityPlayer = (sessionId: string, discordId: string) => {
    const limit = config.now() - 24 * 60 * 60 * 1000;
    for (const [id, entry] of activityPlayers) if (entry.at < limit) activityPlayers.delete(id);
    activityPlayers.set(sessionId, { discordId, at: config.now() });
  };
  /**
   * Counts an email asked by the request in `limiter`. Everyone inside Discord comes from the address of its proxy, so
   * there each Discord account counts too, as an address does.
   */
  const countMail = (limiter: LayeredLimiter, ctx: Context): void => {
    if (ctx.ipKey === DISCORD_PROXY) limiter.require(`discord ${activityPlayers.get(ctx.session.id)?.discordId ?? ''}`);
    limiter.require(ctx.ipKey);
  };
  const allowMailFrom = (ctx: Context): void => countMail(mailIpLimiter, ctx);
  const allowForgotFrom = (ctx: Context): void => countMail(forgotLimiter, ctx);
  const ACTIVITY_INSTANCE = /^[\w-]{1,100}$/;
  /** Checks that the caller signed in through the Activity and is in the call they act on; returns that call. */
  const activityCaller = async (ctx: Context, instanceId: unknown, limiter = activityLimiter): Promise<string> => {
    if (!activityOrigin) throw new HttpError('activityDisabled');
    const discordId = activityPlayers.get(ctx.session.id)?.discordId;
    if (!discordId) throw new HttpError('activitySignInRequired');
    rememberActivityPlayer(ctx.session.id, discordId);
    if (!limiter.allow(ctx.session.id)) throw new HttpError('tooManyAttempts');
    if (typeof instanceId !== 'string' || !ACTIVITY_INSTANCE.test(instanceId)) throw new HttpError('notInActivity');
    const presence = await discord.inInstance(instanceId, discordId);
    if (presence !== 'in') throw new HttpError(presence === 'out' ? 'notInActivity' : 'discordUnavailable');
    return instanceId;
  };

  /** Sends a user, on every device, the open challenges they received. */
  const sendIncoming = (userId: string): void => {
    for (const client of hub.ofUser(userId)) {
      const challenges = lobby.incomingFor(userId).map((challenge) => lobby.challengeView(challenge, client.player));
      hub.send(client, { t: 'incoming', challenges });
    }
    const online = connected(userId);
    for (const challenge of lobby.incomingFor(userId)) pushChallenge(challenge, userId, online);
  };

  const closeSessionSockets = (ids: readonly string[]): void => {
    const revoked = new Set(ids);
    for (const client of hub.clients()) {
      if (revoked.has(client.player.sessionId)) client.socket.close(4001, 'session changed');
    }
  };

  const closeUserSockets = (userId: string): void => {
    for (const client of hub.ofUser(userId)) client.socket.close(4001, 'session changed');
  };

  /** Deletes an account and every trace of it, except its finished games, which stay under an anonymous name. */
  const deleteAccount = (userId: string): void => {
    lobby.removeUser(userId);
    scheduled.removeUser(userId);
    games.anonymizeUser(userId, DELETED_NAME);
    // What Discord has to take down is written with the deletion, so it is not lost if the server stops.
    transaction(db, () => {
      posts.forgetUser(userId);
      discord.forget(userId);
      users.delete(userId);
    });
    puzzles.rankingChanged();
    closeUserSockets(userId);
  };

  return {
    config,
    db,
    sessions,
    deleteAccount,
    twoFactor,
    moderation,
    networks,
    komugiTries,
    users,
    emails,
    mailDomains,
    notices,
    chats,
    achievements,
    holidays,
    milestones,
    wrapped,
    queueLimiter,
    chatLimiter,
    sendChat,
    publishChatLine,
    refreshChats,
    hub,
    lag,
    authLimiter,
    loginGuard,
    sessionLimiter,
    writeIpLimiter,
    exportLimiter,
    reportLimiter,
    mailAccountLimiter,
    allowMailFrom,
    mailTargetLimiter,
    resendCooldown,
    allowForgotFrom,
    resetAccountLimiter,
    resetSenderLimiter,
    discordNoticeLimiter,
    tokenFailures,
    csp,
    activityCsp,
    engineCsp,
    toPlayer,
    sendTurns,
    sendNotices,
    notice,
    publishGame,
    discord,
    discordLimiter,
    games,
    tv,
    puzzles,
    racers,
    explorer,
    studies,
    studyLimiter,
    searchLimiter,
    searchIpLimiter,
    gameIpLimiter,
    statsIpLimiter,
    guestChallengeLimiter,
    lobbyLimiter,
    socialLimiter,
    push,
    pushLimiter,
    tvGames,
    correspondenceGames,
    lobbyView,
    publishLobby,
    publishOnline,
    stopOnlinePublishing,
    stopRacePublishing,
    challengeStore,
    seekStore,
    lobby,
    updatePresence,
    rematchStarted,
    spectatorCount,
    onlineUsers,
    seatsBlocked,
    findUser,
    rankingView,
    playersView,
    leaders,
    rotateSession,
    activityOrigin,
    fromActivity,
    activities,
    activityPlayers,
    rememberActivityPlayer,
    activityLimiter,
    puzzleLimiter,
    trainingLimiter,
    raceIpLimiter,
    raceLimiter,
    activityRoomsLimiter,
    activitySignInIpLimiter,
    activitySignInLimiter,
    arenas,
    arenaLimiter,
    publishArena,
    swiss,
    swissLimiter,
    publishSwiss,
    stopSwissPublishing,
    engineRest,
    scheduled,
    publishScheduledList,
    posts,
    stopArenaPublishing,
    stopSpectatorPublishing,
    stopLiveExpiry,
    activityCaller,
    sendIncoming,
    closeSessionSockets,
    closeUserSockets,
  };
};

export type AppDeps = ReturnType<typeof createDeps>;

export const createApp = (config: ServerConfig): App => {
  const deps = createDeps(config);
  // Live seeks do not survive a restart: their Discord posts are closed.
  deps.posts.reconcileSeeks();
  const {
    activityCsp,
    activityOrigin,
    csp,
    db,
    engineCsp,
    discord,
    fromActivity,
    games,
    hub,
    lag,
    lobby,
    networks,
    sessionLimiter,
    writeIpLimiter,
    sessions,
    toPlayer,
    twoFactor,
  } = deps;
  let closing = false;
  const router = new Router();
  registerAuthRoutes(router, deps);
  registerAccountRoutes(router, deps);
  registerEmailRoutes(router, deps);
  registerArenaRoutes(router, deps);
  registerSwissRoutes(router, deps);
  registerChatRoutes(router, deps);
  registerScheduledRoutes(router, deps);
  registerDiscordActivityRoutes(router, deps);
  registerDiscordRoutes(router, deps);
  registerModerationRoutes(router, deps);
  registerStudiesRoutes(router, deps);
  registerCommunityRoutes(router, deps);
  registerPlayRoutes(router, deps);
  registerTrainingRoutes(router, deps);
  registerPushRoutes(router, deps);

  const sameOrigin = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (activityOrigin !== null && origin === activityOrigin) return true;
    try {
      const host = new URL(origin).host;
      const forwarded = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
      return host === req.headers.host || host === forwarded;
    } catch {
      return false;
    }
  };

  /**
   * Sessions are only stored when they matter: writes and `/api/me`, which the site calls on load before opening
   * the WebSocket. Other reads get a throwaway session, so crawlers and scripts do not fill the database.
   */
  const resolveSession = (req: IncomingMessage, res: ServerResponse, url: URL, ipKey: string): Session => {
    const cookies = parseCookies(req.headers.cookie);
    const existing = sessions.get(sessionIdOf(cookies));
    if (existing) {
      const migrated = migratedSessionCookies(cookies, config.secureCookies, fromActivity(req));
      if (migrated.length) res.setHeader('set-cookie', migrated);
      return existing;
    }
    if (req.method === 'GET' && url.pathname !== '/api/me') return { id: `${EPHEMERAL_SESSION}${randomId(24)}`, userId: null };
    if (!sessionLimiter.allow(ipKey)) throw new HttpError('tooManyAttempts');
    const created = sessions.create();
    res.setHeader('set-cookie', sessionCookie(created.token, config.secureCookies, fromActivity(req)));
    return created;
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
    const url = requestUrl(req.url ?? '/');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    res.setHeader('permissions-policy', PERMISSIONS_POLICY);
    // SECURE_COOKIES means the site is served over HTTPS; HSTS keeps browsers from ever trying plain HTTP again.
    if (config.secureCookies) res.setHeader('strict-transport-security', 'max-age=63072000; includeSubDomains');
    if (!url) return sendText(res, 400, 'Bad request');
    if (!url.pathname.startsWith('/api/')) {
      const shortLink = Object.hasOwn(SHORT_LINKS, url.pathname) ? SHORT_LINKS[url.pathname] : undefined;
      if (shortLink && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(302, { location: shortLink, 'cache-control': 'no-store' });
        res.end();
        return;
      }
      // The Activity's page may only be framed by Discord: on its first load (Discord adds `frame_id`) and on a reload
      // inside its iframe. Everywhere else the site still refuses to be framed.
      const embedded = activityOrigin !== null && (url.searchParams.has('frame_id') || req.headers['sec-fetch-dest'] === 'iframe');
      res.setHeader('content-security-policy', ENGINE_WORKER_PATH.test(url.pathname) ? engineCsp : embedded ? activityCsp : csp);
      // For browsers too old for frame-ancestors; the Activity's page is the one that Discord frames.
      if (!embedded) res.setHeader('x-frame-options', 'DENY');
      // Best effort: the engine runs in the browser, which may already have its files. The site does not ask for them
      // during the rest, so a try is kept for the moderators.
      const rest = isEngineFile(url.pathname) ? deps.engineRest() : null;
      if (rest?.stage === 'on') {
        // Only what a page of the site or a tool asks for: a link followed, or a file another site points at, says nothing
        // about who opened it.
        const { 'sec-fetch-site': from, 'sec-fetch-mode': mode } = req.headers;
        if ((from === undefined || from === 'same-origin') && mode !== 'navigate') {
          const userId = sessions.get(sessionIdOf(parseCookies(req.headers.cookie)))?.userId ?? null;
          deps.komugiTries.record(rest, clientIp(req, config.trustProxy), req.headers['user-agent'], userId);
        }
        res.writeHead(503, { 'cache-control': 'no-store', 'retry-after': '600' }).end();
        return;
      }
      const signedIn = () => Boolean(sessions.get(sessionIdOf(parseCookies(req.headers.cookie)))?.userId);
      const festive = () => deps.holidays.on && holidaysOpen(config.now());
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        config.staticDir &&
        serveStatic(config.staticDir, url, req.headers['accept-language'], res, req.method === 'HEAD', signedIn, req.headers['if-none-match'], festive)
      )
        return;
      sendText(res, 404, 'Not found');
      return;
    }
    const matched = router.match(req.method ?? 'GET', url.pathname);
    if (!matched) return sendError(res, 'routeNotFound');
    if (req.method !== 'GET') {
      const json = req.headers['content-type']?.startsWith('application/json');
      if (!sameOrigin(req) || (!json && req.method !== 'DELETE')) {
        return sendError(res, 'forbidden');
      }
    }
    const ip = clientIp(req, config.trustProxy);
    const ipKey = limitKeyOf(ip);
    if (req.method !== 'GET' && !writeIpLimiter.allow(ipKey)) throw new HttpError('tooManyAttempts');
    const session = resolveSession(req, res, url, ipKey);
    if (session.userId) networks.sessionUsed(session.id, session.userId, ip);
    const ctx: Context = {
      req,
      res,
      url,
      params: matched.params,
      session,
      player: toPlayer(session),
      ip,
      ipKey,
      body: () => readJson(req),
      setSession: (next) => res.setHeader('set-cookie', sessionCookie(next.token, config.secureCookies, fromActivity(req))),
    };
    // One check for every route: an account that must confirm its email first may only do what `emailGuarded` leaves
    // out. A page visit (linking Discord) goes back to the site, which shows why.
    if (session.userId && emailGuarded(req.method ?? 'GET', url.pathname) && !deps.emails.canAct(session.userId)) {
      if (req.method === 'GET' && url.pathname.startsWith('/api/discord/')) return redirect(res, '/');
      throw new HttpError('emailUnverified');
    }
    await matched.handler(ctx);
  };

  /** Every failure ends in a response: one bad request must never take the process down. */
  const server = createServer((req, res) => {
    handleRequest(req, res).catch((error: unknown) => {
      if (error instanceof HttpError) {
        // Whoever is still sending far more than any route takes is not read to the end.
        if (error.code === 'requestTooLarge' && !req.complete && !res.headersSent) res.setHeader('connection', 'close');
        if (!res.headersSent) sendError(res, error.code, error.details);
        return;
      }
      console.error(error);
      if (!res.headersSent) sendError(res, 'internal');
      else res.destroy();
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    // The socket comes with no error listener, and an error nobody listens to ends the process; ws adds its own once
    // it takes the socket over.
    const onSocketError = () => socket.destroy();
    socket.on('error', onSocketError);
    try {
      const url = requestUrl(req.url ?? '/');
      const session = sessions.get(sessionIdOf(parseCookies(req.headers.cookie)));
      if (url?.pathname !== '/ws' || !session || !sameOrigin(req)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      // One connection per tab: a session holding many more is a script, not a player.
      const network = limitKeyOf(clientIp(req, config.trustProxy));
      const open = hub.clients();
      if (
        open.filter((client) => client.player.sessionId === session.id).length >= SOCKETS_PER_SESSION ||
        open.filter((client) => client.network === network).length >= socketsPerNetwork(network)
      ) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }
      if (session.userId) networks.sessionUsed(session.id, session.userId, clientIp(req, config.trustProxy));
      const watching = url.searchParams.get('watch') === '1';
      socket.removeListener('error', onSocketError);
      wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, toPlayer(session), network, watching));
    } catch (error) {
      console.error(error);
      socket.destroy();
    }
  });

  const onConnection = createSocketHandler(deps, () => closing);

  const heartbeat = setInterval(() => {
    for (const client of hub.clients()) {
      if (!client.alive) {
        client.socket.terminate();
        continue;
      }
      client.alive = false;
      attempt('websocket ping', () => client.socket.ping());
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();
  lag.start();

  const sweepAccounts = () => {
    attempt('session sweep', () => sessions.sweep());
    attempt('email link sweep', () => deps.emails.sweep());
    attempt('chat sweep', () => deps.chats.sweep());
    attempt('network sweep', () => networks.sweep());
    attempt('komugi try sweep', () => deps.komugiTries.sweep());
    attempt('game signal sweep', () => games.signals.sweep());
    attempt('unconfirmed account sweep', () => {
      const now = config.now();
      for (const userId of deps.users.unconfirmed(now - UNCONFIRMED_KEPT_DAYS * DAY_MS, now)) deps.deleteAccount(userId);
    });
    sweepLeftovers(db, config.now());
  };
  sweepAccounts();
  deps.wrapped.prepare();
  void deps.explorer.prepare().catch((error: unknown) => console.error('reading the games for the draft explorer failed', error));
  const sessionSweep = setInterval(sweepAccounts, SESSION_SWEEP_MS);
  sessionSweep.unref();

  const challengeSweep = setInterval(() => attempt('challenge sweep', () => lobby.sweep()), CHALLENGE_SWEEP_MS);
  challengeSweep.unref();
  const postSweep = setInterval(() => {
    attempt('matchmaking post sweep', () => deps.posts.sweep());
    attempt('Discord clean-up sweep', () => discord.sweep());
    // A setup left halfway ends with its half hour.
    attempt('two-step verification sweep', () => twoFactor.sweep());
  }, POST_SWEEP_MS);
  postSweep.unref();

  const runArenas = () => {
    attempt('arena tick', () => deps.arenas.tick());
    attempt('swiss tick', () => deps.swiss.tick());
  };
  runArenas();
  const arenaTick = setInterval(runArenas, ARENA_TICK_MS);
  arenaTick.unref();

  const runScheduled = () => {
    attempt('scheduled games tick', () => deps.scheduled.tick());
  };
  runScheduled();
  const scheduledTick = setInterval(runScheduled, SCHEDULED_TICK_MS);
  scheduledTick.unref();

  return {
    server,
    db,
    games,
    discord,
    arenas: deps.arenas,
    swiss: deps.swiss,
    scheduled: deps.scheduled,
    posts: deps.posts,
    lobby,
    close: () =>
      new Promise<void>((resolve) => {
        closing = true;
        clearInterval(heartbeat);
        lag.stop();
        clearInterval(sessionSweep);
        clearInterval(challengeSweep);
        clearInterval(postSweep);
        clearInterval(arenaTick);
        clearInterval(scheduledTick);
        deps.stopArenaPublishing();
        deps.stopSwissPublishing();
        deps.stopSpectatorPublishing();
        deps.stopLiveExpiry();
        deps.stopOnlinePublishing();
        deps.stopRacePublishing();
        deps.wrapped.close();
        deps.explorer.close();
        for (const client of hub.clients()) client.socket.terminate();
        wss.close();
        server.close(() => {
          games.close();
          // A sync still talking to Discord, and an email on its way, write how they ended before the database closes.
          void Promise.all([discord.idle(), deps.emails.close()]).then(() => {
            db.close();
            resolve();
          });
        });
        server.closeAllConnections();
      }),
  };
};
