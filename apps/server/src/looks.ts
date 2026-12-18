// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ALL_ACHIEVEMENTS,
  defaultEmblem,
  EMBLEM_PARTS,
  holidaysOpen,
  isErrorCode,
  isLeveled,
  isSeasonal,
  mayWear,
  parseEmblem,
  type AccountLook,
  type AchievementId,
  type AchievementView,
  type Emblem,
  type EmblemPart,
  type ErrorCode,
  type PlayerLook,
} from '@ligungi/protocol';
import type { Db } from './db.ts';
import { PERMANENT_SUSPENSION } from './moderation.ts';

const readEmblem = (stored: string | null): Emblem | null => {
  if (stored === null) return null;
  const [symbol, color, pattern, frame] = stored.split('.');
  const emblem = parseEmblem({ symbol, color, pattern, frame });
  return isErrorCode(emblem) ? null : emblem;
};

/**
 * How players show beside their names: the emblem and the title they chose, and the achievements that unlock some of them.
 * A look is read with every game sent, so each is kept in memory until something changes it.
 */
export class Looks {
  readonly #db: Db;
  readonly #now: () => number;
  readonly #cache = new Map<string, PlayerLook>();
  /** Whether the looks in memory were read during the holidays, whose parts everyone may wear meanwhile. */
  #holidays = false;

  constructor(db: Db, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  #holidaysNow(): boolean {
    const open = holidaysOpen(this.#now());
    if (open !== this.#holidays) this.#cache.clear();
    this.#holidays = open;
    return open;
  }

  achievements(userId: string): AchievementView[] {
    const rows = this.#db.prepare('select achievement, game_id, earned_at from achievements where user_id = ?').all(userId) as Array<{
      achievement: string;
      game_id: string | null;
      earned_at: number;
    }>;
    const levels = this.#db.prepare('select achievement, level, earned_at from achievement_levels where user_id = ? order by level').all(userId) as Array<{
      achievement: string;
      level: number;
      earned_at: number;
    }>;
    return ALL_ACHIEVEMENTS.flatMap((id): AchievementView[] => {
      const row = rows.find((candidate) => candidate.achievement === id);
      if (!row) return [];
      const view = { id, at: row.earned_at, game: row.game_id };
      if (!isLeveled(id)) return [view];
      return [{ ...view, levels: levels.filter((level) => level.achievement === id).map(({ level, earned_at }) => ({ level, at: earned_at })) }];
    });
  }

  /** How many players have each achievement, the banned ones left out, as on the leaderboards. */
  holders(): Record<AchievementId, number> {
    const rows = this.#db
      .prepare(
        `select achievement, count(*) as players from achievements join users on users.id = achievements.user_id
         where users.suspended_until is null or users.suspended_until < ${PERMANENT_SUSPENSION} group by achievement`,
      )
      .all() as Array<{ achievement: string; players: number }>;
    const players = new Map(rows.map((row) => [row.achievement, row.players]));
    return Object.fromEntries(ALL_ACHIEVEMENTS.map((id) => [id, players.get(id) ?? 0])) as Record<AchievementId, number>;
  }

