// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  CHAT_LINES_MAX,
  toChatPhrase,
  type ModAction,
  type ModLogEntry,
  type ReportChatLine,
  type ReportReason,
  type ReportView,
  type UserRef,
} from '@ligungi/protocol';
import type { Db } from './db.ts';
import { randomId } from './ids.ts';
import type { Users } from './users.ts';

/** `suspended_until` of a permanent suspension: the last millisecond of year 9999. */
export const PERMANENT_SUSPENSION = 253402300799999;

/** Who appears as the moderator of actions taken with the server command, outside the site. */
export const SERVER_MODERATOR = 'server';

export interface Suspension {
  /** `null` for a permanent suspension. */
  readonly until: number | null;
  readonly reason: string;
}

interface ReportRow {
  id: string;
  reporter_id: string;
  reporter_name: string;
  target_id: string;
  target_name: string;
  game_id: string | null;
  game_rated: number | null;
  target_blurs: number | null;
  opponent_blurs: number | null;
  study_id: string | null;
  chapter_id: string | null;
  chapter_path: string | null;
  reason: ReportReason;
  details: string;
  chat: number;
  created_at: number;
  status: 'open' | 'closed';
  resolution: string | null;
  closed_by: string | null;
  closed_at: number | null;
}

interface LogRow {
  id: number;
  moderator_name: string;
  action: ModAction;
  target_name: string | null;
  game_id: string | null;
  details: string | null;
  created_at: number;
}

/** A report as it is stored: `ReportView` may leave out who made it. */
type StoredReport = ReportView & { readonly reporter: UserRef };

const toReport = (row: ReportRow, chat: readonly ReportChatLine[] | null): StoredReport => ({
  id: row.id,
  reporter: { id: row.reporter_id, name: row.reporter_name },
  target: { id: row.target_id, name: row.target_name },
  gameId: row.game_id,
  blurs: row.game_rated === 1 ? { target: row.target_blurs ?? 0, opponent: row.opponent_blurs ?? 0 } : null,
  studyId: row.study_id,
  chapterId: row.chapter_id,
  chapterPath: row.chapter_path,
  reason: row.reason,
  chat,
  details: row.details,
  createdAt: row.created_at,
  status: row.status,
  resolution: row.resolution,
  closedBy: row.closed_by,
  closedAt: row.closed_at,
});

const toEntry = (row: LogRow): ModLogEntry => ({
  id: row.id,
  moderator: row.moderator_name,
  action: row.action,
  target: row.target_name,
  gameId: row.game_id,
  details: row.details,
  createdAt: row.created_at,
});

// The page leaves of the reported player and of their opponent, from the color the reported player had in the game, as
// long as the game's signals are kept (see `GameSignals`); none when the reported player was not in the game.
const REPORT_SELECT = `select reports.*, reporter.username as reporter_name, target.username as target_name, game.rated as game_rated,
    target_signals.leaves as target_blurs, opponent_signals.leaves as opponent_blurs
  from reports join users reporter on reporter.id = reports.reporter_id join users target on target.id = reports.target_id
  left join games game on game.id = reports.game_id and reports.target_id in (game.white_user, game.black_user)
  left join game_signals target_signals on target_signals.game_id = reports.game_id
    and target_signals.color = case when game.white_user = reports.target_id then 'white' else 'black' end
  left join game_signals opponent_signals on opponent_signals.game_id = reports.game_id
    and opponent_signals.color = case when game.white_user = reports.target_id then 'black' else 'white' end`;

/**
 * Moderation records: who moderates, account suspensions, player reports and the log of every moderator action. The
 * consequences on sessions, games and the lobby are applied by the routes, which know those parts.
 */
export class Moderation {
  readonly #db: Db;
  readonly #now: () => number;

