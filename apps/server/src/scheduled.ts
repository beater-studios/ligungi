// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DAY_MS,
  SCHEDULE,
  scheduleBlockMs,
  type Attendance,
  type ErrorCode,
  type GameSettings,
  type NoticeKind,
  type PushPayload,
  type ScheduledGameView,
  type ScheduledList,
  type ScheduledPlayer,
  type ScheduleStanding,
} from '@ligungi/protocol';
import { attempt, attempted } from './attempt.ts';
import { pickColor } from './colors.ts';
import { transaction, type Db } from './db.ts';
import type { Games, Player } from './games.ts';
import { PROVISIONAL_DEVIATION } from './glicko.ts';
import { randomId } from './ids.ts';
import type { NoticeDetails } from './notices.ts';
import type { GameRoom } from './room.ts';
import type { Users } from './users.ts';

export interface ScheduledOptions {
  readonly now: () => number;
  readonly random: () => number;
  readonly notice: (userId: string, kind: NoticeKind, details: NoticeDetails) => void;
  /** Tells a player's devices, when they have no page of the site open. */
  readonly push: (userId: string, payload: PushPayload, ttlSeconds: number) => void;
  /** One scheduled game changed. */
  readonly changed: (id: string) => void;
  /** The list of open scheduled games changed. */
  readonly listChanged: () => void;
  /** Sends both players to the new game. */
  readonly gameStarted: (room: GameRoom) => void;
}

/** The most games a list shows. */
const LIST_MAX = 50;

/** `scheduled` until the time comes; `open` and `full` are told apart by the opponent. */
interface Row {
  id: string;
  creator_id: string;
  opponent_id: string | null;
  settings: string;
  starts_at: number;
  status: 'scheduled' | 'started' | 'canceled' | 'missed';
  game_id: string | null;
  creator_session: string | null;
  opponent_session: string | null;
  reminded: number;
  created_at: number;
  /** When the opponent signed up; `null` for one who did before this was kept. */
  opponent_at: number | null;
}

/** The game's times: from when the players may confirm they are there, and until when. */
const checkInOpens = (row: Row): number => row.starts_at - SCHEDULE.checkInMs;
const checkInCloses = (row: Row): number => row.starts_at + SCHEDULE.graceMs;

/**
 * Whether the opponent signed up when the last minutes had begun: the creator may have given up on the game by then, so
 * it never counts against them.
 */
const signedUpLate = (row: Row): boolean => row.opponent_at !== null && row.opponent_at > checkInOpens(row);

/**
 * Scheduled games (`SCHEDULE` in the protocol): proposing, signing up, leaving, confirming presence, the reminders, the
 * start at the set time and the no-shows, which block scheduled games for a while and, when a rated game was missed,
 * every rated game. Kept in the database, so a restart loses nothing; `tick` runs the schedule.
 */
export class ScheduledGames {
  readonly #db: Db;
  readonly #games: Games;
  readonly #users: Users;
  readonly #options: ScheduledOptions;
  /** When the server started: before it nobody could confirm anything. */
  readonly #startedAt: number;

