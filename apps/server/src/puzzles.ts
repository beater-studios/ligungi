// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';
import {
  type ActivityEvent,
  DAY_MS,
  PUZZLE_RANKING_DAYS,
  PUZZLE_RANKING_TOP,
  PUZZLE_RUN_KINDS,
  toCountry,
  PUZZLE_RUN_RECENT_MS,
  type PuzzleRun,
  type PuzzleRunKind,
  type PuzzleRunsView,
  DAILY_PUZZLE_WEEK,
  dailyStreak,
  dailyWeek,
  type DailyPuzzle,
  type DailyPuzzleDays,
  type FastSolver,
  type PlayerPuzzle,
  type PuzzleAttemptResult,
  type PuzzleDashboard,
  type PuzzleRankingRow,
  type PuzzleRankingView,
  type PuzzleOpinion,
  type PuzzleRatingView,
  type PuzzleVote,
  type PuzzleView,
} from '@ligungi/protocol';
import { puzzleInfo, solvesPuzzle, type Puzzle, type PuzzleInfo, type PuzzleTheme } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import { transaction, type Db } from './db.ts';
import { HttpError } from './http.ts';
import { PERMANENT_SUSPENSION } from './moderation.ts';
import { DEFAULT_RATING, PROVISIONAL_DEVIATION, updateRating, type Rating } from './glicko.ts';

/** How sure the rating of a puzzle nobody tried yet is: less than a new player's, since its start comes from its length. */
const PUZZLE_DEVIATION = 200;
/** The next puzzle is drawn among this many of the closest to the player's rating, so the order is not always the same. */
const NEXT_POOL = 12;
/** Puzzles of the day are taken among the ones starting in this range: neither trivial nor discouraging. */
const DAILY_RANGE = [1000, 1700] as const;
/**
 * The difficulty curve of a timed run: the target rating of its first puzzle, how much it rises per puzzle, and how
 * many puzzles the run holds. Each puzzle is drawn among the `RUN_POOL` closest to the target that the run has not used.
 */
const RUN_CURVES: Readonly<Record<PuzzleRunKind | 'racer', { readonly start: number; readonly step: number; readonly count: number }>> = {
  streak: { start: 1000, step: 20, count: PUZZLES.length },
  storm: { start: 1000, step: 10, count: 150 },
  // 90 seconds: more puzzles than anyone solves, rising faster than Storm's.
  racer: { start: 1000, step: 12, count: 80 },
};
const RUN_POOL = 6;
/** How long the other players' part of the ranking is kept: adding up everyone's tries for each visit would hold the games. */
const RANKING_CACHE_MS = 60_000;
/** Streak and Storm runs kept per player, kind and day (UTC). */
const RUNS_A_DAY = 500;

/**
 * The least time a person needs to solve a puzzle from the moment it opens: the first move, then each of the others,
 * which the page only takes after the opponent's reply. Faster than this, the try is left out of the ratings.
 */
const FIRST_MOVE_MS = 800;
const NEXT_MOVE_MS = 600;
/**
 * A puzzle this far below an established rating is solved about 19 times in 20, so it says next to nothing about the
 * player: neither a win nor a loss moves their rating. Leaving out only the wins would sink whoever slips now and then.
 */
const EASY_GAP = 400;
/** How many of the least liked puzzles the moderators see. */
const DISLIKED_SHOWN = 30;
/** Solving this many puzzles within this time, the easy ones for the player (`EASY_GAP`) left out, is shown to the moderators. */
const BURST = { solved: 10, withinMs: 60_000 } as const;

export interface PuzzleEntry {
  readonly puzzle: Puzzle;
  readonly info: PuzzleInfo;
}

const PUZZLE_BY_ID: ReadonlyMap<string, PuzzleEntry> = new Map(PUZZLES.map((puzzle) => [puzzle.id, { puzzle, info: puzzleInfo(puzzle) }]));

/** The puzzles that come from a game on ligungi, by game. */
const PUZZLES_BY_GAME = new Map<string, PuzzleEntry[]>();
for (const entry of PUZZLE_BY_ID.values()) {
  const game = entry.puzzle.source?.game;
  if (game) PUZZLES_BY_GAME.set(game, [...(PUZZLES_BY_GAME.get(game) ?? []), entry]);
}

export const isPuzzle = (id: string): boolean => PUZZLE_BY_ID.has(id);

/** A puzzle and what it is, by id. */
export const puzzleEntry = (id: string): PuzzleEntry | undefined => PUZZLE_BY_ID.get(id);

/** No run can solve more puzzles than there are. */
export const PUZZLE_COUNT = PUZZLES.length;

