// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { topOf } from '@ligungi/engine';
import {
  DAY_MS,
  FIRST_MATE_GAMES,
  FIRST_MATE_MOVES,
  GIFT_GOALS,
  HOLIDAY_ACHIEVEMENTS,
  HOLIDAY_GAME_MOVES,
  HOLIDAY_GAMES_A_DAY,
  HOLIDAY_GIFTS,
  HOLIDAYS,
  deletedRef,
  holidaysOpen,
  puzzleOpensAt,
  type AchievementId,
  type FirstMateReview,
  type HolidayGift,
  type HolidaysView,
} from '@ligungi/protocol';
import type { Db } from './db.ts';
import { replayRow, type GameRow } from './game-history.ts';
import type { PuzzleStore } from './puzzles.ts';
import type { Users } from './users.ts';

/**
 * The puzzle of each of the twelve days, from a mate in one to a mate in three: among the least tried of the collection,
 * none from a player's game. Only the server knows them, so the page cannot show one before its day.
 */
export const CHRISTMAS_PUZZLES = [
  '997a9045',
  'a043e755',
  '972ccffd',
  '701f000b',
  '7c264eb7',
  'f3d59645',
  '6a6765c5',
  '5240ee47',
  'd5c7c1a6',
  'd00b1a02',
  '53df003a',
  '52a0e250',
] as const;

/** The achievements of the holidays that come from games, taken back when a voided game leaves their task undone. */
const FROM_GAMES: readonly HolidayGift[] = ['festiveSpirit', 'snowman', 'christmasArena', 'firstSun', 'fireworks', 'yearOfTheSheep', 'allGifts'];

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

type CountedGame = Pick<GameRow, 'id' | 'mode' | 'winner' | 'ended_at' | 'white_user' | 'black_user'>;

/**
 * What players earn during the holidays. Every gift is worked out again from what is stored (games, Arenas, puzzles), so
 * it does not matter when a player or a deploy comes in: what was done since the holidays began counts.
 */
export class Holidays {
  readonly #db: Db;
  readonly #users: Users;
  readonly #puzzles: PuzzleStore;
  readonly #now: () => number;
  readonly #earned: (userId: string, id: AchievementId, game: string | null) => void;
  /** What each player had done once the holidays were over, when only a voided game still changes it. */
  readonly #final = new Map<string, Record<HolidayGift, number>>();
  /** The games already read again and found without the tower of the snowman. */
  readonly #towerless = new Set<string>();

  constructor(
    db: Db,
    users: Users,
    puzzles: PuzzleStore,
    { now, earned }: { readonly now: () => number; readonly earned: (userId: string, id: AchievementId, game: string | null) => void },
  ) {
    this.#db = db;
    this.#users = users;
    this.#puzzles = puzzles;
    this.#now = now;
    this.#earned = earned;
  }

  /**
   * Whether the site may dress up. Only what it shows depends on this: gifts go on being earned while it is off, so
   * nobody loses any.
   */
  get on(): boolean {
    const row = this.#db.prepare(`select value from site_settings where key = 'holidays'`).get() as { value: string } | undefined;
    return row?.value !== 'off';
  }

  turn(on: boolean): void {
    this.#db
      .prepare(`insert into site_settings (key, value) values ('holidays', ?) on conflict (key) do update set value = excluded.value`)
      .run(on ? 'on' : 'off');
  }

