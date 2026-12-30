// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityEvent } from '@ligungi/protocol';
import { transaction, type Db } from './db.ts';

/** A player's lesson and practice progress, kept on the account. */
export class Training {
  readonly #db: Db;
  readonly #now: () => number;

  constructor(db: Db, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  /** The best stars the player earned in each lesson exercise they finished. */
  lessonProgress(userId: string): Record<string, number> {
    const rows = this.#db.prepare('select exercise_id, stars from lesson_progress where user_id = ?').all(userId) as Array<{
      exercise_id: string;
      stars: number;
    }>;
    return Object.fromEntries(rows.map((row) => [row.exercise_id, row.stars]));
  }

  /** The latest `limit` lessons and practice positions improved since a moment, for the player's own activity. */
  trainingSince(userId: string, since: number, limit: number): ActivityEvent[] {
    const latest = 'where user_id = ? and updated_at >= ? order by updated_at desc limit ?';
    const lessons = this.#db.prepare(`select stars, updated_at as at from lesson_progress ${latest}`).all(userId, since, limit) as Array<{
      stars: number;
      at: number;
    }>;
    const practice = this.#db.prepare(`select updated_at as at from practice_progress ${latest}`).all(userId, since, limit) as Array<{
      at: number;
    }>;
    return [
      ...lessons.map((row): ActivityEvent => ({ kind: 'lesson', at: row.at, stars: row.stars })),
      ...practice.map((row): ActivityEvent => ({ kind: 'practice', at: row.at })),
    ];
  }

  /** Records lesson results, keeping the best stars of each exercise and when they were earned. */
  saveLessonProgress(userId: string, results: Readonly<Record<string, number>>): void {
    const upsert = this.#db.prepare(
      `insert into lesson_progress (user_id, exercise_id, stars, updated_at) values (?, ?, ?, ?)
       on conflict (user_id, exercise_id) do update set stars = excluded.stars, updated_at = excluded.updated_at where excluded.stars > stars`,
    );
    const now = this.#now();
    transaction(this.#db, () => {
      for (const [id, stars] of Object.entries(results)) upsert.run(userId, id, stars, now);
    });
  }

  /** The practice positions the player finished, with the fewest moves they needed for each. */
  practiceProgress(userId: string): Record<string, number> {
    const rows = this.#db.prepare('select position_id, moves from practice_progress where user_id = ?').all(userId) as Array<{
      position_id: string;
      moves: number;
    }>;
    return Object.fromEntries(rows.map((row) => [row.position_id, row.moves]));
  }

  /** Records finished practice positions, keeping the fewest moves of each and when they were played. */
  savePracticeProgress(userId: string, results: Readonly<Record<string, number>>): void {
    const upsert = this.#db.prepare(
      `insert into practice_progress (user_id, position_id, moves, updated_at) values (?, ?, ?, ?)
       on conflict (user_id, position_id) do update set moves = excluded.moves, updated_at = excluded.updated_at where excluded.moves < moves`,
    );
    const now = this.#now();
    transaction(this.#db, () => {
      for (const [id, moves] of Object.entries(results)) upsert.run(userId, id, moves, now);
    });
  }
}