interface ContenderRow {
  id: string;
  username: string;
  country: string | null;
  joined: number | null;
  rating: number;
  deviation: number;
  solved: number;
  tries: number;
  recent_solved: number;
  recent_tries: number;
}

/** A player as the puzzle ranking weighs them: over every counted try, and over the recent ones. */
interface Contender {
  readonly id: string;
  readonly joined: boolean;
  readonly player: Pick<PuzzleRankingRow, 'user' | 'country'>;
  readonly rating: number;
  readonly provisional: boolean;
  readonly all: { readonly solved: number; readonly tries: number };
  readonly recent: { readonly solved: number; readonly tries: number };
}

const byName = (a: Contender, b: Contender): number => a.player.user.name.toLowerCase().localeCompare(b.player.user.name.toLowerCase());

/** The place of `you`, on the ranking or not, among the players on it. */
const placeAmong = (list: readonly Contender[], you: Contender, figure: (one: Contender) => number): number =>
  1 + list.filter((one) => one.joined && one.id !== you.id && figure(one) > figure(you)).length;

interface StoredRating extends Rating {
  readonly games: number;
}

const ratingView = (rating: StoredRating): PuzzleRatingView => ({
  rating: Math.round(rating.rating),
  provisional: rating.deviation > PROVISIONAL_DEVIATION,
  games: rating.games,
});

/** The puzzles the puzzle of the day is drawn from, in a fixed order. */
const DAILY_POOL = [...PUZZLE_BY_ID.values()]
  .filter(({ info }) => info.startRating >= DAILY_RANGE[0] && info.startRating <= DAILY_RANGE[1])
  .sort((a, b) => a.puzzle.id.localeCompare(b.puzzle.id));

/** The puzzle of a day without what depends on who asks or on its tries. */
export type DailyBase = Omit<DailyPuzzle, 'rating' | 'plays' | 'mine'>;

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** A stable number from a text, to pick the puzzle of a day. */
const hash = (text: string): number => {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619) >>> 0;
  return value;
};

/**
 * Puzzle ratings and tries. Each player has a puzzle rating apart from the game ratings, and each puzzle has its own,
 * starting from its length and kind: a try is a game between the two, scored with Glicko-2. Only the first try at a
 * puzzle counts.
 */
export class PuzzleStore {
  readonly #db: Db;
  readonly #now: () => number;
  readonly #random: () => number;
  /** The puzzle of the latest day asked for while it was today. */
  #drawn: { readonly day: string; readonly entry: PuzzleEntry } | null = null;
  /** The players on the ranking, as last read. */
  #joined: { readonly at: number; readonly players: readonly Contender[] } | null = null;

  constructor(db: Db, now: () => number, random: () => number = Math.random) {
    this.#db = db;
    this.#now = now;
    this.#random = random;
  }

  rating(userId: string): StoredRating {
    const row = this.#db.prepare('select rating, deviation, volatility, games from puzzle_ratings where user_id = ?').get(userId) as StoredRating | undefined;
    return row ?? { ...DEFAULT_RATING, games: 0 };
  }

  /** The player's puzzle rating as shown: rounded, with whether it is still provisional. */
  ratingView(userId: string): PuzzleRatingView {
    return ratingView(this.rating(userId));
  }

