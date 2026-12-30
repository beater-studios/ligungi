// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CONTRIBUTION_AREAS, type ContributionArea } from '@ligungi/protocol';
import type { Db } from './db.ts';
import type { Users } from './users.ts';

/** What each player helped build the site with, as their profile shows it. A thank you: it gives no power or advantage. */
export class Contributors {
  readonly #db: Db;
  readonly #now: () => number;

  constructor(db: Db, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  /** In the order of `CONTRIBUTION_AREAS`, whichever was given first. */
  areas(userId: string): ContributionArea[] {
    const given = new Set(this.exportFor(userId).map(({ area }) => area));
    return CONTRIBUTION_AREAS.filter((area) => given.has(area));
  }

  /** False when nothing changed: the player already had the area, or did not have it. */
  set(userId: string, area: ContributionArea, given: boolean): boolean {
    const { changes } = given
      ? this.#db.prepare('insert into contributions (user_id, area, at) values (?, ?, ?) on conflict do nothing').run(userId, area, this.#now())
      : this.#db.prepare('delete from contributions where user_id = ? and area = ?').run(userId, area);
    return changes > 0;
  }

  list(): { readonly name: string; readonly areas: readonly ContributionArea[] }[] {
    const rows = this.#db.prepare('select id, username from users where id in (select user_id from contributions) order by username_key').all() as unknown as {
      id: string;
      username: string;
    }[];
    return rows.map(({ id, username }) => ({ name: username, areas: this.areas(id) }));
  }

  exportFor(userId: string): { readonly area: ContributionArea; readonly at: number }[] {
    return this.#db.prepare('select area, at from contributions where user_id = ? order by at, area').all(userId) as unknown as {
      area: ContributionArea;
      at: number;
    }[];
  }
}

/**
 * The server command that gives or takes back the contributor mark (`node src/cli.ts contributor add|remove <username>
 * <area>` or `list`). There is no way to get it from the site. Returns what to print and the exit code.
 */
export const contributorCommand = (users: Users, args: readonly string[]): { readonly code: number; readonly output: string } => {
  const [, verb, name, areaName] = args;
  const areas = CONTRIBUTION_AREAS.join('|');
  const usage = `usage: contributor add <username> <${areas}> | contributor remove <username> <${areas}> | contributor list`;
  if (verb === 'list') {
    const all = users.contributors.list();
    return { code: 0, output: all.length ? all.map((one) => `${one.name}: ${one.areas.join(', ')}`).join('\n') : 'no contributors' };
  }
  const area = CONTRIBUTION_AREAS.find((value) => value === areaName);
  if ((verb !== 'add' && verb !== 'remove') || !name || !area) return { code: 2, output: usage };
  const user = users.findByName(name);
  if (!user) return { code: 1, output: `no user named ${name}` };
  const add = verb === 'add';
  if (!users.contributors.set(user.id, area, add)) return { code: 0, output: `${user.name} ${add ? 'already has' : 'does not have'} the mark for ${area}` };
  return { code: 0, output: `${user.name} ${add ? 'now has' : 'no longer has'} the mark for ${area}` };
};
