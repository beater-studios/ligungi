// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, opposite, type Color, type Game, type Outcome } from '@ligungi/engine';
import { GIANT_RATING_GAP, rankOf, UNSTOPPABLE_WINS, type AchievementId } from '@ligungi/protocol';
import type { Db } from './db.ts';
import type { Games } from './games.ts';
import { replayRow, rowOutcome, seatFrom } from './game-history.ts';
import type { GameRoom, Seat } from './room.ts';
import type { Users } from './users.ts';

/** The trophies that are achievements too, under the same name. */
const TROPHIES = ['arenaChampion', 'arenaSecond', 'arenaThird', 'seasonChampion'] as const;

/** What the winner did in a finished game, from its moves. */
export const winningFeats = ({ moves, positions }: Pick<Game, 'moves' | 'positions'>, outcome: Outcome | null): AchievementId[] => {
  if (!outcome?.winner) return [];
  const feats: AchievementId[] = [];
  if (moves.some((move, i) => move.kind !== 'done' && move.betray?.length && positions[i]!.turn === outcome.winner)) feats.push('traitor');
  const last = moves[moves.length - 1];
  if (outcome.reason === 'mate' && last && last.kind !== 'done') {
    const role = last.kind === 'drop' ? last.role : positions[moves.length - 1]!.board[last.from]!.at(-1)?.role;
    if (role === 'spy') feats.push('shadow');
  }
  return feats;
};

/** A finished rated game, whether just played or read from the database. */
interface FinishedGame {
  readonly id: string;
  readonly at: number;
  readonly seats: Readonly<Record<Color, Pick<Seat, 'rating' | 'provisional'>>>;
  readonly outcome: Outcome | null;
  readonly read: () => Pick<Game, 'moves' | 'positions'>;
}

export interface AchievementsOptions {
  readonly now: () => number;
  readonly earned: (userId: string, id: AchievementId, game: string | null) => void;
}

/**
 * Gives players their achievements. Only rated games between two accounts count, so they cannot be had against a guest or
 * in a casual game set up for it. Everything comes from what is already stored (games, ratings, Arenas), so `scan` gives
 * a player what they earned before achievements existed.
 */
export class Achievements {
  readonly #db: Db;
  readonly #games: Games;
  readonly #users: Users;
  readonly #options: AchievementsOptions;

  constructor(db: Db, games: Games, users: Users, options: AchievementsOptions) {
    this.#db = db;
    this.#games = games;
    this.#users = users;
    this.#options = options;
  }

  #grant(userId: string, id: AchievementId, at: number, game: string | null, quiet: boolean): void {
    if (this.#users.looks.grant(userId, id, at, game) && !quiet) this.#options.earned(userId, id, game);
  }

  /** After a game ends, once its ratings and its Arena points are in. */
  gameFinished(room: GameRoom): void {
    const { white, black } = room.seats;
    if (!room.rated || room.status !== 'ended' || room.voided || !white.userId || !black.userId) return;
    const at = room.endedAt ?? this.#options.now();
    for (const color of ['white', 'black'] as const) {
      const userId = room.seats[color].userId!;
      this.#fromGame(userId, color, { id: room.id, at, seats: room.seats, outcome: room.outcome, read: () => room.game }, false);
      this.#fromRatings(userId, at, room.id, false);
      if (room.arena) this.#fromStreaks(userId, room.arena, false);
    }
  }