  #puzzleRating(id: string): StoredRating & { readonly wins: number } {
    const row = this.#db.prepare('select rating, deviation, volatility, plays as games, wins from puzzle_stats where puzzle_id = ?').get(id) as
      (StoredRating & { wins: number }) | undefined;
    return row ?? { rating: PUZZLE_BY_ID.get(id)!.info.startRating, deviation: PUZZLE_DEVIATION, volatility: DEFAULT_RATING.volatility, games: 0, wins: 0 };
  }

  #attempt(userId: string, id: string): { win: boolean } | null {
    const row = this.#db.prepare('select win from puzzle_attempts where user_id = ? and puzzle_id = ?').get(userId, id) as { win: number } | undefined;
    return row ? { win: row.win === 1 } : null;
  }

  #vote(userId: string, id: string): PuzzleVote | null {
    const row = this.#db.prepare('select liked from puzzle_votes where user_id = ? and puzzle_id = ?').get(userId, id) as { liked: number } | undefined;
    return row ? (row.liked === 1 ? 'up' : 'down') : null;
  }

  /** Keeps what the player thought of a puzzle they tried, or takes it back with `null`. */
  setVote(userId: string, id: string, vote: PuzzleVote | null): void {
    if (!this.#attempt(userId, id)) throw new HttpError('puzzleNotTried');
    if (vote === null) this.#db.prepare('delete from puzzle_votes where user_id = ? and puzzle_id = ?').run(userId, id);
    else
      this.#db
        .prepare(
          `insert into puzzle_votes (user_id, puzzle_id, liked, voted_at) values (?, ?, ?, ?)
           on conflict (user_id, puzzle_id) do update set liked = excluded.liked, voted_at = excluded.voted_at`,
        )
        .run(userId, id, vote === 'up' ? 1 : 0, this.#now());
  }

  /** The puzzles a player solved for the holidays, for their data copy. */
  holidaySolves(userId: string): Array<{ puzzle: string; kind: string; at: number }> {
    return this.#db
      .prepare('select puzzle_id as puzzle, kind, solved_at as at from holiday_puzzles where user_id = ? order by solved_at')
      .all(userId) as unknown as Array<{ puzzle: string; kind: string; at: number }>;
  }

  /** Every vote of a player, for their data copy. */
  votes(userId: string): Array<{ puzzle: string; vote: PuzzleVote; at: number }> {
    const rows = this.#db.prepare('select puzzle_id, liked, voted_at from puzzle_votes where user_id = ? order by voted_at').all(userId) as Array<{
      puzzle_id: string;
      liked: number;
      voted_at: number;
    }>;
    return rows.map((row) => ({ puzzle: row.puzzle_id, vote: row.liked === 1 ? 'up' : 'down', at: row.voted_at }));
  }

  /** The puzzles someone did not like, the least liked first. Nothing is hidden on its own: a moderator looks at them. */
  disliked(): PuzzleOpinion[] {
    const rows = this.#db
      .prepare(
        `select puzzle_id as id, sum(liked) as up, sum(1 - liked) as down from puzzle_votes
         group by puzzle_id having down > 0 order by up - down, down desc, puzzle_id limit ?`,
      )
      .all(DISLIKED_SHOWN) as unknown as PuzzleOpinion[];
    return rows.filter(({ id }) => isPuzzle(id)).map(({ id, up, down }) => ({ id, up, down }));
  }

  /** Keeps when the player first opened a puzzle they have not tried yet. */
  #open(userId: string, id: string): void {
    this.#db.prepare('insert or ignore into puzzle_openings (user_id, puzzle_id, opened_at) values (?, ?, ?)').run(userId, id, this.#now());
  }

  #close(userId: string, id: string): void {
    this.#db.prepare('delete from puzzle_openings where user_id = ? and puzzle_id = ?').run(userId, id);
  }

  /** The puzzles a player opened and has not tried yet, for their data copy. */
  openings(userId: string): Array<{ puzzle: string; at: number }> {
    return this.#db
      .prepare('select puzzle_id as puzzle, opened_at as at from puzzle_openings where user_id = ? order by opened_at')
      .all(userId) as unknown as Array<{
      puzzle: string;
      at: number;
    }>;
  }

  /** Whether the player had the puzzle open, and for as long as solving it takes when they did (`moves`, else `null`). */
  #timed(userId: string, id: string, moves: number | null): boolean {
    const row = this.#db.prepare('select opened_at from puzzle_openings where user_id = ? and puzzle_id = ?').get(userId, id) as
      { opened_at: number } | undefined;
    if (!row) return false;
    return moves === null || this.#now() - row.opened_at >= FIRST_MOVE_MS + (moves - 1) * NEXT_MOVE_MS;
  }

  view(id: string, userId: string | null): PuzzleView {
    const stats = this.#puzzleRating(id);
    const attempt = userId ? this.#attempt(userId, id) : null;
    if (userId && !attempt) this.#open(userId, id);
    const today = dayOf(this.#now());
    return {
      id,
      rating: Math.round(stats.rating),
      plays: stats.games,
      attempt,
      vote: userId ? this.#vote(userId, id) : null,
      daily: this.daily(today).id === id ? today : null,
    };
  }

  /** The puzzles made from a player's games, the ones of their latest games first. */
  fromGamesOf(userId: string, viewerId: string | null): PlayerPuzzle[] {
    const games = this.#db
      .prepare(
        `select id, white_user from games where (white_user = ?1 or black_user = ?1) and id in (select value from json_each(?2))
         order by ended_at desc, id`,
      )
      .all(userId, JSON.stringify([...PUZZLES_BY_GAME.keys()])) as Array<{ id: string; white_user: string | null }>;
    const solved = new Set(viewerId && games.length > 0 ? this.solved(viewerId) : []);
    return games.flatMap((game) =>
      PUZZLES_BY_GAME.get(game.id)!.map(({ puzzle: { id }, info }) => ({
        id,
        mode: info.mode,
        color: info.color,
        kind: info.kind,
        moves: info.moves,
        rating: Math.round(this.#puzzleRating(id).rating),
        ownSide: info.color === (game.white_user === userId ? 'white' : 'black'),
        solved: solved.has(id),
      })),
    );
  }

  /**
   * Records a try. The first one moves both ratings, or only the puzzle's when it is easy for the player (`EASY_GAP`);
   * later ones change nothing and say so, except that solving a puzzle whose first try was lost keeps it as solved.
   */
  attempt(userId: string, id: string, moves: readonly string[] | null): PuzzleAttemptResult {
    const win = moves !== null;
    const before = this.rating(userId);
    const uncounted = { win, rating: ratingView(before), change: 0, counted: false, easy: false, invite: null };
    const entry = PUZZLE_BY_ID.get(id)!;
    if (moves && !solvesPuzzle(entry.puzzle, moves)) throw new HttpError('invalidPuzzle');
    const tried = this.#attempt(userId, id);
    if (tried) {
      // Today's puzzle counts for the streak after any number of tries.
      if (moves) this.#keepDaily(userId, id, this.#now());
      if (moves && !tried.win)
        this.#db.prepare('update puzzle_attempts set solved_at = ? where user_id = ? and puzzle_id = ? and solved_at is null').run(this.#now(), userId, id);
      return { ...uncounted, timed: true };
    }
    if (!this.#timed(userId, id, moves?.length ?? null)) {
      if (win) {
        this.importSolved(userId, [id]);
        this.#close(userId, id);
      }
      return { ...uncounted, timed: false };
    }
    const puzzle = this.#puzzleRating(id);
    const easy = before.deviation <= PROVISIONAL_DEVIATION && before.rating - puzzle.rating >= EASY_GAP;
    const player = easy ? before : updateRating(before, puzzle, win ? 1 : 0);
    const puzzleAfter = updateRating(puzzle, before, win ? 0 : 1);
    const after: StoredRating = { ...player, games: before.games + 1 };
    const change = Math.round(after.rating) - Math.round(before.rating);
    transaction(this.#db, () => {
      this.#db
        .prepare(
          `insert into puzzle_ratings (user_id, rating, deviation, volatility, games) values (?, ?, ?, ?, ?)
           on conflict (user_id) do update set rating = excluded.rating, deviation = excluded.deviation, volatility = excluded.volatility, games = excluded.games`,
        )
        .run(userId, after.rating, after.deviation, after.volatility, after.games);
      this.#db
        .prepare(
          `insert into puzzle_stats (puzzle_id, rating, deviation, volatility, plays, wins) values (?, ?, ?, ?, ?, ?)
           on conflict (puzzle_id) do update set rating = excluded.rating, deviation = excluded.deviation, volatility = excluded.volatility,
             plays = excluded.plays, wins = excluded.wins`,
        )
        .run(id, puzzleAfter.rating, puzzleAfter.deviation, puzzleAfter.volatility, puzzle.games + 1, puzzle.wins + (win ? 1 : 0));
      this.#db
        .prepare('insert into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at) values (?, ?, ?, ?, ?, ?)')
        .run(userId, id, win ? 1 : 0, Math.round(after.rating), change, this.#now());
      this.#close(userId, id);
      if (win) this.#keepDaily(userId, id, this.#now());
    });
    return { win, rating: ratingView(after), change, counted: true, timed: true, easy, invite: win ? this.#invitePlace(userId) : null };
  }

  /** Whether the player is on the puzzle ranking; `null` until they answer. */
  #rankingChoice(userId: string): boolean | null {
    const row = this.#db.prepare('select puzzle_ranking from users where id = ?').get(userId) as { puzzle_ranking: number | null } | undefined;
    return row?.puzzle_ranking == null ? null : row.puzzle_ranking === 1;
  }

  onRanking(userId: string): boolean {
    return this.#rankingChoice(userId) === true;
  }

  setOnRanking(userId: string, on: boolean): void {
    this.#db.prepare('update users set puzzle_ranking = ? where id = ?').run(on ? 1 : 0, userId);
    this.#joined = null;
  }

  /** The players on the ranking changed other than by their tries: one was banned, deleted or renamed. */
  rankingChanged(): void {
    this.#joined = null;
  }

  /**
   * The players on the ranking who tried a puzzle lately, with the viewer among them whatever they chose, to know the
   * place they have or would take. The viewer's own tries always count at once, the others' within `RANKING_CACHE_MS`.
   */
  #contenders(viewerId: string | null): Contender[] {
    const now = this.#now();
    if (!this.#joined || now - this.#joined.at >= RANKING_CACHE_MS) this.#joined = { at: now, players: this.#readContenders(null) };
    if (viewerId === null) return [...this.#joined.players];
    return [...this.#joined.players.filter((one) => one.id !== viewerId), ...this.#readContenders(viewerId)];
  }

  /**
   * Everyone on the ranking, or only `userId` whatever they chose. Banned players are left out, and so are the puzzles
   * solved without an account.
   */
  #readContenders(userId: string | null): Contender[] {
    const rows = this.#db
      .prepare(
        `select users.id, users.username, users.country, users.puzzle_ranking = 1 as joined, puzzle_ratings.rating, puzzle_ratings.deviation,
           sum(tries.win) as solved, count(*) as tries,
           sum(tries.win and tries.created_at >= ?1) as recent_solved, sum(tries.created_at >= ?1) as recent_tries
         from users
           join puzzle_ratings on puzzle_ratings.user_id = users.id
           join puzzle_attempts tries on tries.user_id = users.id and tries.rating is not null
         where ${userId === null ? 'users.puzzle_ranking = 1' : 'users.id = ?2'}
           and (users.suspended_until is null or users.suspended_until < ${PERMANENT_SUSPENSION})
         group by users.id having recent_tries > 0`,
      )
      .all(this.#now() - PUZZLE_RANKING_DAYS * DAY_MS, ...(userId === null ? [] : [userId])) as unknown as ContenderRow[];
    return rows.map((row) => ({
      id: row.id,
      joined: row.joined === 1,
      player: { user: { id: row.id, name: row.username }, country: toCountry(row.country) },
      rating: Math.round(row.rating),
      provisional: row.deviation > PROVISIONAL_DEVIATION,
      all: { solved: row.solved, tries: row.tries },
      recent: { solved: row.recent_solved, tries: row.recent_tries },
    }));
  }

  /** The place the player would take on the ranking, when it is worth asking them to join. */
  #invitePlace(userId: string): number | null {
    if (this.#rankingChoice(userId) !== null) return null;
    const contenders = this.#contenders(userId).filter((one) => !one.provisional);
    const you = contenders.find((one) => one.id === userId);
    const place = you ? placeAmong(contenders, you, (one) => one.rating) : null;
    return place !== null && place <= PUZZLE_RANKING_TOP ? place : null;
  }

  /**
   * Players who solved `BURST.solved` puzzles within `BURST.withinMs` in the last days, each with their fastest run.
   * The puzzles easy for the player at the time are left out, since anyone goes fast through those, but not while their
   * rating is provisional: a new account that solves everything soon has a rating far above most puzzles. A hint for
   * the moderators, never proof.
   */
  fastSolvers(): FastSolver[] {
    const rows = this.#db
      .prepare(
        `select users.id, users.username, runs.created_at as at, min(runs.took) as took
         from (select tries.user_id, tries.created_at,
                 tries.created_at - lag(tries.created_at, ?) over (partition by tries.user_id order by tries.created_at) as took
               from puzzle_attempts tries
                 join puzzle_stats on puzzle_stats.puzzle_id = tries.puzzle_id
                 join puzzle_ratings on puzzle_ratings.user_id = tries.user_id
               where tries.win = 1 and tries.rating is not null and tries.created_at >= ?
                 and (puzzle_ratings.deviation > ? or tries.rating - puzzle_stats.rating < ?)) runs
           join users on users.id = runs.user_id
         where runs.took <= ? and (users.suspended_until is null or users.suspended_until < ${PERMANENT_SUSPENSION})
         group by users.id order by took`,
      )
      .all(BURST.solved - 1, this.#now() - PUZZLE_RANKING_DAYS * DAY_MS, PROVISIONAL_DEVIATION, EASY_GAP, BURST.withinMs) as unknown as Array<{
      id: string;
      username: string;
      at: number;
      took: number;
    }>;
    return rows.map(({ id, username, at, took }) => ({ user: { id, name: username }, solved: BURST.solved, seconds: Math.round(took / 1000), at }));
  }

  ranking(viewerId: string | null): PuzzleRankingView {
    const contenders = this.#contenders(viewerId);
    const established = contenders.filter((one) => !one.provisional);
    const solvers = contenders.filter((one) => one.recent.solved > 0);
    const you = contenders.find((one) => one.id === viewerId);
    const placeOf = (list: readonly Contender[], figure: (one: Contender) => number): number | null =>
      you && list.includes(you) ? placeAmong(list, you, figure) : null;
    const table = <T>(list: readonly Contender[], figure: (one: Contender) => number, row: (one: Contender, rank: number) => T): T[] => {
      const joined = list.filter((one) => one.joined).sort((a, b) => figure(b) - figure(a) || b.all.solved - a.all.solved || byName(a, b));
      return joined.slice(0, PUZZLE_RANKING_TOP).map((one) => row(one, 1 + joined.filter((other) => figure(other) > figure(one)).length));
    };
    const stored = viewerId === null ? null : this.ratingView(viewerId);
    return {
      byRating: table(
        established,
        (one) => one.rating,
        (one, rank) => ({ rank, ...one.player, rating: one.rating, ...one.all }),
      ),
      bySolved: table(
        solvers,
        (one) => one.recent.solved,
        (one, rank) => ({ rank, ...one.player, ...one.recent }),
      ),
      you: stored && {
        joined: this.onRanking(viewerId!),
        rating: stored.rating,
        provisional: stored.provisional,
        place: placeOf(established, (one) => one.rating),
        solved: you?.recent.solved ?? 0,
        solvedPlace: placeOf(solvers, (one) => one.recent.solved),
      },
    };
  }

  /** Puzzles whose solution cannot be vouched for (solved without an account, or too fast): kept as solved, without touching any rating. */
  importSolved(userId: string, ids: readonly string[]): void {
    const insert = this.#db.prepare(
      'insert or ignore into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at) values (?, ?, 1, null, null, ?)',
    );
    const now = this.#now();
    for (const id of ids) if (insert.run(userId, id, now).changes > 0) this.#keepDaily(userId, id, now);
  }

  solved(userId: string): string[] {
    const rows = this.#db
      .prepare('select puzzle_id from puzzle_attempts where user_id = ? and (win = 1 or solved_at is not null) order by created_at, puzzle_id')
      .all(userId) as Array<{ puzzle_id: string }>;
    return rows.map((row) => row.puzzle_id);
  }

  /**
   * A puzzle to try next: one of the closest to the player's rating among those of the theme and mode asked and not yet
   * tried. Once all were tried, any of the ones they never solved comes back, for no rating. Without an account, `exclude`
   * lists what the browser already solved. `null` when everything is solved.
   */
  next(userId: string | null, filter: { theme: PuzzleTheme | null; mode: Mode | null }, exclude: readonly string[] = []): string | null {
    const skipped = new Set(exclude);
    const asked = [...PUZZLE_BY_ID.values()].filter(
      ({ puzzle, info }) => !skipped.has(puzzle.id) && (!filter.theme || info.themes.includes(filter.theme)) && (!filter.mode || info.mode === filter.mode),
    );
    const rows = userId
      ? (this.#db.prepare('select puzzle_id, win = 1 or solved_at is not null as solved from puzzle_attempts where user_id = ?').all(userId) as Array<{
          puzzle_id: string;
          solved: number;
        }>)
      : [];
    const tried = new Map(rows.map((row) => [row.puzzle_id, row.solved === 1]));
    const untried = asked.filter(({ puzzle }) => !tried.has(puzzle.id));
    if (untried.length === 0) {
      // Among all of them, not the closest few: a player stuck on those would never see the others again.
      const missed = asked.filter(({ puzzle }) => !tried.get(puzzle.id));
      return missed[Math.floor(this.#random() * missed.length)]?.puzzle.id ?? null;
    }
    const target = userId ? this.rating(userId).rating : DEFAULT_RATING.rating - 300;
    const ratings = this.#liveRatings();
    const candidates = untried
      .map(({ puzzle }) => ({ id: puzzle.id, distance: Math.abs(ratings.get(puzzle.id)! - target) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, NEXT_POOL);
    return candidates[Math.floor(this.#random() * candidates.length)]!.id;
  }

  /** The live rating of every puzzle: its own once tried, its start rating before that. */
  #liveRatings(): Map<string, number> {
    const rated = new Map(
      (this.#db.prepare('select puzzle_id, rating from puzzle_stats').all() as Array<{ puzzle_id: string; rating: number }>).map((row) => [
        row.puzzle_id,
        row.rating,
      ]),
    );
    return new Map([...PUZZLE_BY_ID.values()].map(({ puzzle, info }) => [puzzle.id, rated.get(puzzle.id) ?? info.startRating]));
  }

  /** The puzzles of a new timed run or race, in order, getting harder along its curve; every mode is mixed. */
  sequence(kind: PuzzleRunKind | 'racer'): string[] {
    const { start, step, count } = RUN_CURVES[kind];
    // In random order among those of the same rating, so none of them always comes first.
    const pool = [...this.#liveRatings()].map(([id, rating]) => ({ id, rating, tie: this.#random() })).sort((a, b) => a.rating - b.rating || a.tie - b.tie);
    const ids: string[] = [];
    // The puzzles below the target, which only rises, are `pool[0..above)`.
    let above = 0;
    while (ids.length < count && pool.length > 0) {
      const target = start + ids.length * step;
      while (above < pool.length && pool[above]!.rating < target) above++;
      // The closest ones are a run of neighbors around the target.
      let from = above;
      let to = above;
      while (to - from < Math.min(RUN_POOL, pool.length)) {
        const below = pool[from - 1];
        const over = pool[to];
        if (!over || (below && target - below.rating <= over.rating - target)) from--;
        else to++;
      }
      const at = from + Math.floor(this.#random() * (to - from));
      ids.push(pool[at]!.id);
      pool.splice(at, 1);
      if (at < above) above--;
    }
    return ids;
  }

  runs(userId: string): PuzzleRunsView {
    const bests = this.#db.prepare('select kind, max(score) as score from puzzle_runs where user_id = ? group by kind').all(userId) as Array<{
      kind: PuzzleRunKind;
      score: number;
    }>;
    const best = Object.fromEntries(PUZZLE_RUN_KINDS.map((kind) => [kind, bests.find((row) => row.kind === kind)?.score ?? 0])) as Record<
      PuzzleRunKind,
      number
    >;
    return { runs: this.#runsSince(userId, this.#now() - PUZZLE_RUN_RECENT_MS), best };
  }

  /**
   * The player's best run of each kind in every quarter of an hour since a moment, oldest first: enough for the best of
   * any day in any time zone, and never more than a few hundred a day. `latest`: only that many, the last ones.
   */
  #runsSince(userId: string, since: number, latest = -1): PuzzleRun[] {
    const rows = this.#db
      .prepare(
        `select kind, max(score) as score, created_at as at from puzzle_runs where user_id = ? and created_at >= ?
         group by kind, created_at / 900000 order by created_at desc limit ?`,
      )
      .all(userId, since, latest) as unknown as PuzzleRun[];
    return rows.reverse().map(({ kind, score, at }) => ({ kind, score, at }));
  }

  /** The latest `limit` puzzles tried and puzzle runs finished since a moment, for the player's own activity. */
  activitySince(userId: string, since: number, limit: number): ActivityEvent[] {
    const tries = this.#db
      .prepare('select win, change, created_at as at from puzzle_attempts where user_id = ? and created_at >= ? order by created_at desc limit ?')
      .all(userId, since, limit) as Array<{ win: number; change: number | null; at: number }>;
    return [
      ...tries.map((row): ActivityEvent => ({ kind: 'puzzle', at: row.at, win: row.win === 1, change: row.change })),
      ...this.#runsSince(userId, since, limit).map((row): ActivityEvent => ({ kind: 'run', at: row.at, run: row.kind, score: row.score })),
    ];
  }

  /** Every run of the player, oldest first, for the data export. */
  allRuns(userId: string): PuzzleRun[] {
    return (
      this.#db.prepare('select kind, score, created_at as at from puzzle_runs where user_id = ? order by created_at').all(userId) as unknown as PuzzleRun[]
    ).map(({ kind, score, at }) => ({ kind, score, at }));
  }

  /**
   * Keeps the runs a player sent. One sent again is the same run (its kind and time), one dated before the account was
   * made counts from then (the best stays when a wrong clock puts two at the same moment), and past `RUNS_A_DAY` in a day they are left out: nobody plays that many.
   */
  saveRuns(userId: string, runs: readonly PuzzleRun[]): void {
    const insert = this.#db.prepare(
      `insert into puzzle_runs (user_id, kind, score, created_at)
       select ?1, ?2, ?3, ?4 where (select count(*) from puzzle_runs where user_id = ?1 and kind = ?2 and created_at >= ?5 and created_at < ?5 + ${DAY_MS}) < ${RUNS_A_DAY}
       on conflict (user_id, kind, created_at) do update set score = max(score, excluded.score)`,
    );
    const { created_at: joined } = this.#db.prepare('select created_at from users where id = ?').get(userId) as { created_at: number };
    transaction(this.#db, () => {
      for (const run of runs) {
        const at = Math.max(run.at, joined);
        insert.run(userId, run.kind, run.score, at, at - (at % DAY_MS));
      }
    });
  }

  /**
   * The puzzle of a day, drawn from its date among the collection. Today's is written down the first time it is asked
   * for, so a release that changes the collection halfway through the day does not change it.
   */
  #dailyEntry(day: string): PuzzleEntry {
    if (this.#drawn?.day === day) return this.#drawn.entry;
    const row = this.#db.prepare('select puzzle_id from daily_puzzles where day = ?').get(day) as { puzzle_id: string } | undefined;
    const kept = row && PUZZLE_BY_ID.get(row.puzzle_id);
    const entry = kept ?? DAILY_POOL[hash(day) % DAILY_POOL.length]!;
    if (day !== dayOf(this.#now())) return entry;
    if (!kept) this.#db.prepare('insert or replace into daily_puzzles (day, puzzle_id) values (?, ?)').run(day, entry.puzzle.id);
    this.#drawn = { day, entry };
    return entry;
  }

  /** The puzzle of a day (`YYYY-MM-DD`, in UTC), the same for everyone. */
  daily(day: string): DailyBase {
    const { puzzle, info } = this.#dailyEntry(day);
    return { id: puzzle.id, day, fen: puzzle.fen, color: info.color, kind: info.kind, moves: info.moves };
  }

  isDaily(id: string): boolean {
    return this.daily(dayOf(this.#now())).id === id;
  }

  /** Today's puzzle, with its live rating and, for a player, their days with the puzzle of the day. */
  dailyView(userId: string | null): DailyPuzzle {
    const today = dayOf(this.#now());
    const puzzle = this.daily(today);
    const stats = this.#puzzleRating(puzzle.id);
    return { ...puzzle, rating: Math.round(stats.rating), plays: stats.games, mine: userId ? this.dailyDays(userId, today) : null };
  }

  /** Every day the player solved the puzzle of the day, that day, with when they did, oldest first. The holidays kept some of their own. */
  dailySolvedTimes(userId: string): Map<string, number> {
    const rows = this.#db
      .prepare(
        `select day, min(solved_at) as at from (
           select day, solved_at from daily_puzzle_days where user_id = ?1
           union all select date(solved_at / 1000, 'unixepoch'), solved_at from holiday_puzzles where user_id = ?1 and kind = 'daily'
         ) group by day order by day`,
      )
      .all(userId) as Array<{ day: string; at: number }>;
    return new Map(rows.map(({ day, at }) => [day, at]));
  }

  dailySolvedDays(userId: string): string[] {
    return [...this.dailySolvedTimes(userId).keys()];
  }

  dailyDays(userId: string, today: string = dayOf(this.#now())): DailyPuzzleDays {
    const solved = this.dailySolvedDays(userId);
    const week = new Set(dailyWeek(today));
    const attempt = this.#db.prepare('select rating, change from puzzle_attempts where user_id = ? and puzzle_id = ?').get(userId, this.daily(today).id) as
      { rating: number | null; change: number | null } | undefined;
    return {
      recent: solved.filter((day) => week.has(day)).slice(-DAILY_PUZZLE_WEEK),
      ...dailyStreak(solved, today),
      attempt: attempt && attempt.rating !== null ? { rating: Math.round(attempt.rating), change: Math.round(attempt.change ?? 0) } : null,
    };
  }

  /** Keeps today as solved when the moves solve today's puzzle, after any number of tries. */
  solveDaily(userId: string, id: string, moves: readonly string[]): boolean {
    // One reading of the clock: midnight can come while the moves are checked.
    const now = this.#now();
    const today = dayOf(now);
    const entry = PUZZLE_BY_ID.get(id);
    if (!entry || this.daily(today).id !== id) return false;
    // The page sends a try won on it first, which already kept the day.
    if (this.#db.prepare('select 1 from daily_puzzle_days where user_id = ? and day = ? and puzzle_id = ?').get(userId, today, id)) return true;
    if (!solvesPuzzle(entry.puzzle, moves)) return false;
    this.#keepDaily(userId, id, now);
    return true;
  }

  /**
   * Keeps the day of `now` as solved when `id` is its puzzle. The day is written down as it happens because the collection
   * changes between releases, and a past date would then draw another puzzle.
   */
  #keepDaily(userId: string, id: string, now: number): void {
    const today = dayOf(now);
    if (this.daily(today).id !== id) return;
    this.#db.prepare('insert or ignore into daily_puzzle_days (user_id, day, puzzle_id, solved_at) values (?, ?, ?, ?)').run(userId, today, id, now);
  }

  dashboard(userId: string): PuzzleDashboard {
    const rows = this.#db
      .prepare('select puzzle_id, win, rating, change, created_at from puzzle_attempts where user_id = ? order by created_at, puzzle_id')
      .all(userId) as Array<{ puzzle_id: string; win: number; rating: number | null; change: number | null; created_at: number }>;
    const themes: Partial<Record<PuzzleTheme, { tries: number; wins: number }>> = {};
    for (const row of rows) {
      for (const theme of PUZZLE_BY_ID.get(row.puzzle_id)?.info.themes ?? []) {
        const entry = (themes[theme] ??= { tries: 0, wins: 0 });
        entry.tries++;
        if (row.win) entry.wins++;
      }
    }
    return {
      rating: ratingView(this.rating(userId)),
      history: rows
        .filter((row) => row.rating !== null)
        .map((row) => ({ id: row.puzzle_id, win: row.win === 1, rating: row.rating!, change: row.change ?? 0, at: row.created_at })),
      themes,
    };
  }
}