  constructor(db: Db, games: Games, users: Users, options: ScheduledOptions) {
    this.#startedAt = options.now();
    this.#db = db;
    this.#games = games;
    this.#users = users;
    // Told once something is stored, one by one: a failure in one neither undoes it nor keeps the others from being told.
    this.#options = {
      ...options,
      notice: attempted('scheduled game notice', options.notice),
      push: attempted('scheduled game push', options.push),
      changed: attempted('scheduled game change', options.changed),
      listChanged: attempted('scheduled games list', options.listChanged),
      gameStarted: attempted('scheduled game start', options.gameStarted),
    };
  }

  #row(id: string): Row | undefined {
    return this.#db.prepare('select * from scheduled_games where id = ?').get(id) as Row | undefined;
  }

  #settings(row: Row): GameSettings {
    // Games scheduled before these options existed have none of them: the rulebook draft and White first, as then.
    return {
      randomFirst: false,
      doneWithLast: false,
      fullDraft: false,
      afterDraft: 'first',
      blindDraft: false,
      partialBetrayal: false,
      ...(JSON.parse(row.settings) as Partial<GameSettings>),
    } as GameSettings;
  }

  /** The no-shows of the last `SCHEDULE.noShowDays`, rated ones counted twice, and the blocks they bring. */
  standing(userId: string): ScheduleStanding {
    const now = this.#options.now();
    const since = now - SCHEDULE.noShowDays * DAY_MS;
    const missed = this.#db
      .prepare('select weight, at from scheduled_attendance where user_id = ? and attended = 0 and at > ? order by at desc')
      .all(userId, since) as unknown as { weight: number; at: number }[];
    const strikes = missed.reduce((sum, row) => sum + row.weight, 0);
    const until = missed[0] ? missed[0].at + scheduleBlockMs(strikes) : 0;
    const blockedUntil = until > now ? until : null;
    // Rated games close only for the block a rated no-show brought, counted as it stood then: a later casual one may
    // lengthen the block on scheduled games, never the one on rated games.
    const rated = missed.find((row) => row.weight > 1);
    const ratedStrikes = rated ? missed.filter((row) => row.at <= rated.at).reduce((sum, row) => sum + row.weight, 0) : 0;
    const ratedUntil = rated ? rated.at + scheduleBlockMs(ratedStrikes) : 0;
    const user = this.#users.findById(userId);
    const attendance = this.attendance(userId);
    const canScheduleRated =
      user !== undefined &&
      now - user.createdAt >= SCHEDULE.rated.minAccountDays * DAY_MS &&
      attendance.total >= SCHEDULE.rated.minGames &&
      attendance.attended / attendance.total >= SCHEDULE.rated.minAttendance;
    return { noShows: missed.length, blockedUntil, ratedBlockedUntil: ratedUntil > now ? ratedUntil : null, canScheduleRated };
  }

  /** Whether a player is kept out of every rated game by a no-show in a rated scheduled game. */
  ratedBlocked(userId: string): boolean {
    return this.standing(userId).ratedBlockedUntil !== null;
  }

  attendance(userId: string): Attendance {
    const row = this.#db
      .prepare('select count(*) as total, coalesce(sum(attended), 0) as attended from scheduled_attendance where user_id = ?')
      .get(userId) as { total: number; attended: number };
    return { attended: row.attended, total: row.total };
  }

  #record(userId: string, row: Row, attended: boolean): void {
    const weight = attended ? 0 : this.#settings(row).rated ? 2 : 1;
    this.#db
      .prepare(
        `insert into scheduled_attendance (user_id, scheduled_id, attended, weight, at) values (?, ?, ?, ?, ?)
         on conflict (user_id, scheduled_id) do update set attended = excluded.attended, weight = excluded.weight, at = excluded.at`,
      )
      .run(userId, row.id, attended ? 1 : 0, weight, this.#options.now());
  }

  /** Tells a player what the no-show just recorded brought: a warning, or a day or a week without scheduled games. */
  #tellNoShow(userId: string, row: Row): void {
    const until = this.standing(userId).blockedUntil;
    const length = until === null ? 0 : until - this.#options.now();
    const subject = length > DAY_MS ? 'week' : length > 0 ? 'day' : 'warning';
    this.#options.notice(userId, 'scheduledNoShow', { subject, ref: row.id });
  }

  /** Scheduled games a player has signed up for or proposed and that have not started yet. */
  #openCount(userId: string): number {
    const row = this.#db
      .prepare(`select count(*) as count from scheduled_games where status = 'scheduled' and (creator_id = ?1 or opponent_id = ?1)`)
      .get(userId) as { count: number };
    return row.count;
  }

  /** Why a player may not take part in a game with these settings, if they may not. */
  #refusal(userId: string, settings: GameSettings): ErrorCode | null {
    const standing = this.standing(userId);
    if (standing.blockedUntil !== null) return 'scheduleBlocked';
    if (settings.rated && standing.ratedBlockedUntil !== null) return 'ratedBlocked';
    if (settings.rated && !standing.canScheduleRated) return 'ratedScheduleNotAllowed';
    if (this.#openCount(userId) >= SCHEDULE.maxOpen) return 'tooManyScheduled';
    return null;
  }

  create(userId: string, settings: GameSettings, startsAt: number): { id: string } | ErrorCode {
    const refusal = this.#refusal(userId, settings);
    if (refusal) return refusal;
    const id = randomId(8);
    this.#db
      .prepare('insert into scheduled_games (id, creator_id, settings, starts_at, created_at) values (?, ?, ?, ?, ?)')
      .run(id, userId, JSON.stringify(settings), startsAt, this.#options.now());
    this.#options.listChanged();
    return { id };
  }

  join(id: string, userId: string): ErrorCode | null {
    const row = this.#row(id);
    if (!row) return 'scheduledNotFound';
    if (row.status !== 'scheduled' || row.opponent_id !== null || row.starts_at <= this.#options.now()) return 'scheduledUnavailable';
    if (row.creator_id === userId) return 'ownScheduled';
    if (this.#users.social.isBlocked(row.creator_id, userId)) return 'blockedPlayer';
    const refusal = this.#refusal(userId, this.#settings(row));
    if (refusal) return refusal;
    // A previous opponent's confirmation never carries over; joining within the hour skips the hour reminder.
    const reminded = row.starts_at - this.#options.now() <= SCHEDULE.reminderMs ? 1 : 0;
    this.#db
      .prepare('update scheduled_games set opponent_id = ?, opponent_session = null, opponent_at = ?, reminded = ? where id = ?')
      .run(userId, this.#options.now(), reminded, id);
    this.#options.notice(row.creator_id, 'scheduledJoined', { actorId: userId, ref: id });
    this.#changed(id);
    return null;
  }

  #cancel(id: string): void {
    this.#db.prepare(`update scheduled_games set status = 'canceled' where id = ?`).run(id);
  }

  #freeSeat(id: string): void {
    this.#db.prepare('update scheduled_games set opponent_id = null, opponent_session = null, opponent_at = null, reminded = 0 where id = ?').run(id);
  }

  /**
   * The creator withdraws the game, or the opponent leaves it (and it opens again). Free until `SCHEDULE.freeCancelMs`
   * before the time; later, leaving someone signed up counts as a no-show.
   */
  leave(id: string, userId: string): ErrorCode | null {
    const row = this.#row(id);
    if (!row) return 'scheduledNotFound';
    if (row.status !== 'scheduled') return 'scheduledUnavailable';
    const late = this.#options.now() > row.starts_at - SCHEDULE.freeCancelMs;
    if (row.creator_id === userId) {
      const counts = row.opponent_id !== null && late && !signedUpLate(row);
      transaction(this.#db, () => {
        this.#cancel(id);
        if (counts) this.#record(userId, row, false);
      });
      if (row.opponent_id) {
        if (counts) this.#tellNoShow(userId, row);
        this.#options.notice(row.opponent_id, 'scheduledCanceled', { actorId: userId, ref: id });
      }
    } else if (row.opponent_id === userId) {
      transaction(this.#db, () => {
        this.#freeSeat(id);
        if (late) this.#record(userId, row, false);
      });
      if (late) this.#tellNoShow(userId, row);
      this.#options.notice(row.creator_id, 'scheduledLeft', { actorId: userId, ref: id });
    } else return 'notInScheduled';
    this.#changed(id);
    return null;
  }

  /** The games not started yet a player proposed or signed up for, before `until`. */
  #upcomingOf(userId: string, until = Number.MAX_SAFE_INTEGER): Row[] {
    return this.#db
      .prepare(`select * from scheduled_games where status = 'scheduled' and (creator_id = ?1 or opponent_id = ?1) and starts_at < ?2 order by starts_at`)
      .all(userId, until) as unknown as Row[];
  }

  /** Takes a player out of a game for a reason other than leaving it: nobody gets a no-show, and the other is told. */
  #remove(row: Row, userId: string, actor: { readonly actorId?: string }): void {
    if (row.creator_id === userId) {
      this.#cancel(row.id);
      if (row.opponent_id) this.#options.notice(row.opponent_id, 'scheduledCanceled', { ...actor, ref: row.id });
    } else {
      this.#freeSeat(row.id);
      this.#options.notice(row.creator_id, 'scheduledLeft', { ...actor, ref: row.id });
    }
    this.#changed(row.id);
  }

  /** `userId` blocked `otherId`: the games of the two lose their opponent, whichever of them it is. */
  cancelBetween(userId: string, otherId: string): void {
    for (const row of this.#upcomingOf(userId)) {
      if (row.creator_id === otherId) this.#remove(row, userId, { actorId: userId });
      else if (row.opponent_id === otherId) {
        this.#freeSeat(row.id);
        this.#options.notice(otherId, 'scheduledCanceled', { actorId: userId, ref: row.id });
        this.#changed(row.id);
      }
    }
  }

  /** A player suspended until `until` (`null` for good) is taken out of the games before it, which they cannot come to. */
  suspend(userId: string, until: number | null): void {
    for (const row of this.#upcomingOf(userId, until ?? undefined)) this.#remove(row, userId, { actorId: userId });
  }

  /** An account about to be deleted: its games go. The notices name nobody, since they would go with the account. */
  removeUser(userId: string): void {
    for (const row of this.#upcomingOf(userId)) this.#remove(row, userId, {});
  }

  /** "I'm here": from `SCHEDULE.checkInMs` before the time; the game starts with the session that confirmed. */
  checkIn(id: string, player: Player): ErrorCode | null {
    const row = this.#row(id);
    if (!row) return 'scheduledNotFound';
    if (!player.userId || (player.userId !== row.creator_id && player.userId !== row.opponent_id)) return 'notInScheduled';
    if (row.status !== 'scheduled') return 'scheduledUnavailable';
    const now = this.#options.now();
    if (now < checkInOpens(row) || now >= checkInCloses(row)) return 'checkInClosed';
    const column = player.userId === row.creator_id ? 'creator_session' : 'opponent_session';
    this.#db.prepare(`update scheduled_games set ${column} = ? where id = ?`).run(player.sessionId, id);
    this.#changed(id);
    this.tick();
    return null;
  }

  #player(userId: string, { mode }: GameSettings, here: boolean): ScheduledPlayer {
    const user = this.#users.findById(userId);
    const name = user?.name ?? '';
    const stored = this.#users.rating(userId, mode);
    const attendance = this.attendance(userId);
    return {
      name,
      user: { id: userId, name },
      rating: Math.round(stored.rating),
      provisional: stored.deviation > PROVISIONAL_DEVIATION,
      look: this.#users.looks.look(userId),
      attendance: attendance.total >= SCHEDULE.attendanceShownFrom ? attendance : null,
      here,
    };
  }

  /** A game as each viewer sees it: the same for everyone but their part in it. */
  #viewer(row: Row): (viewerId: string | null) => ScheduledGameView {
    const status = row.status === 'scheduled' ? (row.opponent_id ? 'full' : 'open') : row.status;
    const settings = this.#settings(row);
    const base = {
      id: row.id,
      settings,
      startsAt: row.starts_at,
      creator: this.#player(row.creator_id, settings, row.creator_session !== null),
      opponent: row.opponent_id ? this.#player(row.opponent_id, settings, row.opponent_session !== null) : null,
      status,
      gameId: row.game_id,
    } as const;
    return (viewerId) => ({
      ...base,
      role: viewerId === null ? null : viewerId === row.creator_id ? 'creator' : viewerId === row.opponent_id ? 'opponent' : null,
    });
  }

  #view(row: Row, viewerId: string | null): ScheduledGameView {
    return this.#viewer(row)(viewerId);
  }

  view(id: string, viewerId: string | null): ScheduledGameView | null {
    const row = this.#row(id);
    return row ? this.#view(row, viewerId) : null;
  }

  /** Open games anyone may join and the viewer's own that have not started, by time. */
  list(viewerId: string | null): ScheduledList {
    return this.lister()(viewerId);
  }

  /** The list for many viewers: each game is read once, whoever sees it. */
  lister(): (viewerId: string | null) => ScheduledList {
    const open = `status = 'scheduled' and starts_at > ?`;
    const now = this.#options.now();
    // A few more than are shown, since a viewer does not see the games of players they are kept apart from.
    const joinable = this.#db
      .prepare(`select * from scheduled_games where ${open} and opponent_id is null order by starts_at limit ?`)
      .all(now, 2 * LIST_MAX) as unknown as Row[];
    const own = this.#db.prepare(`select * from scheduled_games where ${open} and opponent_id is not null and (creator_id = ? or opponent_id = ?)`);
    const views = new Map<string, (viewerId: string | null) => ScheduledGameView>();
    const viewOf = (row: Row) => {
      let view = views.get(row.id);
      if (!view) views.set(row.id, (view = this.#viewer(row)));
      return view;
    };
    return (viewerId) => {
      const apart = viewerId ? this.#users.social.apartFrom(viewerId) : null;
      const rows = joinable.filter((row) => !apart?.has(row.creator_id));
      if (viewerId) rows.push(...(own.all(now, viewerId, viewerId) as unknown as Row[]));
      return {
        games: rows
          .sort((a, b) => a.starts_at - b.starts_at)
          .slice(0, LIST_MAX)
          .map((row) => viewOf(row)(viewerId)),
        standing: viewerId ? this.standing(viewerId) : null,
      };
    };
  }

  /** A player's proposed games still open, for their profile. */
  openBy(userId: string, viewerId: string | null): ScheduledGameView[] {
    const rows = this.#db
      .prepare(`select * from scheduled_games where status = 'scheduled' and creator_id = ? and starts_at > ? order by starts_at`)
      .all(userId, this.#options.now()) as unknown as Row[];
    return rows.map((row) => this.#view(row, viewerId));
  }

  /** Every scheduled game a player proposed or signed up for, and their attendance record, for the data export. */
  exportFor(userId: string) {
    const rows = this.#db.prepare('select * from scheduled_games where creator_id = ?1 or opponent_id = ?1 order by starts_at').all(userId) as unknown as Row[];
    const attendance = this.#db
      .prepare('select scheduled_id, attended, weight, at from scheduled_attendance where user_id = ? order by at')
      .all(userId) as unknown as { scheduled_id: string; attended: number; weight: number; at: number }[];
    return {
      games: rows.map((row) => {
        const view = this.#view(row, userId);
        return {
          id: row.id,
          startsAt: row.starts_at,
          createdAt: row.created_at,
          role: view.role,
          opponent: (view.role === 'creator' ? view.opponent : view.creator)?.name ?? null,
          status: view.status,
          settings: view.settings,
          gameId: row.game_id,
        };
      }),
      attendance: attendance.map((row) => ({ scheduled: row.scheduled_id, attended: row.attended === 1, strikes: row.weight, at: row.at })),
    };
  }

  #changed(id: string): void {
    this.#options.changed(id);
    this.#options.listChanged();
  }

  #remind(row: Row, when: 'hour' | 'soon'): void {
    const mode = this.#settings(row).mode;
    for (const [userId, otherId] of [
      [row.creator_id, row.opponent_id],
      [row.opponent_id, row.creator_id],
    ] as const) {
      if (!userId) continue;
      this.#options.notice(userId, 'scheduledSoon', { subject: when, ref: row.id, ...(otherId ? { actorId: otherId } : {}) });
      const name = otherId ? (this.#users.findById(otherId)?.name ?? null) : null;
      this.#options.push(userId, { kind: 'scheduled', path: `/scheduled/${row.id}`, name, mode, when }, when === 'hour' ? 3600 : 600);
    }
  }

  #start(row: Row): void {
    const settings = this.#settings(row);
    const seat = (userId: string, sessionId: string): Player => ({ sessionId, userId, name: this.#users.findById(userId)?.name ?? '' });
    const creator = seat(row.creator_id, row.creator_session!);
    const opponent = seat(row.opponent_id!, row.opponent_session!);
    const creatorColor = pickColor(settings.color, this.#options.random);
    const room = this.#games.together(() => {
      const created = this.#games.create({
        mode: settings.mode,
        rated: settings.rated,
        timeControl: settings.timeControl,
        daysPerMove: null,
        freeDraft: settings.freeDraft,
        doneWithLast: settings.doneWithLast,
        fullDraft: settings.fullDraft,
        afterDraft: settings.afterDraft,
        partialBetrayal: settings.partialBetrayal,
        firstPlayer: settings.randomFirst ? pickColor('random', this.#options.random) : 'white',
        players: creatorColor === 'white' ? { white: creator, black: opponent } : { white: opponent, black: creator },
      });
      this.#db.prepare(`update scheduled_games set status = 'started', game_id = ? where id = ?`).run(created.id, row.id);
      this.#record(row.creator_id, row, true);
      this.#record(row.opponent_id!, row, true);
      return created;
    });
    this.#options.gameStarted(room);
  }

  /** Runs the schedule: the reminders, the start when both are there, and the no-shows once the grace time is over. */
  tick(): void {
    const now = this.#options.now();
    const due = this.#db
      .prepare(`select * from scheduled_games where status = 'scheduled' and starts_at <= ? order by starts_at`)
      .all(now + SCHEDULE.reminderMs) as unknown as Row[];
    for (const row of due) attempt(`scheduled game ${row.id}`, () => this.#run(row, now));
  }

  /** A game the server could not hold: canceled for both, with no no-show. */
  #callOff(row: Row, opponentId: string): void {
    this.#cancel(row.id);
    for (const userId of [row.creator_id, opponentId]) this.#options.notice(userId, 'scheduledCanceled', { subject: 'outage', ref: row.id });
  }

  #missed(row: Row, opponentId: string): void {
    const seats = [
      { userId: row.creator_id, here: row.creator_session !== null, otherId: opponentId, excused: signedUpLate(row) },
      { userId: opponentId, here: row.opponent_session !== null, otherId: row.creator_id, excused: false },
    ];
    transaction(this.#db, () => {
      this.#db.prepare(`update scheduled_games set status = 'missed' where id = ?`).run(row.id);
      for (const { userId, here, excused } of seats) if (here || !excused) this.#record(userId, row, here);
    });
    for (const { userId, here, otherId, excused } of seats) {
      if (here) this.#options.notice(userId, 'scheduledMissed', { actorId: otherId, ref: row.id });
      else if (!excused) this.#tellNoShow(userId, row);
    }
  }

  #run(row: Row, now: number): void {
    if (row.opponent_id && row.reminded < 1 && now < checkInOpens(row)) {
      this.#db.prepare('update scheduled_games set reminded = 1 where id = ?').run(row.id);
      this.#remind(row, 'hour');
    } else if (row.opponent_id && row.reminded < 2 && now >= checkInOpens(row) && now < row.starts_at) {
      this.#db.prepare('update scheduled_games set reminded = 2 where id = ?').run(row.id);
      this.#remind(row, 'soon');
    }
    if (now < row.starts_at) return;
    if (!row.opponent_id) {
      // Nobody signed up in time: nothing to start, and nobody to blame.
      this.#cancel(row.id);
    } else if (row.creator_session && row.opponent_session) {
      this.#start(row);
    } else if (now >= checkInCloses(row)) {
      // The server came back with little or none of the time to confirm left: whoever is not there could not say so.
      if (this.#startedAt > row.starts_at - SCHEDULE.graceMs) this.#callOff(row, row.opponent_id);
      else this.#missed(row, row.opponent_id);
    } else return;
    this.#changed(row.id);
  }
}
