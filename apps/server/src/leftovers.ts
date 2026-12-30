// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, SCHEDULE } from '@ligungi/protocol';
import { attempt } from './attempt.ts';
import type { Db } from './db.ts';

/** How long an aborted game can still be opened. */
const ABORTED_GAME_DAYS = 30;
/** How long a guest's race runs as a ghost in later ones. */
const GUEST_RACE_DAYS = 90;
/** How long the time a puzzle was opened waits for its first try. */
const PUZZLE_OPENING_DAYS = 30;

/** Deletes the rows nothing needs any more, which would otherwise stay for good. */
export const sweepLeftovers = (db: Db, now: number): void => {
  // The ones something still points to stay: a tournament's round, a scheduled game, a bookmark, a report, a message.
  attempt('aborted game sweep', () =>
    db
      .prepare(
        `delete from games where status = 'aborted' and ended_at < ? and arena_id is null and swiss_id is null
           and id not in (select game_id from scheduled_games where game_id is not null)
           and id not in (select game_id from game_bookmarks)
           and id not in (select game_id from reports where game_id is not null)
           and id not in (select game_id from chat_lines)
           and id not in (select rematch_id from games where rematch_id is not null)`,
      )
      .run(now - ABORTED_GAME_DAYS * DAY_MS),
  );
  attempt('race sweep', () => {
    db.prepare('delete from race_results where user_id is null and created_at < ?').run(now - GUEST_RACE_DAYS * DAY_MS);
    db.exec('delete from race_sets where id not in (select set_id from race_results)');
  });
  attempt('puzzle opening sweep', () => db.prepare('delete from puzzle_openings where opened_at < ?').run(now - PUZZLE_OPENING_DAYS * DAY_MS));
  // Attendance counts from its own table; a game that was played keeps its row, for the year in review.
  attempt('scheduled game sweep', () =>
    db.prepare(`delete from scheduled_games where status in ('canceled', 'missed') and starts_at < ?`).run(now - SCHEDULE.noShowDays * DAY_MS),
  );
};
