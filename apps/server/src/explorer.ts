// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, parseMove, toFen, type Color } from '@ligungi/engine';
import { EXPLORER_MODES, type ExplorerBand, type ExplorerMode, type ExplorerStats, type ExplorerView } from '@ligungi/protocol';
import { attempt } from './attempt.ts';
import type { Db } from './db.ts';
import { inSlices } from './slices.ts';

const BAND_RANGES: Readonly<Record<ExplorerBand, readonly [number, number]>> = {
  all: [-Infinity, Infinity],
  below1400: [-Infinity, 1400],
  '1400to1700': [1400, 1700],
  from1700: [1700, Infinity],
};

/** Games left out of the statistics, see `DraftExplorer`. */
const COUNTED = `status = 'ended' and voided = 0 and free_draft = 0 and done_with_last = 0 and full_draft = 0 and after_draft = 'first'
  and partial_betrayal = 0 and first_player = 'white'`;

interface GameRow {
  mode: ExplorerMode;
  rated: number;
  moves: string;
  winner: Color | null;
  white_rating: number | null;
  black_rating: number | null;
}

/** What the statistics need of a game. */
interface GameFacts {
  readonly id: string;
  readonly rated: boolean;
  readonly winner: Color | null;
  readonly ratings: readonly number[];
}

/** For each draft position, the games that reached it by the move played next. */
type Positions = Map<string, Map<string, GameFacts[]>>;

interface Tally {
  games: number;
  white: number;
  draws: number;
  black: number;
  ratingSum: number;
  ratingCount: number;
}

const empty = (): Tally => ({ games: 0, white: 0, draws: 0, black: 0, ratingSum: 0, ratingCount: 0 });

const add = (tally: Tally, other: Tally): void => {
  for (const key of Object.keys(tally) as Array<keyof Tally>) tally[key] += other[key];
};

const view = (tally: Tally): ExplorerStats => ({
  games: tally.games,
  white: tally.white,
  draws: tally.draws,
  black: tally.black,
  rating: tally.ratingCount > 0 ? Math.round(tally.ratingSum / tally.ratingCount) : null,
});

const inBand = (game: GameFacts, band: ExplorerBand): boolean => {
  if (band === 'all') return true;
  // A band needs both players rated: an average with a guest would say little.
  if (game.ratings.length < 2) return false;
  const average = (game.ratings[0]! + game.ratings[1]!) / 2;
  const [low, high] = BAND_RANGES[band];
  return average >= low && average < high;
};

/**
 * Draft statistics from the finished games: for every draft position reached, how the games ended and which pieces
 * were placed next. Positions, not move orders, are counted, so drafts that reach the same setup add up. Voided games,
 * the free draft option (another rule for ending the draft) and games where Black moved first (from before White
 * always started, every one of their positions differs in the first player) are left out.
 *
 * The games are read once, in slices, and each one that ends later is added to them, so no request replays any.
 */
export class DraftExplorer {
  readonly #db: Db;
  readonly #now: () => number;
  readonly #positions = Object.fromEntries(EXPLORER_MODES.map((mode) => [mode, new Map()])) as Readonly<Record<ExplorerMode, Positions>>;
  readonly #voided = new Set<string>();
  #reading: Promise<void> | null = null;
  #updatedAt = 0;
  #closed = false;

  constructor(db: Db, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  /** Reads the games stored so far; done once, and every query waits for it. */
  prepare(): Promise<void> {
    this.#reading ??= this.#read().catch((error: unknown) => {
      // The next query tries again, from the start.
      for (const positions of Object.values(this.#positions)) positions.clear();
      this.#reading = null;
      throw error;
    });
    return this.#reading;
  }

  async #read(): Promise<void> {
    const rows = this.#db.prepare(`select id from games where ${COUNTED}`).all() as Array<{ id: string }>;
    await inSlices(
      rows,
      ({ id }) => attempt(`reading game ${id} for the draft explorer`, () => this.#add(id)),
      () => this.#closed,
    );
    this.#updatedAt = this.#now();
  }

  close(): void {
    this.#closed = true;
  }

  /** Adds a game that just ended. Before the first reading there is nothing to add it to: that one finds it stored. */
  gameEnded(id: string): void {
    if (!this.#reading) return;
    this.#add(id);
    this.#updatedAt = this.#now();
  }

  gameVoided(id: string): void {
    this.#voided.add(id);
  }

  #add(id: string): void {
    const row = this.#db.prepare(`select mode, rated, moves, winner, white_rating, black_rating from games where id = ? and ${COUNTED}`).get(id) as
      GameRow | undefined;
    const positions = row && this.#positions[row.mode];
    if (!positions) return;
    const ratings = [row.white_rating, row.black_rating].filter((rating): rating is number => rating !== null);
    const game: GameFacts = { id, rated: row.rated === 1, winner: row.winner, ratings };
    let position = initialPosition(row.mode);
    for (const text of row.moves ? row.moves.split(' ') : []) {
      if (position.phase !== 'draft') break;
      const move = parseMove(text);
      if (!move) break;
      const key = toFen(position);
      let next = positions.get(key);
      if (!next) positions.set(key, (next = new Map()));
      const games = next.get(text);
      if (games) games.push(game);
      else next.set(text, [game]);
      position = applyMove(position, move);
    }
  }

  #tally(games: readonly GameFacts[], band: ExplorerBand, rated: boolean): Tally {
    const tally = empty();
    for (const game of games) {
      if ((rated && !game.rated) || this.#voided.has(game.id) || !inBand(game, band)) continue;
      tally.games++;
      if (game.winner === 'white') tally.white++;
      else if (game.winner === 'black') tally.black++;
      else tally.draws++;
      for (const rating of game.ratings) {
        tally.ratingSum += rating;
        tally.ratingCount++;
      }
    }
    return tally;
  }

  async query(mode: ExplorerMode, band: ExplorerBand, rated: boolean, fen: string | null): Promise<ExplorerView> {
    await this.prepare();
    const key = fen ?? toFen(initialPosition(mode));
    const total = empty();
    const moves: ExplorerView['moves'][number][] = [];
    for (const [move, games] of this.#positions[mode].get(key) ?? []) {
      const tally = this.#tally(games, band, rated);
      if (tally.games === 0) continue;
      add(total, tally);
      moves.push({ move, ...view(tally) });
    }
    moves.sort((a, b) => b.games - a.games || a.move.localeCompare(b.move));
    return { fen: key, total: view(total), moves, updatedAt: this.#updatedAt };
  }
}
