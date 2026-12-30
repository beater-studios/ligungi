// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BIRTHDAY, dailyLevelDays, DAY_MS, HOLIDAY_GAME_MOVES, isLeveled, MILESTONE_ACHIEVEMENTS, PIONEER_UNTIL, type AchievementId } from '@ligungi/protocol';
import type { Db } from './db.ts';
import type { PuzzleStore } from './puzzles.ts';
import type { Users } from './users.ts';

/** The same day and time `years` later, in UTC. */
const yearsAfter = (at: number, years: number): number => {
  const date = new Date(at);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.getTime();
};

/** Finished games against another account, never a voided one. */
const COUNTED = `status = 'ended' and voided = 0 and white_user is not null and black_user is not null and white_user <> black_user`;

/** To be raised when a milestone is added or its rule changes: the next start then looks at every account again. */
const CATCH_UP_VERSION = 1;

/** Whether an account made at `created` had an anniversary after `since` and up to `now`. */
const hadAnniversary = (created: number, since: number, now: number): boolean => {
  for (let year = 1; yearsAfter(created, year) <= now; year++) if (yearsAfter(created, year) > since) return true;
  return false;
};

export interface MilestonesOptions {
  readonly now: () => number;
  readonly earned: (userId: string, id: AchievementId, level: number) => void;
}

/**
 * The milestones: for being here rather than for how one plays. Every one is worked out again from what is stored
 * (the account, its games, Arenas and days with the puzzle of the day), so they reach the players who earned them before they existed.
 */
export class Milestones {
  readonly #db: Db;
  readonly #users: Users;
  readonly #puzzles: PuzzleStore;
  readonly #options: MilestonesOptions;
  /** The day each player was last looked at when opening the site, so that is done once a day. */
  readonly #seen = new Map<string, number>();

  constructor(db: Db, users: Users, puzzles: PuzzleStore, options: MilestonesOptions) {
    this.#db = db;
    this.#users = users;
    this.#puzzles = puzzles;
    this.#options = options;
  }

  #endedAt(userId: string, from: number, to: number, moves = 0): number | null {
    const row = this.#db
      .prepare(
        `select min(ended_at) as at from games where ${COUNTED} and (white_user = ?1 or black_user = ?1)
         and ended_at >= ?2 and ended_at < ?3 and coalesce(board_moves, ?4) >= ?4`,
      )
      .get(userId, from, to, moves) as { at: number | null };
    return row.at;
  }

  /** What the player is owed now: each achievement with the dates of its levels, oldest first. */
  #owed(userId: string): Map<AchievementId, number[]> {
    const now = this.#options.now();
    const owed = new Map<AchievementId, number[]>();
    const { created_at: created } = this.#db.prepare('select created_at from users where id = ?').get(userId) as { created_at: number };

    const first = this.#endedAt(userId, 0, now + 1);
    if (created < PIONEER_UNTIL && first !== null) owed.set('pioneer', [first]);

    const arena = this.#db
      .prepare(
        `select min(arena_pairings.ended_at) as at from arena_pairings join arenas on arenas.id = arena_pairings.arena_id
         where arenas.season = 'S0' and arena_pairings.counted = 1 and (arena_pairings.white_user = ?1 or arena_pairings.black_user = ?1)
           and arena_pairings.game_id not in (select id from games where voided = 1)`,
      )
      .get(userId) as { at: number | null };
    if (arena.at !== null) owed.set('seasonZero', [arena.at]);

    // A level for each year of the account, counted on its anniversary, in which the player finished a game.
    const veteran: number[] = [];
    for (let year = 1; yearsAfter(created, year) <= now; year++) {
      if (this.#endedAt(userId, yearsAfter(created, year - 1), yearsAfter(created, year)) !== null) veteran.push(yearsAfter(created, year));
    }
    if (veteran.length > 0) owed.set('veteran', veteran);

    // A level for each birthday week the player came to play in, with an account a month old by its first day.
    const birthdays: number[] = [];
    for (let year = 2027; Date.UTC(year, BIRTHDAY.month, BIRTHDAY.day) <= now; year++) {
      const from = Date.UTC(year, BIRTHDAY.month, BIRTHDAY.day);
      if (created > from - BIRTHDAY.accountDays * DAY_MS) continue;
      const played = this.#endedAt(userId, from, from + BIRTHDAY.days * DAY_MS, HOLIDAY_GAME_MOVES);
      if (played !== null) birthdays.push(played);
    }
    if (birthdays.length > 0) owed.set('ligungiBirthday', birthdays);

    const solved = this.#puzzles.dailySolvedTimes(userId);
    const streaks = dailyLevelDays(solved.keys()).map((day) => solved.get(day)!);
    if (streaks.length > 0) owed.set('dayByDay', streaks);
    return owed;
  }

  /** Gives the player what is owed, and takes back what no longer is (a voided game). `quiet`: without telling them. */
  update(userId: string, quiet = false): void {
    const owed = this.#owed(userId);
    const has = new Map(this.#users.looks.achievements(userId).map((view) => [view.id, view]));
    for (const id of MILESTONE_ACHIEVEMENTS) {
      const dates = owed.get(id) ?? [];
      const held = has.get(id);
      const levels = isLeveled(id);
      const heldLevels = held ? (levels ? (held.levels?.length ?? 0) : 1) : 0;
      if (heldLevels > dates.length) this.#users.looks.take(userId, id);
      for (const [index, at] of dates.entries()) {
        const level = index + 1;
        const given = levels ? this.#users.looks.grantLevel(userId, id, level, at) : this.#users.looks.grant(userId, id, at, null);
        if (given && !quiet && heldLevels <= dates.length) this.#options.earned(userId, id, level);
      }
    }
  }

  /** After a game ends, for both players. */
  gameFinished(userIds: readonly (string | null)[]): void {
    for (const userId of userIds) if (userId) this.update(userId);
  }

  /** After the player solves the puzzle of the day. */
  dailySolved(userId: string): void {
    this.update(userId);
  }

  /** After a game is voided: what it gave goes, quietly. */
  gameVoided(userIds: readonly (string | null)[]): void {
    for (const userId of userIds) if (userId) this.update(userId, true);
  }

  /** When a player opens the site, once a day: an anniversary may have come since. */
  visited(userId: string): void {
    const day = Math.floor(this.#options.now() / DAY_MS);
    if (this.#seen.get(userId) === day) return;
    this.#seen.set(userId, day);
    this.update(userId);
  }

  /**
   * When the server starts: everyone the first time, so what came before these existed is given, and then only whoever
   * had an anniversary since the last start. The rest is given as it happens, or on the player's next visit.
   */
  catchUp(): void {
    const now = this.#options.now();
    const row = this.#db.prepare(`select value from site_settings where key = 'milestones'`).get() as { value: string } | undefined;
    const [version, at] = (row?.value ?? '').split(':').map(Number);
    const since = version === CATCH_UP_VERSION && at !== undefined ? at : null;
    for (const { id, created_at } of this.#db.prepare('select id, created_at from users').all() as Array<{ id: string; created_at: number }>)
      if (since === null || hadAnniversary(created_at, since, now)) this.update(id);
    this.#db
      .prepare(`insert into site_settings (key, value) values ('milestones', ?) on conflict (key) do update set value = excluded.value`)
      .run(`${CATCH_UP_VERSION}:${now}`);
  }
}
