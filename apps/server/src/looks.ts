// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ACHIEVEMENTS,
  defaultEmblem,
  EMBLEM_PARTS,
  isErrorCode,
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
  readonly #cache = new Map<string, PlayerLook>();

  constructor(db: Db) {
    this.#db = db;
  }

  achievements(userId: string): AchievementView[] {
    const rows = this.#db.prepare('select achievement, game_id, earned_at from achievements where user_id = ?').all(userId) as Array<{
      achievement: string;
      game_id: string | null;
      earned_at: number;
    }>;
    return ACHIEVEMENTS.flatMap((id) => {
      const row = rows.find((candidate) => candidate.achievement === id);
      return row ? [{ id, at: row.earned_at, game: row.game_id }] : [];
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
    return Object.fromEntries(ACHIEVEMENTS.map((id) => [id, players.get(id) ?? 0])) as Record<AchievementId, number>;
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
   * game was voided) gives way to the one of their first emblem, and comes back with the right to it.
   */
  look(userId: string): PlayerLook {
    const cached = this.#cache.get(userId);
    if (cached) return cached;
    const row = this.#db.prepare('select username, emblem, title from users where id = ?').get(userId) as
      { username: string; emblem: string | null; title: string | null } | undefined;
    if (!row) return { emblem: null, title: null };
    const earned = new Set(this.achievements(userId).map(({ id }) => id));
    const stored = readEmblem(row.emblem);
    let emblem: Emblem | null = null;
    if (stored) {
      const champion = this.#isChampion(userId);
      const first = defaultEmblem(row.username);
      const worn = <P extends EmblemPart>(part: P): Emblem[P] => (mayWear(part, stored[part], earned, champion) ? stored[part] : first[part]);
      emblem = { symbol: worn('symbol'), color: worn('color'), pattern: worn('pattern'), frame: worn('frame') };
    }
    const look = { emblem, title: [...earned].find((id) => id === row.title) ?? null };
    this.#cache.set(userId, look);
    return look;
  }

  account(userId: string): AccountLook {
    return { ...this.look(userId), achievements: this.achievements(userId), champion: this.#isChampion(userId) };
  }

  /** Saves the player's choice; `null` goes back to the first emblem, or to no title. */
  save(userId: string, emblem: Emblem | null, title: AchievementId | null): ErrorCode | null {
    const earned = new Set(this.achievements(userId).map(({ id }) => id));
    const champion = this.#isChampion(userId);
    if (title !== null && !earned.has(title)) return 'lookLocked';
    if (emblem && (Object.keys(EMBLEM_PARTS) as EmblemPart[]).some((part) => !mayWear(part, emblem[part], earned, champion))) return 'lookLocked';
    this.#db
      .prepare('update users set emblem = ?, title = ? where id = ?')
      .run(emblem && [emblem.symbol, emblem.color, emblem.pattern, emblem.frame].join('.'), title, userId);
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

  /** Takes back what was earned in a game, and one more achievement the game may have counted for. */
  revoke(userId: string, game: string, also: AchievementId | null): void {
    this.#db.prepare('delete from achievements where user_id = ? and (game_id = ? or achievement = ?)').run(userId, game, also);
    this.#cache.delete(userId);
  }

  /** Forgets a player's look kept in memory, or everyone's, after something outside this class changed it. */
  refresh(userId?: string): void {
    if (userId === undefined) this.#cache.clear();
    else this.#cache.delete(userId);
  }
}