  /** Whether the player won the latest Arena. */
  #isChampion(userId: string): boolean {
    return Boolean(
      this.#db
        .prepare(
          `select 1 from trophies where user_id = ? and kind = 'arenaChampion'
           and arena_id = (select id from arenas where status = 'finished' order by finished_at desc limit 1)`,
        )
        .get(userId),
    );
  }

  /**
   * What everyone sees. A part the player may no longer wear (the gold color after the next Arena, an achievement whose
   * game was voided) gives way to the one of their first emblem, and comes back with the right to it. One of the
   * holidays gives way to what the player wore before them, if that is still theirs to wear.
   */
  look(userId: string): PlayerLook {
    const holidays = this.#holidaysNow();
    const cached = this.#cache.get(userId);
    if (cached) return cached;
    const row = this.#db.prepare('select username, emblem, emblem_before, title from users where id = ?').get(userId) as
      { username: string; emblem: string | null; emblem_before: string | null; title: string | null } | undefined;
    if (!row) return { emblem: null, title: null };
    const earned = new Set(this.achievements(userId).map(({ id }) => id));
    const stored = readEmblem(row.emblem);
    let emblem: Emblem | null = null;
    if (stored) {
      const champion = this.#isChampion(userId);
      const first = defaultEmblem(row.username);
      const before = readEmblem(row.emblem_before);
      const may = <P extends EmblemPart>(part: P, value: Emblem[P]): boolean => mayWear(part, value, earned, champion, holidays);
      const worn = <P extends EmblemPart>(part: P): Emblem[P] => {
        if (may(part, stored[part])) return stored[part];
        return before && isSeasonal(part, stored[part]) && may(part, before[part]) ? before[part] : first[part];
      };
      emblem = { symbol: worn('symbol'), color: worn('color'), pattern: worn('pattern'), frame: worn('frame') };
    }
    const reached = this.#db
      .prepare('select achievement, max(level) as level from achievement_levels where user_id = ? group by achievement')
      .all(userId) as Array<{ achievement: AchievementId; level: number }>;
    const look: PlayerLook = { emblem, title: [...earned].find((id) => id === row.title) ?? null };
    if (reached.length > 0) Object.assign(look, { levels: Object.fromEntries(reached.map(({ achievement, level }) => [achievement, level])) });
    this.#cache.set(userId, look);
    return look;
  }

  account(userId: string): AccountLook {
    return { ...this.look(userId), achievements: this.achievements(userId), champion: this.#isChampion(userId), holidays: this.#holidaysNow() };
  }

  /** Saves the player's choice; `null` goes back to the first emblem, or to no title. */
  save(userId: string, emblem: Emblem | null, title: AchievementId | null): ErrorCode | null {
    const earned = new Set(this.achievements(userId).map(({ id }) => id));
    const champion = this.#isChampion(userId);
    if (title !== null && !earned.has(title)) return 'lookLocked';
    if (emblem && (Object.keys(EMBLEM_PARTS) as EmblemPart[]).some((part) => !mayWear(part, emblem[part], earned, champion, this.#holidaysNow())))
      return 'lookLocked';
    const festive = (look: Emblem | null): boolean => look !== null && (Object.keys(EMBLEM_PARTS) as EmblemPart[]).some((part) => isSeasonal(part, look[part]));
    const row = this.#db.prepare('select emblem, emblem_before from users where id = ?').get(userId) as { emblem: string | null; emblem_before: string | null };
    // The emblem from before the holidays, kept while theirs are tried on, to go back to.
    const before = festive(emblem) ? (festive(readEmblem(row.emblem)) ? row.emblem_before : row.emblem) : null;
    this.#db
      .prepare('update users set emblem = ?, emblem_before = ?, title = ? where id = ?')
      .run(emblem && [emblem.symbol, emblem.color, emblem.pattern, emblem.frame].join('.'), before, title, userId);
    this.#cache.delete(userId);
    return null;
  }

  /** Records an achievement; `false` when the player already had it. */
  grant(userId: string, id: AchievementId, at: number, game: string | null): boolean {
    const added = this.#db
      .prepare('insert or ignore into achievements (user_id, achievement, game_id, earned_at) values (?, ?, ?, ?)')
      .run(userId, id, game, at).changes;
    if (added) this.#cache.delete(userId);
    return added > 0;
  }

  /**
   * Gives a level of an achievement that has them (the first also gives the achievement), dated when it was reached,
   * which may be before it is given. `false` when the player already had it.
   */
  grantLevel(userId: string, id: AchievementId, level: number, at: number): boolean {
    const added = this.#db
      .prepare('insert or ignore into achievement_levels (user_id, achievement, level, earned_at) values (?, ?, ?, ?)')
      .run(userId, id, level, at).changes;
    if (!added) return false;
    this.#db.prepare('insert or ignore into achievements (user_id, achievement, game_id, earned_at) values (?, ?, null, ?)').run(userId, id, at);
    this.#cache.delete(userId);
    return true;
  }

  /** Takes back what was earned in a game, and one more achievement the game may have counted for. */
  revoke(userId: string, game: string, also: AchievementId | null): void {
    this.#db.prepare('delete from achievements where user_id = ? and (game_id = ? or achievement = ?)').run(userId, game, also);
    this.#cache.delete(userId);
  }

  /** Takes one achievement back. */
  take(userId: string, id: AchievementId): void {
    this.#db.prepare('delete from achievements where user_id = ? and achievement = ?').run(userId, id);
    this.#db.prepare('delete from achievement_levels where user_id = ? and achievement = ?').run(userId, id);
    this.#cache.delete(userId);
  }

  /** Forgets a player's look kept in memory, or everyone's, after something outside this class changed it. */
  refresh(userId?: string): void {
    if (userId === undefined) this.#cache.clear();
    else this.#cache.delete(userId);
  }
}