  constructor(db: Db, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  isModerator(userId: string | null): boolean {
    if (!userId) return false;
    const row = this.#db.prepare('select role from users where id = ?').get(userId) as { role: string } | undefined;
    return row?.role === 'moderator';
  }

  setModerator(userId: string, moderator: boolean): void {
    this.#db.prepare('update users set role = ? where id = ?').run(moderator ? 'moderator' : 'player', userId);
  }

  moderators(): string[] {
    const rows = this.#db.prepare(`select username from users where role = 'moderator' order by username_key`).all() as Array<{ username: string }>;
    return rows.map((row) => row.username);
  }

  /** The suspension in force, or `null` once it has ended (an ended one is simply ignored). */
  suspension(userId: string): Suspension | null {
    const row = this.#db.prepare('select suspended_until, suspension_reason from users where id = ?').get(userId) as
      { suspended_until: number | null; suspension_reason: string | null } | undefined;
    if (!row || row.suspended_until === null || row.suspended_until <= this.#now()) return null;
    return { until: row.suspended_until >= PERMANENT_SUSPENSION ? null : row.suspended_until, reason: row.suspension_reason ?? '' };
  }

  /** `days` null suspends for good. */
  suspend(userId: string, days: number | null, reason: string): Suspension {
    const until = days === null ? PERMANENT_SUSPENSION : this.#now() + days * 86_400_000;
    this.#db.prepare('update users set suspended_until = ?, suspension_reason = ? where id = ?').run(until, reason, userId);
    return { until: days === null ? null : until, reason };
  }

  unsuspend(userId: string): void {
    this.#db.prepare('update users set suspended_until = null, suspension_reason = null where id = ?').run(userId);
  }

  /** The chat taken away from a player, in force now, or `null`: the account itself goes on as usual. */
  chatSuspension(userId: string): Suspension | null {
    const row = this.#db.prepare('select chat_suspended_until, chat_suspension_reason from users where id = ?').get(userId) as
      { chat_suspended_until: number | null; chat_suspension_reason: string | null } | undefined;
    if (!row || row.chat_suspended_until === null || row.chat_suspended_until <= this.#now()) return null;
    return { until: row.chat_suspended_until >= PERMANENT_SUSPENSION ? null : row.chat_suspended_until, reason: row.chat_suspension_reason ?? '' };
  }

  /** `days` null takes the chat away for good. */
  suspendChat(userId: string, days: number | null, reason: string): void {
    const until = days === null ? PERMANENT_SUSPENSION : this.#now() + days * 86_400_000;
    this.#db.prepare('update users set chat_suspended_until = ?, chat_suspension_reason = ? where id = ?').run(until, reason, userId);
  }

  unsuspendChat(userId: string): void {
    this.#db.prepare('update users set chat_suspended_until = null, chat_suspension_reason = null where id = ?').run(userId);
  }

  /** The chat a report holds, only while it is open and only what was written before it. */
  #chatOf(row: ReportRow): readonly ReportChatLine[] | null {
    if (row.chat !== 1 || row.status !== 'open') return null;
    const lines = this.#db
      .prepare(
        `select users.username as author, chat_lines.text, chat_lines.phrase, chat_lines.created_at as at
         from chat_lines join users on users.id = chat_lines.user_id
         where chat_lines.game_id = ? and chat_lines.created_at <= ? order by chat_lines.id desc limit ?`,
      )
      .all(row.game_id, row.created_at, CHAT_LINES_MAX) as Array<{ author: string; text: string | null; phrase: string | null; at: number }>;
    return lines.reverse().map(({ author, text, phrase, at }) => ({ author, text, phrase: toChatPhrase(phrase), at }));
  }

  /**
   * A player reports another, or a study by another. One open report per reporter and target at a time, counting a
   * report about a study apart, so a study can be reported while a report about its author is still open.
   */
  report(
    reporterId: string,
    targetId: string,
    reason: ReportReason,
    details: string,
    gameId: string | null,
    studyId: string | null = null,
    chapter: { readonly id: string; readonly path: string } | null = null,
    chat = false,
  ): string | 'alreadyReported' {
    // One open report per reporter for the same player, study and chapter: another chapter of the same study is a new one.
    const open = this.#db
      .prepare(`select 1 from reports where reporter_id = ? and target_id = ? and study_id is ? and chapter_id is ? and status = 'open'`)
      .get(reporterId, targetId, studyId, chapter?.id ?? null);
    if (open) return 'alreadyReported';
    const id = randomId(10);
    this.#db
      .prepare(
        'insert into reports (id, reporter_id, target_id, game_id, study_id, chapter_id, chapter_path, reason, details, created_at, chat) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, reporterId, targetId, gameId, studyId, chapter?.id ?? null, chapter?.path ?? null, reason, details, this.#now(), chat ? 1 : 0);
    return id;
  }

  /**
   * The reports as a moderator reads them. The ones about themselves are for the others; with no other moderator they
   * are there without anything that says who made them.
   */
  reports(status: 'open' | 'closed', moderatorId: string, limit = 100): ReportView[] {
    const order = status === 'open' ? 'reports.created_at' : 'reports.closed_at desc';
    const rows = this.#db
      .prepare(`${REPORT_SELECT} where reports.status = ?1 and (?2 = '' or reports.target_id != ?2) order by ${order} limit ?3`)
      .all(status, this.hasOther(moderatorId) ? moderatorId : '', limit) as unknown as ReportRow[];
    return rows.map((row) => {
      const report = toReport(row, this.#chatOf(row));
      return report.target.id === moderatorId ? { ...report, reporter: null, gameId: null, blurs: null, chat: null } : report;
    });
  }

  /** Whether someone else could decide what this moderator is part of. */
  hasOther(moderatorId: string): boolean {
    return this.#db.prepare(`select 1 from users where role = 'moderator' and id != ? limit 1`).get(moderatorId) !== undefined;
  }

  reportById(id: string): StoredReport | undefined {
    const row = this.#db.prepare(`${REPORT_SELECT} where reports.id = ?`).get(id) as ReportRow | undefined;
    return row && toReport(row, this.#chatOf(row));
  }

  openReportsAbout(targetId: string): number {
    return (this.#db.prepare(`select count(*) as n from reports where target_id = ? and status = 'open'`).get(targetId) as { n: number }).n;
  }

  /** Closes an open report; `false`, changing nothing, when someone already had. */
  closeReport(id: string, moderatorName: string, resolution: string): boolean {
    return (
      this.#db
        .prepare(`update reports set status = 'closed', resolution = ?, closed_by = ?, closed_at = ? where id = ? and status = 'open'`)
        .run(resolution, moderatorName, this.#now(), id).changes > 0
    );
  }

  /** The reports a user made, for the data export: without the chats, which hold another player's words. */
  reportsBy(userId: string): ReportView[] {
    const rows = this.#db.prepare(`${REPORT_SELECT} where reports.reporter_id = ? order by reports.created_at`).all(userId) as unknown as ReportRow[];
    return rows.map((row) => toReport(row, null));
  }

  log(action: ModAction, moderatorName: string, target: { id: string; name: string } | null, details: string | null, gameId: string | null = null): void {
    this.#db
      .prepare('insert into mod_log (moderator_name, action, target_id, target_name, game_id, details, created_at) values (?, ?, ?, ?, ?, ?, ?)')
      .run(moderatorName, action, target?.id ?? null, target?.name ?? null, gameId, details, this.#now());
  }

  /** The latest log entries, all of them or about one user; with no limit (-1), every one kept. */
  entries(targetId: string | null = null, limit = 100): ModLogEntry[] {
    const rows = (targetId === null
      ? this.#db.prepare('select * from mod_log order by id desc limit ?').all(limit)
      : this.#db.prepare('select * from mod_log where target_id = ? order by id desc limit ?').all(targetId, limit)) as unknown as LogRow[];
    return rows.map(toEntry);
  }
}

/**
 * The server command that makes or unmakes moderators (`node src/cli.ts moderator add|remove <username>` or `list`).
 * There is no way to become one from the site. Returns what to print and the exit code.
 */
export const moderatorCommand = (moderation: Moderation, users: Users, args: readonly string[]): { readonly code: number; readonly output: string } => {
  const [subject, verb, name] = args;
  const usage = 'usage: moderator add <username> | moderator remove <username> | moderator list';
  if (subject !== 'moderator') return { code: 2, output: usage };
  if (verb === 'list') {
    const names = moderation.moderators();
    return { code: 0, output: names.length ? names.join('\n') : 'no moderators' };
  }
  if ((verb !== 'add' && verb !== 'remove') || !name) return { code: 2, output: usage };
  const user = users.findByName(name);
  if (!user) return { code: 1, output: `no user named ${name}` };
  const add = verb === 'add';
  if (moderation.isModerator(user.id) === add) return { code: 0, output: `${user.name} ${add ? 'already is' : 'is not'} a moderator` };
  moderation.setModerator(user.id, add);
  moderation.log(add ? 'grant' : 'revoke', SERVER_MODERATOR, { id: user.id, name: user.name }, null);
  return { code: 0, output: `${user.name} ${add ? 'is now' : 'is no longer'} a moderator` };
};