  /** The player's games that count: see `HOLIDAY_GAME_MOVES`. */
  #games(userId: string): CountedGame[] {
    return this.#db
      .prepare(
        `select id, mode, winner, ended_at, white_user, black_user from (
           select *, row_number() over (
             partition by iif(white_user = ?1, black_user, white_user), date(ended_at / 1000, 'unixepoch') order by ended_at, id
           ) as nth from games
           where status = 'ended' and voided = 0 and (white_user = ?1 or black_user = ?1) and white_user is not null and black_user is not null
             and white_user <> black_user and ended_at >= ?2 and ended_at < ?3 and board_moves >= ?4
         ) where nth <= ?5 order by ended_at`,
      )
      .all(userId, HOLIDAYS.from, HOLIDAYS.to, HOLIDAY_GAME_MOVES, HOLIDAY_GAMES_A_DAY) as unknown as CountedGame[];
  }

  /** Games counted in the Arena that starts on a day. */
  #arenaGames(userId: string, day: number): number {
    const { games } = this.#db
      .prepare(
        `select count(*) as games from arena_pairings join arenas on arenas.id = arena_pairings.arena_id
         where arenas.starts_at >= ?2 and arenas.starts_at < ?3 and arena_pairings.counted = 1
           and (arena_pairings.white_user = ?1 or arena_pairings.black_user = ?1)
           and game_id not in (select id from games where voided = 1)`,
      )
      .get(userId, day, day + DAY_MS) as { games: number };
    return games;
  }

  /** Whether the winner ended the game with a tower of three on the board, theirs on top. */
  #builtTower(id: string): boolean {
    if (this.#towerless.has(id)) return false;
    const built = this.#endedWithTower(id);
    if (!built) this.#towerless.add(id);
    return built;
  }

  #endedWithTower(id: string): boolean {
    const row = this.#db.prepare('select * from games where id = ?').get(id) as unknown as GameRow;
    try {
      const last = replayRow(row).positions.at(-1)!;
      return last.board.some((tower) => tower.length === 3 && topOf(tower)!.color === row.winner);
    } catch (error) {
      console.error(`could not read game ${id}`, error);
      return false;
    }
  }

  /** How many days of the holidays the player solved the puzzle of the day, that day. */
  #dailySolved(userId: string): number {
    const rows = this.#db
      .prepare(
        `select solved_at as at from holiday_puzzles where user_id = ?1 and kind = 'daily'
         union select solved_at from daily_puzzle_days where user_id = ?1 and solved_at >= ?2 and solved_at < ?3`,
      )
      .all(userId, HOLIDAYS.from, HOLIDAYS.to) as Array<{ at: number }>;
    return new Set(rows.map((row) => dayOf(row.at))).size;
  }

  /** The Christmas puzzles the player solved since each one opened. */
  #calendarSolved(userId: string): Set<string> {
    const rows = this.#db
      .prepare(
        `select puzzle_id, solved_at from holiday_puzzles where user_id = ?1 and kind = 'calendar'
         union select puzzle_id, created_at from puzzle_attempts where user_id = ?1 and win = 1 and created_at >= ?2 and created_at < ?3`,
      )
      .all(userId, HOLIDAYS.puzzlesFrom, HOLIDAYS.to) as Array<{ puzzle_id: string; solved_at: number }>;
    return new Set(
      rows.flatMap((row) => {
        const day = CHRISTMAS_PUZZLES.findIndex((id) => id === row.puzzle_id);
        return day >= 0 && row.solved_at >= puzzleOpensAt(day) ? [row.puzzle_id] : [];
      }),
    );
  }

  /** How far the player is in each gift, and the game that gave the ones that come from a single game. */
  #progress(userId: string, has: ReadonlySet<AchievementId>): { done: Record<HolidayGift, number>; games: Partial<Record<HolidayGift, string>> } {
    const games = this.#games(userId);
    const wins = games.filter((game) => game.winner === (game.white_user === userId ? 'white' : 'black'));
    const thisYear = (game: CountedGame): boolean => game.ended_at! >= HOLIDAYS.newYear;
    // Reading the moves of a game again is the costly part: only while the gift is missing, and only games that can have it.
    const tower = has.has('snowman') ? undefined : wins.find((game) => game.mode === 'advanced' && this.#builtTower(game.id));
    const firstWin = wins.find(thisYear);
    const firstGame = games.find(thisYear);
    const done: Record<HolidayGift, number> = {
      openedGift: has.has('openedGift') ? GIFT_GOALS.openedGift : this.#dailySolved(userId),
      festiveSpirit: games.length,
      snowman: has.has('snowman') || tower ? 1 : 0,
      christmasArena: this.#arenaGames(userId, HOLIDAYS.christmasArena),
      firstSun: firstWin ? 1 : 0,
      fireworks: this.#arenaGames(userId, HOLIDAYS.newYearArena),
      yearOfTheSheep: firstGame ? 1 : 0,
      allGifts: 0,
    };
    done.allGifts = HOLIDAY_GIFTS.filter((id) => id !== 'allGifts' && done[id] >= GIFT_GOALS[id]).length;
    return {
      done,
      games: {
        ...(tower ? { snowman: tower.id } : {}),
        ...(firstWin ? { firstSun: firstWin.id } : {}),
        ...(firstGame ? { yearOfTheSheep: firstGame.id } : {}),
      },
    };
  }

  #has(userId: string): Set<AchievementId> {
    return new Set(this.#users.looks.achievements(userId).map(({ id }) => id));
  }

  #grant(userId: string, id: AchievementId, game: string | null): void {
    if (this.#users.looks.grant(userId, id, this.#now(), game)) this.#earned(userId, id, game);
  }

  /** Gives the player what they have earned so far. */
  update(userId: string): Record<HolidayGift, number> {
    const has = this.#has(userId);
    const { done, games } = this.#progress(userId, has);
    if (this.#now() >= HOLIDAYS.to) this.#final.set(userId, done);
    if (this.#now() < HOLIDAYS.from) return done;
    for (const id of HOLIDAY_GIFTS) if (done[id] >= GIFT_GOALS[id] && !has.has(id)) this.#grant(userId, id, games[id] ?? null);
    if (!has.has('twelvePuzzles') && this.#calendarSolved(userId).size === HOLIDAYS.puzzles) this.#grant(userId, 'twelvePuzzles', null);
    for (const [id, day] of [
      ['christmasChampion', HOLIDAYS.christmasArena],
      ['newYearChampion', HOLIDAYS.newYearArena],
    ] as const) {
      const won = this.#db
        .prepare(
          `select 1 from trophies join arenas on arenas.id = trophies.arena_id
           where trophies.user_id = ? and trophies.kind = 'arenaChampion' and arenas.starts_at >= ? and arenas.starts_at < ?`,
        )
        .get(userId, day, day + DAY_MS);
      if (won && !has.has(id)) this.#grant(userId, id, null);
    }
    return done;
  }

  /** After an Arena ends: what its players earned in it. */
  arenaFinished(): void {
    const now = this.#now();
    if (now < HOLIDAYS.christmasArena || now >= HOLIDAYS.to) return;
    const players = this.#db
      .prepare(
        `select distinct user_id from arena_players join arenas on arenas.id = arena_players.arena_id
         where arena_players.user_id is not null and arenas.starts_at in (select max(starts_at) from arenas where status = 'finished')`,
      )
      .all() as Array<{ user_id: string }>;
    for (const { user_id } of players) this.update(user_id);
  }

  /** After a game ends. Outside the holidays it looks at nothing. */
  gameFinished(userIds: readonly (string | null)[]): void {
    if (!holidaysOpen(this.#now())) return;
    for (const userId of userIds) if (userId) this.update(userId);
  }

  /** After a game is voided, which `Achievements` already took its own achievements from: the gifts it no longer gives. */
  gameVoided(userIds: readonly (string | null)[]): void {
    for (const userId of userIds) {
      if (!userId) continue;
      this.#final.delete(userId);
      const has = this.#has(userId);
      const mine = FROM_GAMES.filter((id) => has.has(id));
      if (mine.length === 0 && !holidaysOpen(this.#now())) continue;
      const { done } = this.#progress(userId, has);
      for (const id of mine) if (done[id] < GIFT_GOALS[id]) this.#users.looks.take(userId, id);
      this.update(userId);
    }
  }

  /** A puzzle the player solved (`PuzzleStore.attempt` checked the moves), also when they had tried it before. */
  puzzleSolved(userId: string, id: string): void {
    const now = this.#now();
    if (!holidaysOpen(now)) return;
    const day = CHRISTMAS_PUZZLES.findIndex((puzzle) => puzzle === id);
    const kinds = [...(this.#puzzles.daily(dayOf(now)).id === id ? ['daily'] : []), ...(day >= 0 && now >= puzzleOpensAt(day) ? ['calendar'] : [])];
    if (kinds.length === 0) return;
    const insert = this.#db.prepare('insert or ignore into holiday_puzzles (user_id, kind, puzzle_id, solved_at) values (?, ?, ?, ?)');
    for (const kind of kinds) insert.run(userId, kind, id, now);
    this.update(userId);
  }

  view(userId: string | null): HolidaysView {
    const now = this.#now();
    const done = userId ? (this.#final.get(userId) ?? this.update(userId)) : null;
    const solved = userId ? this.#calendarSolved(userId) : new Set<string>();
    const has = userId ? this.#has(userId) : new Set<AchievementId>();
    const review = this.firstMate();
    return {
      open: holidaysOpen(now),
      gifts: HOLIDAY_GIFTS.map((id) => ({ id, done: has.has(id) ? GIFT_GOALS[id] : Math.min(done?.[id] ?? 0, GIFT_GOALS[id]), goal: GIFT_GOALS[id] })),
      puzzles: CHRISTMAS_PUZZLES.map((id, day) => {
        const opensAt = puzzleOpensAt(day);
        return { opensAt, id: now >= opensAt ? id : null, solved: solved.has(id) };
      }),
      firstMate: { player: review?.confirmed ? review.winner : null, pending: review !== null && !review.confirmed },
      earned: HOLIDAY_ACHIEVEMENTS.filter((id) => has.has(id)),
    };
  }

  /**
   * The first mate of 2027: the earliest one in a rated game with a clock, started and ended in the year, long enough and
   * between two players who were already around. A moderator looks at the game and confirms it (`confirmFirstMate`); if
   * it is voided instead, the next one comes up. Once given it is no longer searched for: the prize stays with who has it,
   * whatever happens to the other player's account.
   */
  firstMate(): FirstMateReview | null {
    if (this.#now() < HOLIDAYS.newYear) return null;
    return this.#givenFirstMate() ?? this.#nextFirstMate();
  }

  #givenFirstMate(): FirstMateReview | null {
    const row = this.#db
      .prepare(
        `select game.id, game.ended_at, game.board_moves, winner.id as winner_id, winner.username as winner_name, loser.id as loser_id, loser.username as loser_name
         from achievements prize join users winner on winner.id = prize.user_id join games game on game.id = prize.game_id
         left join users loser on loser.id = iif(game.winner = 'white', game.black_user, game.white_user)
         where prize.achievement = 'firstMate' order by prize.earned_at limit 1`,
      )
      .get() as
      | {
          id: string;
          ended_at: number;
          board_moves: number;
          winner_id: string;
          winner_name: string;
          loser_id: string | null;
          loser_name: string | null;
        }
      | undefined;
    if (!row) return null;
    return {
      game: row.id,
      winner: { id: row.winner_id, name: row.winner_name },
      loser: row.loser_id ? { id: row.loser_id, name: row.loser_name! } : deletedRef('first-mate'),
      at: row.ended_at,
      moves: row.board_moves,
      confirmed: true,
    };
  }

  #nextFirstMate(): FirstMateReview | null {
    const rows = this.#db
      .prepare(
        `select game.id, game.winner, game.ended_at, game.board_moves, game.white_user, white.username as white_name, game.black_user, black.username as black_name
         from games game join users white on white.id = game.white_user join users black on black.id = game.black_user
         where game.status = 'ended' and game.voided = 0 and game.rated = 1 and game.clock_initial is not null and game.reason = 'mate' and game.winner is not null
           and game.created_at >= ?1 and game.created_at < ?2 and game.ended_at < ?2 and game.board_moves >= ?3
           and white.created_at < ?4 and black.created_at < ?4
         order by game.ended_at, game.id`,
      )
      .all(HOLIDAYS.newYear, HOLIDAYS.to, FIRST_MATE_MOVES, HOLIDAYS.from) as Array<{
      id: string;
      winner: 'white' | 'black';
      ended_at: number;
      board_moves: number;
      white_user: string;
      white_name: string;
      black_user: string;
      black_name: string;
    }>;
    const known = new Map<string, boolean>();
    const seasoned = (userId: string): boolean => {
      if (!known.has(userId)) known.set(userId, this.#ratedBefore(userId) >= FIRST_MATE_GAMES);
      return known.get(userId)!;
    };
    const row = rows.find((game) => seasoned(game.white_user) && seasoned(game.black_user));
    if (!row) return null;
    const white = { id: row.white_user, name: row.white_name };
    const black = { id: row.black_user, name: row.black_name };
    const [winner, loser] = row.winner === 'white' ? [white, black] : [black, white];
    return { game: row.id, winner, loser, at: row.ended_at, moves: row.board_moves, confirmed: false };
  }

  /** The rated games the player finished before 2027. */
  #ratedBefore(userId: string): number {
    const { games } = this.#db
      .prepare(
        `select count(*) as games from games
         where (white_user = ?1 or black_user = ?1) and status = 'ended' and voided = 0 and rated = 1 and ended_at < ?2`,
      )
      .get(userId, HOLIDAYS.newYear) as { games: number };
    return games;
  }

  /** Gives the prize for `game`, if it is still the first mate; `false` otherwise. */
  confirmFirstMate(game: string): boolean {
    const review = this.firstMate();
    if (review?.game !== game) return false;
    this.#grant(review.winner.id, 'firstMate', game);
    return true;
  }
}
