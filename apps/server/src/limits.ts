// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DISCORD_PROXY, LayeredLimiter, RateLimiter } from './http.ts';
import { LoginGuard } from './login-guard.ts';

/**
 * Messages one WebSocket connection may send per window. A player sends a ping every 25 seconds, a move or two a
 * second at most and a few subscriptions per page, so this leaves plenty of room; past it the messages are dropped,
 * and past twice it the connection is closed, as no page sends that much.
 */
export const SOCKET_MESSAGES = { limit: 100, windowMs: 10_000 } as const;

/** Open WebSocket connections per session: one per tab, enough for a player with many tabs open. */
export const SOCKETS_PER_SESSION = 10;

/** Open WebSocket connections per network, whatever their sessions: room for a school or an event behind one address. */
export const socketsPerNetwork = (network: string): number => (network === DISCORD_PROXY ? 500 : 100);

/** Bytes that may wait to be sent on a connection, many times the largest message. */
export const SOCKET_BUFFER_MAX = 1024 * 1024;

/**
 * Every rate limit of the server, in one place. Each counts requests per key (an IP, a session, a user or a username)
 * over a window; the Discord proxy key gets more, since everyone playing inside Discord shares it.
 */
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** Emails asked from one IP per hour and per day, signups included (`createLimits`). */
export const MAIL_IP_LIMITS: readonly [perHour: number, perDay: number] = [5, 20];

/**
 * Emails asked through Discord's proxy, whose one address everyone playing inside Discord shares: a third of a mailbox's
 * daily cap, half of it in an hour, so the Activity never uses up what the site needs to sign people up. Each Discord
 * account also has the limits of an address (`allowMailFrom` in `app.ts`).
 */
export const discordMailLimits = (dailyCap: number): readonly [perHour: number, perDay: number] => {
  const perDay = Math.max(1, Math.floor(dailyCap / 3));
  return [Math.max(1, Math.floor(perDay / 2)), perDay];
};

export interface LimitOptions {
  readonly mailIpLimits?: readonly [perHour: number, perDay: number] | undefined;
  /** What each mailbox may send in 24 hours. */
  readonly mailDailyCap: number;
}