  /** `read`: the game's moves, asked for only when it was won. */
  #fromGame(userId: string, color: Color, game: FinishedGame, quiet: boolean): void {
    if (game.outcome?.winner !== color) return;
    for (const feat of winningFeats(game.read(), game.outcome)) this.#grant(userId, feat, game.at, game.id, quiet);
    const [own, other] = [game.seats[color], game.seats[opposite(color)]];
    const established = !own.provisional && !other.provisional && own.rating !== null && other.rating !== null;
    if (established && other.rating! - own.rating! >= GIANT_RATING_GAP) this.#grant(userId, 'giantSlayer', game.at, game.id, quiet);
  }

  #fromRating(userId: string, rating: number, at: number, game: string | null, quiet: boolean): void {
    this.#grant(userId, 'steady', at, game, quiet);
    if (rankOf(rating).kind === 'dan') this.#grant(userId, 'dragon', at, game, quiet);
  }

  #fromRatings(userId: string, at: number, game: string | null, quiet: boolean): void {
    const ratings = this.#users.ratings(userId);
    for (const mode of MODES) {
      const { games, provisional, rating } = ratings[mode];
      if (games > 0 && !provisional) this.#fromRating(userId, rating, at, game, quiet);
    }
  }

  #fromStreaks(userId: string, arenaId: string | null, quiet: boolean): void {
    const rows = this.#db
      .prepare(
        `select arena_id, game_id, ended_at, (winner = 'white' and white_user = ?1) or (winner = 'black' and black_user = ?1) as won
         from arena_pairings where counted = 1 and (white_user = ?1 or black_user = ?1) and (?2 is null or arena_id = ?2)
           and game_id not in (select id from games where voided = 1) order by arena_id, ended_at`,
      )
      .all(userId, arenaId) as unknown as Array<{ arena_id: string; game_id: string; ended_at: number; won: number | null }>;
    let wins = 0;
    let arena: string | null = null;
    for (const row of rows) {
      if (row.arena_id !== arena) wins = 0;
      arena = row.arena_id;
      wins = row.won ? wins + 1 : 0;
      if (wins === UNSTOPPABLE_WINS) this.#grant(userId, 'unstoppable', row.ended_at, row.game_id, quiet);
    }
  }

  #fromTrophies(userId: string, quiet: boolean): void {
    const rows = this.#db.prepare('select kind, created_at from trophies where user_id = ? order by created_at').all(userId) as Array<{
      kind: string;
      created_at: number;
    }>;
    for (const { kind, created_at } of rows) {
      const trophy = TROPHIES.find((value) => value === kind);
      if (trophy) this.#grant(userId, trophy, created_at, null, quiet);
    }
  }

  /** After an Arena or a season ends: its trophies, and the gold color passing to its champion. */
  trophiesGiven(): void {
    this.#users.looks.refresh();
    const missing = this.#db
      .prepare(
        `select distinct user_id from trophies where kind != 'arenaTop'
         and not exists (select 1 from achievements where achievements.user_id = trophies.user_id and achievement = trophies.kind)`,
      )
      .all() as Array<{ user_id: string }>;
    for (const { user_id } of missing) this.#fromTrophies(user_id, false);
  }

  /** After a game is voided: what its players earned in it goes, and any run of Arena wins it was part of, unless other games give it. */
  gameVoided(room: GameRoom): void {
    const inArena = this.#db.prepare('select 1 from arena_pairings where game_id = ?').get(room.id) !== undefined;
    for (const { userId } of Object.values(room.seats)) {
      if (!userId) continue;
      this.#users.looks.revoke(userId, room.id, inArena ? 'unstoppable' : null);
      this.scan(userId, true);
    }
  }

  /** Everything the player's stored games and Arenas give, oldest first. */
  scan(userId: string, quiet = false): void {
    for (const row of this.#games.history.ratedGames(userId)) {
      const color = row.white_user === userId ? 'white' : 'black';
      const seats = { white: seatFrom(row, 'white'), black: seatFrom(row, 'black') };
      const { rating, provisional } = seats[color];
      if (rating !== null && !provisional) this.#fromRating(userId, rating, row.created_at, null, quiet);
      // Only a mate or a betrayal (`^` in the notation) needs the moves read again. A game that cannot be read is skipped.
      const telling = row.reason === 'mate' || row.moves.includes('^');
      const read = () => (telling ? replayRow(row) : { moves: [], positions: [] });
      try {
        this.#fromGame(userId, color, { id: row.id, at: row.ended_at ?? row.created_at, seats, outcome: rowOutcome(row), read }, quiet);
      } catch (error) {
        console.error(`could not read game ${row.id}`, error);
      }
    }
    this.#fromRatings(userId, this.#options.now(), null, quiet);
    this.#fromStreaks(userId, null, quiet);
    this.#fromTrophies(userId, quiet);
  }

  /** Accounts from before achievements existed get theirs once, when the server starts. */
  catchUp(): void {
    const users = this.#db.prepare('select id from users where achievements_checked = 0').all() as Array<{ id: string }>;
    const done = this.#db.prepare('update users set achievements_checked = 1 where id = ?');
    for (const { id } of users) {
      this.scan(id);
      done.run(id);
    }
  }
}