export const createLimits = (now: () => number, { mailIpLimits = MAIL_IP_LIMITS, mailDailyCap }: LimitOptions) => ({
  /** Password checks per IP: signing up and in, and the account changes that ask for the password. */
  authLimiter: new RateLimiter(10, 60_000, now, { [DISCORD_PROXY]: 120 }),
  /** Wrong passwords and two-step codes per account. */
  loginGuard: new LoginGuard(now),
  /** New sessions per IP: each one is a database row. */
  sessionLimiter: new RateLimiter(30, 60_000, now, { [DISCORD_PROXY]: 600 }),
  /** The export reads every game of the account: a few per minute is plenty. */
  exportLimiter: new RateLimiter(5, 60_000, now),
  /** Reports a player can file per hour: enough for real cases, too few to flood the queue. */
  reportLimiter: new RateLimiter(10, 60 * 60_000, now),
  /** Discord sign-ins and checks per player and minute: each one calls Discord. */
  discordLimiter: new RateLimiter(10, 60_000, now),
  /** Study writes and likes per player and minute: the editor saves on its own after each change, so this is generous. */
  studyLimiter: new RateLimiter(120, 60_000, now),
  /**
   * Game searches, insights and years in review per session and minute: each one may read a large part of the games
   * table. A request without a session counts by its address (`requireSearch`).
   */
  searchLimiter: new RateLimiter(30, 60_000, now, { [DISCORD_PROXY]: 600 }),
  /** The same by address, whatever the session, so opening sessions does not multiply them. */
  searchIpLimiter: new RateLimiter(120, 60_000, now, { [DISCORD_PROXY]: 1200 }),
  /**
   * The draft explorer, the puzzle ranking, the list of studies and new puzzle runs, by address: open to anyone, and
   * each adds up many rows.
   * A player stepping through a draft asks for a position every second or two.
   */
  statsIpLimiter: new RateLimiter(300, 60_000, now, { [DISCORD_PROXY]: 3000 }),
  /** Games opened by address: one that is not in memory is read from the database and replayed. */
  gameIpLimiter: new RateLimiter(300, 60_000, now, { [DISCORD_PROXY]: 3000 }),
  /**
   * Challenge links made without an account, by address: each stays in memory for hours, and the limit per player
   * (`Lobby`) starts again with every new session.
   */
  guestChallengeLimiter: new RateLimiter(60, HOUR, now, { [DISCORD_PROXY]: 600 }),
  /**
   * Every write by address, over the limits of each route: those per session are multiplied by opening more sessions.
   * Moves go through the WebSocket, so a whole school behind one address stays far from it.
   */
  writeIpLimiter: new RateLimiter(600, 60_000, now, { [DISCORD_PROXY]: 6000 }),
  /** Discord Activity sign-ins and actions per session. */
  activityLimiter: new RateLimiter(30, 60_000, now),
  /** Activity sign-ins by address, before Discord is asked, and by Discord account, after it answered. */
  activitySignInIpLimiter: new RateLimiter(20, 60_000, now, { [DISCORD_PROXY]: 300 }),
  activitySignInLimiter: new RateLimiter(10, 60_000, now),
  /** Races created or joined per session: enough to play race after race, too few to fill the server with them. */
  raceLimiter: new RateLimiter(30, 60_000, now),
  /** Private races opened by address, over the limit per session: each stays in memory for minutes. */
  raceIpLimiter: new RateLimiter(120, 10 * 60_000, now, { [DISCORD_PROXY]: 1200 }),
  /** Puzzle tries per player and minute: checking a mate off the stored line searches for it. */
  puzzleLimiter: new RateLimiter(40, 60_000, now),
  /** Lesson and practice results saved per player and minute: one request per exercise finished. */
  trainingLimiter: new RateLimiter(60, 60_000, now),
  /** Views of a call's rooms per session: the page asks every few seconds what the call has going on, so this allows more. */
  activityRoomsLimiter: new RateLimiter(120, 60_000, now),
  /** Joining and pausing an Arena per session: a player toggles it a few times at most. */
  arenaLimiter: new RateLimiter(30, 60_000, now),
  /** Joining, leaving and withdrawing from a Swiss per session, as for the Arena. */
  swissLimiter: new RateLimiter(30, 60_000, now),
  /**
   * Seeks, challenges and scheduled games made, accepted, declined or withdrawn per player and minute. Each one reaches
   * everyone in the lobby, so a script making and withdrawing seeks in a loop would flood them; a player tries a few
   * pools at most.
   */
  lobbyLimiter: new RateLimiter(60, 60_000, now),
  /** Challenges told to a player's devices with the site closed, per sender: withdrawing one and sending it again rings no more. */
  challengePushLimiter: new RateLimiter(1, 5 * 60_000, now),
  /**
   * Follows, blocks and game bookmarks per player and minute, either way. A follow puts a notice in the other player's
   * bell, so following and unfollowing in a loop would flood it.
   */
  socialLimiter: new RateLimiter(30, 60_000, now),
  /**
   * Changes to a queue of moves per player, over 20 seconds: each one is a database write. A player lining up their whole
   * army sends one per piece, so this leaves room to undo and start again.
   */
  queueLimiter: new RateLimiter(60, 20_000, now),
  /** Chat messages per player, and changes to the chat of a game: 15 a minute and 1000 a day, each one kept for weeks. */
  chatLimiter: new LayeredLimiter(new RateLimiter(15, 60_000, now), new RateLimiter(1000, DAY, now)),
  /** Turning notifications with the site closed on or off per session: each page load of a device with them on checks in once. */
  pushLimiter: new RateLimiter(30, 60_000, now),
  /**
   * Emails with a link an account may ask for (confirmations and changes): 3 an hour and 10 a day.
   * Nobody needs more than a couple of links to confirm an address.
   */
  mailAccountLimiter: new LayeredLimiter(new RateLimiter(3, HOUR, now), new RateLimiter(10, DAY, now)),
  /**
   * Emails asked from one IP, signups included: 5 an hour and 20 a day, so a script cannot mail strangers through new
   * accounts. A school or a family behind one address still has room.
   */
  mailIpLimiter: new LayeredLimiter(
    new RateLimiter(mailIpLimits[0], HOUR, now, { [DISCORD_PROXY]: discordMailLimits(mailDailyCap)[0] }),
    new RateLimiter(mailIpLimits[1], DAY, now, { [DISCORD_PROXY]: discordMailLimits(mailDailyCap)[1] }),
  ),
  /** Confirmations one mailbox may receive (`mailboxKey`), whoever asks: 3 an hour and 6 a day, the inbox's own protection. */
  mailTargetLimiter: new LayeredLimiter(new RateLimiter(3, HOUR, now), new RateLimiter(6, DAY, now)),
  /** Asking for the confirmation email again: once every 2 minutes per account. */
  resendCooldown: new RateLimiter(1, 2 * 60_000, now),
  /**
   * "Forgot password" requests per IP, 5 an hour and 10 a day; the answer is the same whether the account exists or not.
   * The daily limit is far under the cap of the mailbox, which everyone shares.
   */
  forgotLimiter: new LayeredLimiter(
    new RateLimiter(5, HOUR, now, { [DISCORD_PROXY]: discordMailLimits(mailDailyCap)[0] }),
    new RateLimiter(10, DAY, now, { [DISCORD_PROXY]: discordMailLimits(mailDailyCap)[1] }),
  ),
  /** Password reset emails of an account, whoever asks: 5 an hour and 12 a day. */
  resetAccountLimiter: new LayeredLimiter(new RateLimiter(5, HOUR, now), new RateLimiter(12, DAY, now)),
  /** The same asked from one IP: 3 an hour and 5 a day, so no one uses up what the account has. */
  resetSenderLimiter: new LayeredLimiter(new RateLimiter(3, HOUR, now), new RateLimiter(5, DAY, now)),
  /** Emails telling an account that a Discord account was linked to it: 3 a day. */
  discordNoticeLimiter: new RateLimiter(3, DAY, now),
  /** Links from emails tried per IP that turned out wrong, expired or used, against guessing (on top of their 256 bits). */
  tokenFailures: new RateLimiter(10, 15 * 60_000, now, { [DISCORD_PROXY]: 100 }),
});
