// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color, Mode } from '@ligungi/engine';
import {
  deletedRef,
  ARENA,
  ARENA_RECENT,
  PROFILE_ARENAS,
  PROFILE_TROPHIES,
  TROPHY_KINDS,
  arenaPerformance,
  arenaPoints,
  arenaPrizes,
  arenaSeason,
  arenaTopCount,
  isSeason,
  nextArenaStart,
  seasonCounted,
  seasonRange,
  toCountry,
  tournamentClock,
  type ArenaList,
  type ArenaPairingWait,
  type ArenaPlayerLook,
  type ArenaSheetEntry,
  type ArenaStanding,
  type ArenaStatus,
  type ArenaSummary,
  type ArenaTiebreak,
  type ArenaView,
  type TimeControl,
  type EngineRest,
  type ErrorCode,
  type NoticeKind,
  type PlayerArenas,
  type PlayerSeason,
  type PushPayload,
  type SeasonStanding,
  type SeasonView,
  type TrophyKind,
  type TrophyView,
  type UserRef,
  arenaMinPlayers,
} from '@ligungi/protocol';
import { attempt, attempted } from './attempt.ts';
import { transaction, type Db } from './db.ts';
import type { Games } from './games.ts';
import { PROVISIONAL_DEVIATION } from './glicko.ts';
import { randomId } from './ids.ts';
import { PERMANENT_SUSPENSION } from './moderation.ts';
import type { NoticeDetails } from './notices.ts';
import type { GameRoom } from './room.ts';
import type { Users } from './users.ts';

/** A player who just finished a game gets this long to see the result before the next pairing. */
const REST_MS = 8_000;
/** A player off the Arena page this long (a reload, a look at another page) may still come back for the next pairing. */
const AWAY_GRACE_MS = 60_000;
const MINUTE = 60_000;

interface ArenaRow {
  id: string;
  status: ArenaStatus;
  mode: Mode;
  clock_initial: number;
  clock_increment: number;
  duration: number;
  min_players: number;
  starts_at: number;
  started_at: number | null;
  finished_at: number | null;
  season: string;
  announced: number;
  reminded: number;
  created_at: number;
}

interface PlayerRow {
  /** Null for a deleted account, kept as `ghost`. */
  user_id: string | null;
  ghost: string | null;
  username: string | null;
  rating: number;
  score: number;
  games: number;
  wins: number;
  losses: number;
  streak: number;
  drew: number;
  paused: number;
  rank: number | null;
  scored_at: number;
  joined_at: number;
}

/** A player with an account, as in an Arena under way. */
type LivePlayerRow = PlayerRow & { user_id: string; username: string };

interface PairingRow {
  game_id: string;
  arena_id: string;
  white_user: string | null;
  black_user: string | null;
  white_rating: number;
  black_rating: number;
  status: 'started' | 'ended' | 'aborted';
  winner: Color | null;
  white_points: number | null;
  black_points: number | null;
  white_doubled: number;
  black_doubled: number;
  white_berserk: number;
  black_berserk: number;
  counted: number;
  created_at: number;
  ended_at: number | null;
}

/** What the Discord channel hears about: the reminder before, the start, the result and a cancellation. */
export type ArenaEvent =
  | { readonly kind: 'soon'; readonly arena: string; readonly startsAt: number; readonly timeControl: TimeControl; readonly joined: number }
  | { readonly kind: 'started'; readonly arena: string; readonly joined: number }
  | {
      readonly kind: 'finished';
      readonly arena: string;
      readonly players: number;
      readonly podium: readonly { readonly user: UserRef; readonly rank: number; readonly score: number }[];
      readonly champion: UserRef | null;
      readonly previousChampion: string | null;
      readonly next: number | null;
    }
  | { readonly kind: 'canceled'; readonly arena: string; readonly joined: number; readonly needed: number; readonly next: number | null }
  | {
      readonly kind: 'season';
      readonly season: string;
      readonly champion: UserRef;
      readonly points: number;
      readonly counted: number;
      readonly players: number;
    };

export interface ArenasOptions {
  readonly now: () => number;
  readonly random: () => number;
  /** Turns the weekly schedule off: no Arena is created on its own (tests create theirs). */
  readonly schedule: boolean;
  /**
   * Where a player has the Arena page, or their last Arena game, open: the session to seat them with, or `null` when
   * they are away (only players on the page are paired).
   */
  readonly presence: (arena: string, userId: string, lastGame: string | null) => string | null;
  /** Whether a player is busy in a live game outside the Arena. */
  readonly busy: (userId: string) => boolean;
  readonly changed: (arena: string) => void;
  readonly gameStarted: (room: GameRoom) => void;
  readonly notice: (userId: string, kind: NoticeKind, details: NoticeDetails) => void;
  /** Tells a player's devices, when no page of the site is open (it expires after `ttlSeconds`). */
  readonly push: (userId: string, payload: PushPayload, ttlSeconds: number) => void;
  readonly announce: (event: ArenaEvent) => void;
  /** The engines start or stop resting for an Arena. */
  readonly engineRestChanged: () => void;
}

export interface PairingCandidate {
  readonly id: string;
  readonly score: number;
  readonly rating: number;
  readonly lastOpponent: string | null;
  /** Games with White minus games with Black, to balance the colors. */
  readonly colorBalance: number;
  /** Since when the player has been free (their last game's end, or when the Arena started for them). */
  readonly freeSince: number;
}

/** What a free player may wait for, and the time. */
export interface PairingWait {
  readonly now: number;
  /** The scores of the players still in an Arena game. */
  readonly playing: readonly number[];
  /**
   * The other players who joined and did not pause but cannot be paired this round: in a game, resting after one, or
   * off the page for a moment (`AWAY_GRACE_MS`, a reload). Any of them can be the next opponent; a player who never came
   * or left long ago is not counted.
   */
  readonly elsewhere: number;
}

interface Pairing {
  readonly white: string;
  readonly black: string;
}

type Couple = readonly [PairingCandidate, PairingCandidate];

const justMet = (a: PairingCandidate, b: PairingCandidate): boolean => a.lastOpponent === b.id || b.lastOpponent === a.id;

/**
 * Pairs `pool`, best placed first, each with the nearest player in the standings they did not just play. Players left
 * with only their last opponent swap with a pair already made when that frees both; those still left play each other
 * again only if `mayRepeat`.
 */
const coupleUp = (
  pool: readonly PairingCandidate[],
  mayRepeat: (a: PairingCandidate, b: PairingCandidate) => boolean,
): { readonly couples: readonly Couple[]; readonly left: readonly PairingCandidate[]; readonly repeats: number } => {
  const couples: Couple[] = [];
  const take = (from: readonly PairingCandidate[], allowed: (a: PairingCandidate, b: PairingCandidate) => boolean): PairingCandidate[] => {
    const rest = [...from];
    const left: PairingCandidate[] = [];
    while (rest.length) {
      const first = rest.shift()!;
      const index = rest.findIndex((other) => allowed(first, other));
      if (index < 0) left.push(first);
      else couples.push([first, rest.splice(index, 1)[0]!]);
    }
    return left;
  };
  let left = take(pool, (a, b) => !justMet(a, b));
  const swap = (x: PairingCandidate, y: PairingCandidate): boolean => {
    // From the bottom of the standings, so the best placed keep their pairs.
    for (let i = couples.length - 1; i >= 0; i--) {
      const [p, q] = couples[i]!;
      for (const [forX, forY] of [
        [p, q],
        [q, p],
      ] as const) {
        if (justMet(x, forX) || justMet(y, forY)) continue;
        couples.splice(i, 1, [x, forX], [y, forY]);
        return true;
      }
    }
    return false;
  };
  while (left.length >= 2 && swap(left[0]!, left[1]!)) left = left.slice(2);
  const fresh = couples.length;
  left = take(left, mayRepeat);
  return { couples, left, repeats: couples.length - fresh };
};

/**
 * One pairing round: the games to start, and the free players who wait for the next one, with why. A player waits for
 * someone still playing who is closer to their score than every free opponent they could get (`closer`), up to
 * `ARENA.pairingWaitSeconds` after their rest. The others are paired by the standings (`coupleUp`). The same two meet
 * twice in a row only when nobody else is in the Arena, or once both waited `ARENA.repeatWaitSeconds` (`repeat`). With
 * an odd number, the one free the shortest time sits out, so nobody is left out round after round, unless that would
 * leave two who just met with only each other: then the next one free the shortest does. The waits are counted from the
 * end of the last game, which leaving the page and coming back does not change.
 */
export const pairRound = (
  candidates: readonly PairingCandidate[],
  random: () => number,
  { now, playing, elsewhere }: PairingWait = { now: 0, playing: [], elsewhere: 0 },
): { readonly pairs: readonly Pairing[]; readonly waits: ReadonlyMap<string, ArenaPairingWait> } => {
  const waits = new Map<string, ArenaPairingWait>();
  const since = (candidate: PairingCandidate) => candidate.freeSince + REST_MS;
  const until = (candidate: PairingCandidate, seconds: number) => since(candidate) + seconds * 1000;
  const eligible = (candidate: PairingCandidate) => candidates.filter((other) => other !== candidate && !justMet(candidate, other));

  for (const candidate of candidates) {
    const gap = (score: number) => Math.abs(score - candidate.score);
    const free = eligible(candidate).map((other) => gap(other.score));
    if (free.length > 0 && playing.length > 0 && now < until(candidate, ARENA.pairingWaitSeconds) && Math.min(...playing.map(gap)) < Math.min(...free)) {
      waits.set(candidate.id, { reason: 'closer', since: since(candidate), until: until(candidate, ARENA.pairingWaitSeconds) });
    }
  }

  const alone = candidates.length === 2 && elsewhere === 0;
  const waited = (candidate: PairingCandidate) => now >= until(candidate, ARENA.repeatWaitSeconds);
  const mayRepeat = (a: PairingCandidate, b: PairingCandidate) => alone || (waited(a) && waited(b));
  const pool = candidates.filter((candidate) => !waits.has(candidate.id)).sort((a, b) => b.score - a.score || b.rating - a.rating || a.id.localeCompare(b.id));

  let round = coupleUp(pool.length % 2 === 0 ? pool : [], mayRepeat);
  let benched: PairingCandidate | null = null;
  // Free the shortest first and, between two who just played each other, the lower placed.
  const bench = pool.length % 2 === 1 ? pool.toReversed().sort((a, b) => b.freeSince - a.freeSince) : [];
  for (const candidate of bench) {
    const tried = coupleUp(
      pool.filter((other) => other !== candidate),
      mayRepeat,
    );
    if (benched && (tried.left.length - round.left.length || tried.repeats - round.repeats) >= 0) continue;
    benched = candidate;
    round = tried;
    if (tried.left.length === 0 && tried.repeats === 0) break;
  }

  const unpaired = benched && (benched !== bench[0] || eligible(benched).length === 0) ? [...round.left, benched] : round.left;
  for (const candidate of unpaired) {
    if (candidates.length > 1 && !waited(candidate))
      waits.set(candidate.id, { reason: 'repeat', since: since(candidate), until: until(candidate, ARENA.repeatWaitSeconds) });
  }

  const pairs = round.couples.map(([first, second]) => {
    const firstWhite = first.colorBalance < second.colorBalance || (first.colorBalance === second.colorBalance && random() < 0.5);
    return firstWhite ? { white: first.id, black: second.id } : { white: second.id, black: first.id };
  });
  return { pairs, waits };
};

/** What the standings compare after the points. */
export interface RankingEntry {
  readonly id: string;
  readonly score: number;
  readonly wins: number;
  /** The points their opponents scored in the Arena, once per game played against them. */
  readonly opponents: number;
  /** When the player reached their score (when they joined, before scoring). */
  readonly scoredAt: number;
  readonly joinedAt: number;
}

/** A counted Arena game: who played it and who won (`null` for a draw). */
export interface RankingGame {
  readonly white: string;
  readonly black: string;
  readonly winner: Color | null;
}

/**
 * The tiebreaks between two players tied on points, in `ARENA_TIEBREAKS` order: positive when `a` goes first. The
 * games between them count only when every player of the tie met every other (`headToHead` has no entry otherwise).
 */
const tiebreaks = (a: RankingEntry, b: RankingEntry, headToHead: ReadonlyMap<string, number>): Array<[ArenaTiebreak, number]> => [
  ['headToHead', (headToHead.get(a.id) ?? 0) - (headToHead.get(b.id) ?? 0)],
  ['wins', a.wins - b.wins],
  ['opponents', a.opponents - b.opponents],
  ['first', b.scoredAt - a.scoredAt || b.joinedAt - a.joinedAt],
];

/** Each player's result against the others of their tie (a win 1, a draw a half), for the ties where all met. */
const headToHeads = (entries: readonly RankingEntry[], games: readonly RankingGame[]): Map<string, number> => {
  const result = new Map<string, number>();
  const ties = new Map<number, string[]>();
  for (const e of entries) ties.set(e.score, [...(ties.get(e.score) ?? []), e.id]);
  for (const ids of ties.values()) {
    if (ids.length < 2) continue;
    const members = new Set(ids);
    const between = games.filter((g) => g.white !== g.black && members.has(g.white) && members.has(g.black));
    const met = new Set(between.map((g) => [g.white, g.black].sort().join(' ')));
    if (met.size < (ids.length * (ids.length - 1)) / 2) continue;
    for (const id of ids) result.set(id, 0);
    for (const g of between) {
      if (g.winner === null) {
        result.set(g.white, result.get(g.white)! + 0.5);
        result.set(g.black, result.get(g.black)! + 0.5);
      } else {
        const winner = g.winner === 'white' ? g.white : g.black;
        result.set(winner, result.get(winner)! + 1);
      }
    }
  }
  return result;
};

/**
 * The Arena's order: by points, then the tiebreaks, each player with the one that placed them ahead of the next player
 * when both have the same points. `stored` keeps an order already decided (a finished Arena's places) and names only a
 * tiebreak that agrees with it, since Arenas ranked before these tiebreaks may not.
 */
export const rankArena = (
  entries: readonly RankingEntry[],
  games: readonly RankingGame[],
  stored?: ReadonlyMap<string, number>,
): Array<{ readonly id: string; readonly tiebreak: ArenaTiebreak | null }> => {
  const headToHead = headToHeads(entries, games);
  const decisive = (a: RankingEntry, b: RankingEntry) => tiebreaks(a, b, headToHead).find(([, diff]) => diff !== 0) ?? null;
  const ordered = [...entries].sort((a, b) =>
    stored ? (stored.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (stored.get(b.id) ?? Number.MAX_SAFE_INTEGER) : b.score - a.score || -(decisive(a, b)?.[1] ?? 0),
  );
  return ordered.map((entry, i) => {
    const next = ordered[i + 1];
    const decided = next && next.score === entry.score ? decisive(entry, next) : null;
    return { id: entry.id, tiebreak: decided && decided[1] > 0 ? decided[0] : null };
  });
};

/** Accounts suspended for good are left out of standings and trophies, as on the leaderboards. */
const NOT_BANNED = `(users.suspended_until is null or users.suspended_until < ${PERMANENT_SUSPENSION})`;
/** Who an Arena row stands for: the account, or a deleted one (`deletedRef`). */
const PLAYER = `coalesce(arena_players.user_id, 'deleted:' || arena_players.ghost)`;
const KEPT = `(arena_players.user_id is null or ${NOT_BANNED})`;

/** How long the places of a season are kept for the profiles; an Arena ending works them out again at once. */
const PLACES_CACHE_MS = 60_000;

export class Arenas {
  readonly #db: Db;
  readonly #games: Games;
  readonly #users: Users;
  readonly #options: ArenasOptions;
  /** What `engineRest` last said, to tell a change. */
  #rest: EngineRest | null = null;
  /** Per Arena, the free players the last pairing round kept waiting, and why, for their page to show. */
  readonly #waits = new Map<string, ReadonlyMap<string, ArenaPairingWait>>();
  /** Per Arena, when each player was last seen on its page (or their game's), by the pairing rounds. */
  readonly #seen = new Map<string, Map<string, number>>();
  /** Per season, the place of each of its players, for the profiles: working it out reads the whole season. */
  readonly #places = new Map<string, { readonly at: number; readonly players: number; readonly standings: ReadonlyMap<string, SeasonStanding> }>();

  constructor(db: Db, games: Games, users: Users, options: ArenasOptions) {
    this.#db = db;
    this.#games = games;
    this.#users = users;
    // Told once something is stored, one by one: a failure in one neither undoes it nor keeps the others from being told.
    this.#options = {
      ...options,
      notice: attempted('arena notice', options.notice),
      push: attempted('arena push', options.push),
      announce: attempted('arena announcement', options.announce),
      gameStarted: attempted('arena game start', options.gameStarted),
      changed: attempted('arena change', options.changed),
    };
  }

  /** Creates an Arena (the weekly one, or one for tests and local runs with its own start and length). */
  create(startsAt: number, durationMinutes: number = ARENA.durationMinutes): string {
    let id = randomId(8);
    while (this.#row(id)) id = randomId(8);
    const { initial, increment } = tournamentClock('arena', startsAt);
    this.#db
      .prepare(
        `insert into arenas (id, status, mode, clock_initial, clock_increment, duration, min_players, starts_at, season, created_at)
         values (?, 'created', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        ARENA.mode,
        initial,
        increment,
        durationMinutes,
        arenaMinPlayers(startsAt, ARENA.minPlayers),
        startsAt,
        arenaSeason(startsAt),
        this.#options.now(),
      );
    return id;
  }

  /** Runs the schedule: creates the next Arena, reminds, starts, pairs, finishes or cancels. Called every few seconds. */
  tick(): void {
    const now = this.#options.now();
    if (this.#options.schedule) this.#ensureUpcoming(now);
    this.#awardSeasons(now);
    const rows = this.#db.prepare(`select * from arenas where status in ('created', 'started') order by starts_at`).all() as unknown as ArenaRow[];
    for (const row of rows) {
      if (row.status === 'started') this.#scoreMissed(row);
      if (row.status === 'created') this.#beforeStart(row, now);
      else if (now < this.#endsAt(row)) this.#pair(row, now);
      // The games still running at the end count: the final standings wait for them, up to the overtime.
      else if (!this.#stillPlaying(row) || now >= this.#endsAt(row) + ARENA.overtimeMinutes * MINUTE) this.#finish(row, now);
    }
    const rest = this.engineRest();
    if (JSON.stringify(rest) === JSON.stringify(this.#rest)) return;
    this.#rest = rest;
    this.#options.engineRestChanged();
  }

  /** Whether the engines rest for an Arena now. One that waits for players past its time has not started: still `soon`. */
  engineRest(): EngineRest | null {
    const row = this.#db
      .prepare(
        `select id, status, starts_at from arenas where status = 'started' or (status = 'created' and starts_at <= ?) order by status desc, starts_at limit 1`,
      )
      .get(this.#options.now() + ARENA.engineRestMinutes * MINUTE) as { id: string; status: string; starts_at: number } | undefined;
    return row ? { stage: row.status === 'started' ? 'on' : 'soon', kind: 'arena', id: row.id, startsAt: row.starts_at } : null;
  }

  join(arenaId: string, userId: string): ErrorCode | null {
    const row = this.#row(arenaId);
    if (!row) return 'arenaNotFound';
    const now = this.#options.now();
    if (row.status !== 'created' && (row.status !== 'started' || now >= this.#endsAt(row))) return 'arenaOver';
    const rating = Math.round(this.#users.rating(userId, row.mode).rating);
    this.#db
      .prepare(
        `insert into arena_players (arena_id, user_id, rating, scored_at, joined_at) values (?, ?, ?, ?, ?)
         on conflict (arena_id, user_id) do update set paused = 0`,
      )
      .run(arenaId, userId, rating, now, now);
    this.#options.changed(arenaId);
    return null;
  }

  /** Before the start, leaves the Arena; while it runs, pauses (no more pairings until the player comes back). */
  pause(arenaId: string, userId: string): ErrorCode | null {
    const row = this.#row(arenaId);
    if (!row) return 'arenaNotFound';
    if (row.status === 'created') this.#db.prepare('delete from arena_players where arena_id = ? and user_id = ?').run(arenaId, userId);
    else if (row.status === 'started') this.#db.prepare('update arena_players set paused = 1 where arena_id = ? and user_id = ?').run(arenaId, userId);
    else return 'arenaOver';
    this.#options.changed(arenaId);
    return null;
  }

  gameFinished(room: GameRoom): void {
    if (!room.arena) return;
    const arenaId = transaction(this.#db, () => this.#score(room));
    if (arenaId) this.#options.changed(arenaId);
  }

  /**
   * An Arena game is over: score it, unless it was aborted or ended after the final standings (the overtime ran out).
   * Returns the Arena it changed.
   */
  #score(room: GameRoom): string | null {
    const pairing = this.#db.prepare('select * from arena_pairings where game_id = ?').get(room.id) as PairingRow | undefined;
    if (!pairing || pairing.status !== 'started') return null;
    const row = this.#row(pairing.arena_id);
    const now = this.#options.now();
    const counts = row !== undefined && row.status === 'started' && room.status === 'ended';
    if (!counts) {
      this.#db
        .prepare('update arena_pairings set status = ?, winner = ?, ended_at = ? where game_id = ?')
        .run(room.status === 'ended' ? 'ended' : 'aborted', room.outcome?.winner ?? null, now, room.id);
      // A game aborted because someone never moved: that player is paused until they come back, as on lichess, even with
      // the page open, and so is whoever is no longer on it. Otherwise they would keep getting paired, each time keeping
      // an opponent waiting a minute, or could wait out every opponent they would rather not play.
      if (row?.status === 'started' && room.status === 'aborted') {
        for (const color of ['white', 'black'] as const) {
          const userId = color === 'white' ? pairing.white_user : pairing.black_user;
          if (userId && (room.noStart === color || !this.#options.presence(row.id, userId, room.id))) {
            this.#db.prepare('update arena_players set paused = 1 where arena_id = ? and user_id = ?').run(row.id, userId);
          }
        }
      }
      return row?.id ?? null;
    }
    const points: Record<Color, { points: number; doubled: boolean; berserk: boolean }> = {
      white: { points: 0, doubled: false, berserk: false },
      black: { points: 0, doubled: false, berserk: false },
    };
    for (const color of ['white', 'black'] as const) {
      const userId = color === 'white' ? pairing.white_user : pairing.black_user;
      if (!userId) continue;
      const player = this.#db.prepare('select streak, drew from arena_players where arena_id = ? and user_id = ?').get(row.id, userId) as
        { streak: number; drew: number } | undefined;
      if (!player) continue;
      const winner = room.outcome?.winner ?? null;
      const result = winner === null ? 'draw' : winner === color ? 'win' : 'loss';
      const scored = arenaPoints(result, { wins: player.streak, drew: player.drew === 1 }, room.boardMoves, room.berserk[color]);
      points[color] = { points: scored.points, doubled: scored.doubled, berserk: scored.berserk };
      this.#db
        .prepare(
          `update arena_players set score = score + ?1, games = games + 1, wins = wins + ?2, losses = losses + ?3, streak = ?4, drew = ?5,
           scored_at = case when ?1 > 0 then ?6 else scored_at end where arena_id = ?7 and user_id = ?8`,
        )
        .run(scored.points, result === 'win' ? 1 : 0, result === 'loss' ? 1 : 0, scored.streak.wins, scored.streak.drew ? 1 : 0, now, row.id, userId);
    }
    this.#db
      .prepare(
        `update arena_pairings set status = 'ended', winner = ?, white_points = ?, black_points = ?, white_doubled = ?, black_doubled = ?,
         white_berserk = ?, black_berserk = ?, counted = 1, ended_at = ? where game_id = ?`,
      )
      .run(
        room.outcome?.winner ?? null,
        points.white.points,
        points.black.points,
        points.white.doubled ? 1 : 0,
        points.black.doubled ? 1 : 0,
        points.white.berserk ? 1 : 0,
        points.black.berserk ? 1 : 0,
        now,
        room.id,
      );
    return row.id;
  }

  view(arenaId: string, viewerId: string | null): ArenaView | null {
    return this.viewer(arenaId)?.(viewerId) ?? null;
  }

  /**
   * The Arena as each viewer sees it: the standings and games are built once, and only the viewer's own state per
   * call, so sending a change to everyone on the page costs one standings, not one per viewer.
   */
  viewer(arenaId: string): ((viewerId: string | null) => ArenaView) | null {
    const row = this.#row(arenaId);
    return row ? this.#view(row) : null;
  }

  /** How the players of an Arena show beside their names. */
  looks(arenaId: string): ArenaPlayerLook[] | null {
    if (!this.#row(arenaId)) return null;
    const rows = this.#db
      .prepare(
        `select users.id, users.username, users.country from arena_players join users on users.id = arena_players.user_id
         where arena_id = ? and ${NOT_BANNED}`,
      )
      .all(arenaId) as Array<{ id: string; username: string; country: string | null }>;
    return rows.map((row) => ({ user: { id: row.id, name: row.username }, look: this.#users.looks.look(row.id), country: toCountry(row.country) }));
  }

  /** The Arena running, else the next one, and the latest finished or canceled ones. */
  list(viewerId: string | null): ArenaList {
    const current = this.#db
      .prepare(`select * from arenas where status in ('created', 'started') order by case status when 'started' then 0 else 1 end, starts_at limit 1`)
      .get() as ArenaRow | undefined;
    const recent = this.#db
      .prepare(`select * from arenas where status in ('finished', 'canceled') order by starts_at desc limit ?`)
      .all(ARENA_RECENT) as unknown as ArenaRow[];
    return { current: current ? this.#view(current)(viewerId) : null, recent: recent.map((row) => this.#summary(row)) };
  }

  /** A season's places by player, at most `PLACES_CACHE_MS` old. */
  #seasonPlaces(id: string): { readonly players: number; readonly standings: ReadonlyMap<string, SeasonStanding> } {
    const now = this.#options.now();
    const cached = this.#places.get(id);
    if (cached && now - cached.at < PLACES_CACHE_MS) return cached;
    const standings = this.season(id)?.standings ?? [];
    const places = { at: now, players: standings.length, standings: new Map(standings.map((s) => [s.user.id, s])) };
    this.#places.set(id, places);
    return places;
  }

  /** A player's trophies, counts and latest Arenas, for the profile; nothing for an account suspended for good. */
  playerArenas(userId: string): PlayerArenas {
    if (!this.#db.prepare(`select 1 from users where id = ? and ${NOT_BANNED}`).get(userId)) {
      return { counts: { champion: 0, podium: 0, top: 0, arenas: 0, seasons: 0 }, seasons: [], trophies: [], history: [] };
    }
    const counts = this.#db
      .prepare(
        `select sum(kind = 'arenaChampion') as champion, sum(kind in ('arenaSecond', 'arenaThird')) as podium, sum(kind = 'arenaTop') as top,
           sum(kind = 'seasonChampion') as seasons
         from trophies where user_id = ?`,
      )
      .get(userId) as { champion: number | null; podium: number | null; top: number | null; seasons: number | null };
    const seasonIds = (
      this.#db
        .prepare(
          `select distinct arenas.season from arena_players join arenas on arenas.id = arena_players.arena_id
         where arena_players.user_id = ? and arena_players.games > 0 and arenas.status = 'finished' order by arenas.season desc`,
        )
        .all(userId) as Array<{ season: string }>
    ).map((r) => r.season);
    // Newest first by date: sorting the ids as text would put `S0` after every later season.
    const seasons = seasonIds
      .sort((a, b) => seasonRange(b).from - seasonRange(a).from)
      .flatMap((id): PlayerSeason[] => {
        const { players, standings } = this.#seasonPlaces(id);
        const mine = standings.get(userId);
        const over = this.#options.now() >= seasonRange(id).to;
        return mine ? [{ season: id, rank: mine.rank, players, points: mine.points, arenas: mine.arenas, over }] : [];
      });
    const arenas = this.#db
      .prepare(
        `select count(*) as n from arena_players join arenas on arenas.id = arena_players.arena_id where user_id = ? and games > 0 and arenas.status = 'finished'`,
      )
      .get(userId) as { n: number };
    const trophies = (
      this.#db
        .prepare('select * from trophies where user_id = ? order by created_at desc, id desc limit ?')
        .all(userId, PROFILE_TROPHIES) as unknown as TrophyRow[]
    ).flatMap((t) => this.#trophyView(t));
    const history = this.#db
      .prepare(
        `select arenas.id, arenas.starts_at, arena_players.rank, arena_players.games, arena_players.score,
           (select count(*) from arena_players others where others.arena_id = arenas.id and others.games > 0) as players
         from arena_players join arenas on arenas.id = arena_players.arena_id
         where arena_players.user_id = ? and arena_players.games > 0 and arenas.status = 'finished'
         order by arenas.starts_at desc limit ?`,
      )
      .all(userId, PROFILE_ARENAS) as Array<{ id: string; starts_at: number; rank: number | null; games: number; score: number; players: number }>;
    return {
      counts: { champion: counts.champion ?? 0, podium: counts.podium ?? 0, top: counts.top ?? 0, arenas: arenas.n, seasons: counts.seasons ?? 0 },
      seasons,
      trophies,
      history: history.map((h) => ({ arena: h.id, at: h.starts_at, rank: h.rank ?? 0, players: h.players, games: h.games, score: h.score })),
    };
  }

  /** The season running now (Season 0 until 2027). */
  currentSeason(): string {
    return arenaSeason(Math.max(this.#options.now(), ARENA.firstStart));
  }

  /**
   * A season's standings: each player's best Arenas, half of the season's finished ones rounded up, summed. Ties go to
   * who played more Arenas, then to the best single result, then to who reached those points first: in an earlier Arena,
   * or placed ahead in the same one. `null` for a malformed season, or one that is not running and has no Arena.
   */
  season(id: string): SeasonView | null {
    if (!isSeason(id)) return null;
    if (id !== this.currentSeason() && !this.#db.prepare('select 1 from arenas where season = ? limit 1').get(id)) return null;
    const range = seasonRange(id);
    const arenas = this.#db.prepare(`select id, starts_at from arenas where season = ? and status = 'finished' order by starts_at`).all(id) as Array<{
      id: string;
      starts_at: number;
    }>;
    const upcoming = this.#db
      .prepare(`select id, starts_at from arenas where season = ? and status in ('created', 'started') order by starts_at`)
      .all(id) as Array<{ id: string; starts_at: number }>;
    const counted = seasonCounted(arenas.length);
    const rows = this.#db
      .prepare(
        `select arena_players.arena_id, ${PLAYER} as user_id, arena_players.ghost, arena_players.score, arena_players.rank, users.username from arena_players
         join arenas on arenas.id = arena_players.arena_id left join users on users.id = arena_players.user_id
         where arenas.season = ? and arenas.status = 'finished' and arena_players.games > 0 and ${KEPT}`,
      )
      .all(id) as Array<{ arena_id: string; user_id: string; ghost: string | null; score: number; rank: number | null; username: string | null }>;
    const byUser = new Map<string, { user: UserRef; scores: Map<string, number>; ranks: Map<string, number> }>();
    for (const row of rows) {
      const entry = byUser.get(row.user_id) ?? {
        user: row.username === null ? deletedRef(row.ghost!) : { id: row.user_id, name: row.username },
        scores: new Map<string, number>(),
        ranks: new Map<string, number>(),
      };
      entry.scores.set(row.arena_id, row.score);
      if (row.rank !== null) entry.ranks.set(row.arena_id, row.rank);
      byUser.set(row.user_id, entry);
    }
    const awarded = this.#db.prepare('select champion_id, champion_ghost from arena_seasons where season = ?').get(id) as
      { champion_id: string | null; champion_ghost: string | null } | undefined;
    const champion = awarded?.champion_id ?? (awarded?.champion_ghost ? `deleted:${awarded.champion_ghost}` : null);
    const standings = [...byUser.values()]
      .map(({ user, scores, ranks }) => {
        const best = [...scores.values()].sort((a, b) => b - a);
        const chosen = best.slice(0, counted);
        // Mark the counted results on the sheet, the higher first, one per counted score.
        const left = [...chosen];
        const results = arenas.map((arena) => {
          const score = scores.get(arena.id) ?? null;
          const at = score === null ? -1 : left.indexOf(score);
          if (at >= 0) left.splice(at, 1);
          return { score, counted: at >= 0 };
        });
        const reached = results.findLastIndex((result) => result.counted);
        const placed = ranks.get(arenas[reached]?.id ?? '') ?? Number.MAX_SAFE_INTEGER;
        return { user, points: chosen.reduce((sum, x) => sum + x, 0), arenas: scores.size, best: best[0] ?? 0, reached, placed, results };
      })
      .sort((a, b) => b.points - a.points || b.arenas - a.arenas || b.best - a.best || a.reached - b.reached || a.placed - b.placed)
      .map(({ best: _best, reached: _reached, placed: _placed, ...s }, i): SeasonStanding => ({ ...s, rank: i + 1, champion: s.user.id === champion }));
    return {
      season: id,
      from: range.from,
      to: range.to,
      over: this.#options.now() >= range.to,
      arenas: arenas.map((a) => ({ id: a.id, startsAt: a.starts_at })),
      upcoming: upcoming.map((a) => ({ id: a.id, startsAt: a.starts_at })),
      counted,
      standings,
    };
  }

  /**
   * Once a season is over and its last Arena too, its champion gets the season trophy, if at least `ARENA.minPlayers`
   * played in it.
   */
  #awardSeasons(now: number): void {
    const due = (
      this.#db
        .prepare(
          `select distinct season from arenas where status = 'finished' and season not in (select season from arena_seasons)
           and season not in (select season from arenas where status in ('created', 'started'))`,
        )
        .all() as Array<{ season: string }>
    ).filter(({ season }) => isSeason(season) && now >= seasonRange(season).to);
    for (const { season } of due) {
      const view = this.season(season)!;
      const players = view.standings.length;
      const winner = players >= ARENA.minPlayers ? view.standings[0] : undefined;
      const last = view.arenas[view.arenas.length - 1]!;
      // A champion whose account is gone keeps the title, as a deleted account, without a trophy or a notice.
      const ghost = winner?.user.deleted ? winner.user.id.slice('deleted:'.length) : null;
      transaction(this.#db, () => {
        this.#db
          .prepare('insert into arena_seasons (season, champion_id, champion_ghost, players, awarded_at) values (?, ?, ?, ?, ?)')
          .run(season, ghost === null ? (winner?.user.id ?? null) : null, ghost, players, now);
        if (!winner || ghost !== null) return;
        this.#db
          .prepare(`insert into trophies (user_id, kind, arena_id, place, players, season, created_at) values (?, 'seasonChampion', ?, 1, ?, ?, ?)`)
          .run(winner.user.id, last.id, players, season, now);
      });
      if (!winner || ghost !== null) continue;
      this.#options.notice(winner.user.id, 'seasonChampion', { subject: season });
      this.#options.announce({ kind: 'season', season, champion: winner.user, points: winner.points, counted: view.counted, players });
    }
  }

  /** Every Arena the player joined and how they did, oldest first, for the data export. */
  exportFor(userId: string) {
    const rows = this.#db
      .prepare('select arena_id, rating, score, games, wins, losses, rank, paused, joined_at from arena_players where user_id = ? order by joined_at')
      .all(userId) as Array<Omit<PlayerRow, 'user_id' | 'ghost' | 'username' | 'streak' | 'drew' | 'scored_at'> & { arena_id: string }>;
    return rows.map((row) => ({
      arena: row.arena_id,
      rating: row.rating,
      score: row.score,
      games: row.games,
      wins: row.wins,
      losses: row.losses,
      place: row.rank,
      paused: row.paused === 1,
      joinedAt: row.joined_at,
    }));
  }

  /** The trophies in a data export. */
  trophiesOf(userId: string): TrophyView[] {
    return (this.#db.prepare('select * from trophies where user_id = ? order by created_at').all(userId) as unknown as TrophyRow[]).flatMap((t) =>
      this.#trophyView(t),
    );
  }

  #trophyView(row: TrophyRow): TrophyView[] {
    const kind = TROPHY_KINDS.find((k) => k === row.kind);
    return kind ? [{ kind, arena: row.arena_id, place: row.place, players: row.players, season: row.season, at: row.created_at }] : [];
  }

  #row(id: string): ArenaRow | undefined {
    return this.#db.prepare('select * from arenas where id = ?').get(id) as ArenaRow | undefined;
  }

  #endsAt(row: ArenaRow): number {
    return (row.started_at ?? row.starts_at) + row.duration * MINUTE;
  }

  /** Scores the games that ended while their result could not be stored. */
  #scoreMissed(row: ArenaRow): void {
    const started = this.#db.prepare(`select game_id from arena_pairings where arena_id = ? and status = 'started'`).all(row.id) as Array<{ game_id: string }>;
    for (const { game_id } of started) {
      const room = this.#games.get(game_id);
      if (room && room.status !== 'started') this.gameFinished(room);
    }
  }

  /** Whether an Arena game is still being played (a game lost to a restart is not). */
  #stillPlaying(row: ArenaRow): boolean {
    const started = this.#db.prepare(`select game_id from arena_pairings where arena_id = ? and status = 'started'`).all(row.id) as Array<{ game_id: string }>;
    return started.some(({ game_id }) => this.#games.get(game_id)?.status === 'started');
  }

  #ensureUpcoming(now: number): void {
    // A change of the weekly clocks or length also applies to the Arena already scheduled, keeping the players who joined it.
    const scheduled = this.#db.prepare(`select id, starts_at from arenas where status = 'created'`).all() as Array<{ id: string; starts_at: number }>;
    const update = this.#db.prepare(
      `update arenas set clock_initial = ?, clock_increment = ?, duration = ?
       where id = ? and (clock_initial != ? or clock_increment != ? or duration != ?)`,
    );
    for (const { id, starts_at } of scheduled) {
      const { initial, increment } = tournamentClock('arena', starts_at);
      update.run(initial, increment, ARENA.durationMinutes, id, initial, increment, ARENA.durationMinutes);
    }
    const open = this.#db.prepare(`select 1 from arenas where status in ('created', 'started')`).get();
    if (!open) this.create(nextArenaStart(now));
  }

  #joined(arenaId: string): number {
    return (
      this.#db
        .prepare(`select count(*) as n from arena_players join users on users.id = arena_players.user_id where arena_id = ? and ${NOT_BANNED}`)
        .get(arenaId) as { n: number }
    ).n;
  }

  #joinedIds(arenaId: string): string[] {
    return (this.#db.prepare('select user_id from arena_players where arena_id = ?').all(arenaId) as Array<{ user_id: string }>).map((r) => r.user_id);
  }

  #beforeStart(row: ArenaRow, now: number): void {
    if (!row.announced && now >= row.starts_at - ARENA.announceMinutes * MINUTE) {
      this.#db.prepare('update arenas set announced = 1 where id = ?').run(row.id);
      if (now < row.starts_at)
        this.#options.announce({
          kind: 'soon',
          arena: row.id,
          startsAt: row.starts_at,
          timeControl: { initial: row.clock_initial, increment: row.clock_increment },
          joined: this.#joined(row.id),
        });
    }
    if (!row.reminded && now >= row.starts_at - ARENA.reminderMinutes * MINUTE) {
      this.#db.prepare('update arenas set reminded = 1 where id = ?').run(row.id);
      if (now < row.starts_at) for (const userId of this.#joinedIds(row.id)) this.#options.notice(userId, 'arenaSoon', { ref: row.id });
    }
    if (now < row.starts_at) return;
    const joined = this.#joined(row.id);
    // Past the wait it never starts, whoever joined: the server was down at its time, and nobody expects it any more.
    const late = now >= row.starts_at + ARENA.startGraceMinutes * MINUTE;
    if (!late && joined >= arenaMinPlayers(row.starts_at, row.min_players)) {
      this.#db.prepare(`update arenas set status = 'started', started_at = ? where id = ?`).run(now, row.id);
      this.#options.announce({ kind: 'started', arena: row.id, joined });
      // Only players on the Arena page are paired: tell the others it started, in the bell and on their devices.
      for (const userId of this.#joinedIds(row.id)) {
        if (this.#options.presence(row.id, userId, null)) continue;
        this.#options.notice(userId, 'arenaStarted', { ref: row.id });
        this.#options.push(userId, { kind: 'arena', path: `/arena/${row.id}`, name: null, mode: row.mode }, ARENA.durationMinutes * 60);
      }
      this.#options.changed(row.id);
      this.#pair({ ...row, status: 'started', started_at: now }, now);
    } else if (late) {
      this.#db.prepare(`update arenas set status = 'canceled', finished_at = ? where id = ?`).run(now, row.id);
      if (this.#options.schedule) this.#ensureUpcoming(now);
      this.#options.announce({ kind: 'canceled', arena: row.id, joined, needed: arenaMinPlayers(row.starts_at, row.min_players), next: this.#nextStart() });
      this.#options.changed(row.id);
    }
  }

  #nextStart(): number | null {
    const next = this.#db.prepare(`select starts_at from arenas where status = 'created' order by starts_at limit 1`).get() as
      { starts_at: number } | undefined;
    return next?.starts_at ?? null;
  }

  #pair(row: ArenaRow, now: number): void {
    if (now >= this.#endsAt(row) - ARENA.pairingCutoffMinutes * MINUTE) {
      if (this.#waits.delete(row.id)) this.#options.changed(row.id);
      return;
    }
    const pairings = this.#db.prepare('select * from arena_pairings where arena_id = ? order by created_at').all(row.id) as unknown as PairingRow[];
    const lastGame = new Map<string, PairingRow>();
    const balance = new Map<string, number>();
    for (const p of pairings) {
      if (p.white_user) {
        lastGame.set(p.white_user, p);
        balance.set(p.white_user, (balance.get(p.white_user) ?? 0) + 1);
      }
      if (p.black_user) {
        lastGame.set(p.black_user, p);
        balance.set(p.black_user, (balance.get(p.black_user) ?? 0) - 1);
      }
    }
    const players = this.#db
      .prepare(
        `select arena_players.*, users.username from arena_players join users on users.id = arena_players.user_id where arena_id = ? and paused = 0 and ${NOT_BANNED}`,
      )
      .all(row.id) as unknown as LivePlayerRow[];
    const sessions = new Map<string, { session: string; name: string }>();
    const candidates: PairingCandidate[] = [];
    const playing: number[] = [];
    let elsewhere = 0;
    const seen = this.#seen.get(row.id) ?? new Map<string, number>();
    this.#seen.set(row.id, seen);
    for (const player of players) {
      const last = lastGame.get(player.user_id);
      if (last?.status === 'started') playing.push(player.score);
      const session = this.#options.presence(row.id, player.user_id, last?.game_id ?? null);
      if (session) seen.set(player.user_id, now);
      const resting = last !== undefined && (last.status === 'started' || (last.ended_at !== null && now - last.ended_at < REST_MS));
      if (resting) {
        elsewhere++;
        continue;
      }
      if (!session || this.#options.busy(player.user_id)) {
        if (now - (seen.get(player.user_id) ?? Number.MIN_SAFE_INTEGER) < AWAY_GRACE_MS) elsewhere++;
        continue;
      }
      sessions.set(player.user_id, { session, name: player.username });
      const lastOpponent = last ? (last.white_user === player.user_id ? last.black_user : last.white_user) : null;
      const freeSince = last?.ended_at ?? Math.max(row.started_at ?? row.starts_at, player.joined_at);
      candidates.push({
        id: player.user_id,
        score: player.score,
        rating: player.rating,
        lastOpponent,
        colorBalance: balance.get(player.user_id) ?? 0,
        freeSince,
      });
    }
    const { pairs, waits } = pairRound(candidates, this.#options.random, { now, playing, elsewhere });
    const waitsChanged = JSON.stringify([...waits]) !== JSON.stringify([...(this.#waits.get(row.id) ?? [])]);
    this.#waits.set(row.id, waits);
    // One game that cannot be created leaves the other pairs with theirs; its players are paired again at the next tick.
    for (const pair of pairs)
      attempt(`pairing in arena ${row.id}`, () => {
        const seat = (userId: string) => ({ sessionId: sessions.get(userId)!.session, userId, name: sessions.get(userId)!.name });
        const room = this.#games.together(() => {
          const created = this.#games.create({
            mode: row.mode,
            rated: true,
            timeControl: { initial: row.clock_initial, increment: row.clock_increment },
            daysPerMove: null,
            freeDraft: false,
            players: { white: seat(pair.white), black: seat(pair.black) },
            arena: row.id,
          });
          const rating = (color: Color) => created.seats[color].rating ?? Math.round(this.#users.rating(created.seats[color].userId!, row.mode).rating);
          this.#db
            .prepare(
              `insert into arena_pairings (game_id, arena_id, white_user, black_user, white_rating, black_rating, status, created_at) values (?, ?, ?, ?, ?, ?, 'started', ?)`,
            )
            .run(created.id, row.id, pair.white, pair.black, rating('white'), rating('black'), now);
          return created;
        });
        this.#options.gameStarted(room);
      });
    if (pairs.length || waitsChanged) this.#options.changed(row.id);
  }

  /** Closes an Arena: its places and trophies are stored together, so if that fails the next tick does it again whole. */
  #finish(row: ArenaRow, now: number): void {
    const { played, awards } = transaction(this.#db, () => this.#storeResults(row, now));
    this.#waits.delete(row.id);
    this.#seen.delete(row.id);
    this.#places.delete(row.season);
    const players = played.length;
    for (const s of played) {
      const kind = awards.get(s.user.id);
      this.#options.notice(s.user.id, 'arenaResult', { ref: row.id, subject: `${s.rank}/${players}${kind ? `/${kind}` : ''}` });
    }
    const championId = [...awards].find(([, kind]) => kind === 'arenaChampion')?.[0] ?? null;
    const champion = championId ? (played.find((s) => s.user.id === championId)?.user ?? null) : null;
    const previous = this.#db
      .prepare(`select user_id from trophies where kind = 'arenaChampion' and arena_id != ? order by created_at desc, id desc limit 1`)
      .get(row.id) as { user_id: string } | undefined;
    if (this.#options.schedule) this.#ensureUpcoming(now);
    this.#options.announce({
      kind: 'finished',
      arena: row.id,
      players,
      podium: played.slice(0, 3).map((s) => ({ user: s.user, rank: s.rank, score: s.score })),
      champion,
      previousChampion: previous?.user_id ?? null,
      next: this.#nextStart(),
    });
    this.#options.changed(row.id);
  }

  #storeResults(row: ArenaRow, now: number): { readonly played: readonly ArenaStanding[]; readonly awards: ReadonlyMap<string, TrophyKind> } {
    this.#db.prepare(`update arenas set status = 'finished', finished_at = ? where id = ?`).run(now, row.id);
    const finished = { ...row, status: 'finished' as const, finished_at: now };
    const standings = this.#standings(finished, true);
    const setRank = this.#db.prepare('update arena_players set rank = ? where arena_id = ? and user_id = ?');
    for (const s of standings) setRank.run(s.rank, row.id, s.user.id);
    const played = standings.filter((s) => s.games > 0);
    const players = played.length;
    const prizes = arenaPrizes(players);
    const eligible = played.filter((s) => s.games >= ARENA.trophyMinGames);
    const awards = new Map<string, TrophyKind>();
    const podium: TrophyKind[] = prizes.podium ? ['arenaChampion', 'arenaSecond', 'arenaThird'] : prizes.champion ? ['arenaChampion'] : [];
    podium.forEach((kind, i) => {
      const winner = eligible[i];
      if (winner) awards.set(winner.user.id, kind);
    });
    if (prizes.top) {
      const top = arenaTopCount(players);
      for (const s of eligible) if (s.rank <= top && !awards.has(s.user.id)) awards.set(s.user.id, 'arenaTop');
    }
    const insert = this.#db.prepare('insert into trophies (user_id, kind, arena_id, place, players, season, created_at) values (?, ?, ?, ?, ?, ?, ?)');
    for (const s of played) {
      const kind = awards.get(s.user.id);
      if (kind) insert.run(s.user.id, kind, row.id, s.rank, players, row.season, now);
    }
    return { played, awards };
  }

  #view(row: ArenaRow): (viewerId: string | null) => ArenaView {
    const running = row.status === 'started';
    const standings = this.#standings(row, false);
    const ongoing = (this.#db.prepare(`select game_id from arena_pairings where arena_id = ? and status = 'started'`).all(row.id) as Array<{ game_id: string }>)
      .flatMap(({ game_id }) => {
        const room = this.#games.get(game_id);
        return room && room.status === 'started' ? [room] : [];
      })
      .sort((a, b) => (b.seats.white.rating ?? 0) + (b.seats.black.rating ?? 0) - ((a.seats.white.rating ?? 0) + (a.seats.black.rating ?? 0)))
      .map((room) => room.summary());
    const now = this.#options.now();
    const pairingOpen = running && now < this.#endsAt(row) - ARENA.pairingCutoffMinutes * MINUTE;
    /** Why a free player is not paired yet: their rest right after a game, else what the last pairing round decided. */
    const waitOf = (userId: string): ArenaPairingWait | null => {
      if (!pairingOpen) return null;
      const last = this.#db
        .prepare(`select ended_at from arena_pairings where arena_id = ? and (white_user = ? or black_user = ?) order by created_at desc limit 1`)
        .get(row.id, userId, userId) as { ended_at: number | null } | undefined;
      const ended = last?.ended_at ?? null;
      if (ended !== null && now - ended < REST_MS) return { reason: 'rest', since: ended, until: ended + REST_MS };
      return this.#waits.get(row.id)?.get(userId) ?? null;
    };
    const you = (viewerId: string) => {
      const me = this.#db.prepare('select paused from arena_players where arena_id = ? and user_id = ?').get(row.id, viewerId) as
        { paused: number } | undefined;
      const game = ongoing.find((g) => g.players.white.user?.id === viewerId || g.players.black.user?.id === viewerId)?.id ?? null;
      return { joined: me !== undefined, paused: me?.paused === 1, game, wait: me && !me.paused && !game ? waitOf(viewerId) : null };
    };
    const base = {
      id: row.id,
      status: row.status,
      mode: row.mode,
      timeControl: { initial: row.clock_initial, increment: row.clock_increment },
      rated: true,
      durationMinutes: row.duration,
      minPlayers: arenaMinPlayers(row.starts_at, row.min_players),
      startsAt: row.starts_at,
      startedAt: row.started_at,
      endsAt: row.started_at === null ? null : this.#endsAt(row),
      finishedAt: row.finished_at,
      season: row.season,
      players: standings.filter((s) => s.games > 0).length,
      standings,
      games: running ? ongoing : [],
    };
    return (viewerId) => ({ ...base, you: viewerId ? you(viewerId) : null });
  }

  /** The standings: by points, then the tiebreaks (`rankArena`); final places once finished. */
  #standings(row: ArenaRow, finishing: boolean): ArenaStanding[] {
    const players = this.#db
      .prepare(`select arena_players.*, users.username from arena_players left join users on users.id = arena_players.user_id where arena_id = ? and ${KEPT}`)
      .all(row.id) as unknown as PlayerRow[];
    const ratings = this.#users.ratingsOf(
      players.flatMap((player) => player.user_id ?? []),
      row.mode,
    );
    const pairings = this.#db.prepare('select * from arena_pairings where arena_id = ? order by created_at').all(row.id) as unknown as PairingRow[];
    const sheets = new Map<string, ArenaSheetEntry[]>();
    const opponents = new Map<string, number[]>();
    const playing = new Map<string, string>();
    const results: RankingGame[] = [];
    for (const p of pairings) {
      if (p.counted && p.white_user && p.black_user) results.push({ white: p.white_user, black: p.black_user, winner: p.winner });
      for (const color of ['white', 'black'] as const) {
        const userId = color === 'white' ? p.white_user : p.black_user;
        if (!userId) continue;
        if (p.status === 'started') playing.set(userId, p.game_id);
        if (!p.counted) continue;
        const entry =
          color === 'white'
            ? { points: p.white_points ?? 0, doubled: p.white_doubled === 1, berserk: p.white_berserk === 1 }
            : { points: p.black_points ?? 0, doubled: p.black_doubled === 1, berserk: p.black_berserk === 1 };
        sheets.set(userId, [...(sheets.get(userId) ?? []), entry]);
        opponents.set(userId, [...(opponents.get(userId) ?? []), color === 'white' ? p.black_rating : p.white_rating]);
      }
    }
    const trophies = new Map(
      (
        this.#db.prepare(`select user_id, kind from trophies where arena_id = ? and kind != 'seasonChampion'`).all(row.id) as Array<{
          user_id: string;
          kind: string;
        }>
      ).flatMap((t) => {
        const kind = TROPHY_KINDS.find((k) => k === t.kind);
        return kind ? [[t.user_id, kind] as const] : [];
      }),
    );
    const running = row.status === 'started';
    const lastGame = new Map<string, string>();
    for (const p of pairings) {
      if (p.white_user) lastGame.set(p.white_user, p.game_id);
      if (p.black_user) lastGame.set(p.black_user, p.game_id);
    }
    const rows = players.map((row_) => {
      const player = { ...row_, user_id: row_.user_id ?? `deleted:${row_.ghost}` };
      const deleted = row_.user_id === null;
      const performance = arenaPerformance(opponents.get(player.user_id) ?? [], player.wins, player.losses);
      // A deleted account has no rating left: the one it joined with.
      const rating = deleted ? { rating: player.rating, deviation: 0 } : ratings(player.user_id);
      const state = !running
        ? null
        : playing.has(player.user_id)
          ? ('playing' as const)
          : player.paused !== 0
            ? ('paused' as const)
            : this.#options.presence(row.id, player.user_id, lastGame.get(player.user_id) ?? null)
              ? ('waiting' as const)
              : ('away' as const);
      return {
        player,
        standing: {
          rank: 0,
          user: deleted ? deletedRef(row_.ghost!) : { id: player.user_id, name: player.username! },
          rating: Math.round(rating.rating),
          provisional: rating.deviation > PROVISIONAL_DEVIATION,
          score: player.score,
          games: player.games,
          wins: player.wins,
          performance,
          fire: player.streak >= 2,
          sheet: sheets.get(player.user_id) ?? [],
          state,
          trophy: trophies.get(player.user_id) ?? null,
          tiebreak: null,
        } satisfies ArenaStanding,
      };
    });
    const stored = row.status === 'finished' && !finishing;
    const byId = new Map(rows.map((r) => [r.player.user_id, r]));
    const scoreOf = (userId: string) => byId.get(userId)?.player.score ?? 0;
    const opponentPoints = (userId: string) =>
      results.reduce((sum, g) => sum + (g.white === userId ? scoreOf(g.black) : g.black === userId ? scoreOf(g.white) : 0), 0);
    const ranked = rankArena(
      rows.map(({ player }) => ({
        id: player.user_id,
        score: player.score,
        wins: player.wins,
        opponents: opponentPoints(player.user_id),
        scoredAt: player.scored_at,
        joinedAt: player.joined_at,
      })),
      results,
      stored ? new Map(rows.flatMap(({ player }) => (player.rank === null ? [] : [[player.user_id, player.rank] as const]))) : undefined,
    );
    return ranked.map(({ id, tiebreak }, i) => {
      const { player, standing } = byId.get(id)!;
      return { ...standing, tiebreak, rank: stored ? (player.rank ?? i + 1) : i + 1 };
    });
  }

  /** The champion of a finished Arena whose account was deleted since, which kept no trophy. */
  #deletedChampion(arenaId: string): UserRef | null {
    const row = this.#db.prepare('select ghost from arena_players where arena_id = ? and champion = 1 and user_id is null').get(arenaId) as
      { ghost: string } | undefined;
    return row ? deletedRef(row.ghost) : null;
  }

  #summary(row: ArenaRow): ArenaSummary {
    const counts = this.#db
      .prepare(
        `select count(*) as joined, sum(games > 0) as players from arena_players left join users on users.id = arena_players.user_id where arena_id = ? and ${KEPT}`,
      )
      .get(row.id) as { joined: number; players: number | null };
    const winner = this.#db
      .prepare(
        `select users.id, users.username from trophies join users on users.id = trophies.user_id where arena_id = ? and kind = 'arenaChampion' and ${NOT_BANNED}`,
      )
      .get(row.id) as { id: string; username: string } | undefined;
    return {
      id: row.id,
      status: row.status,
      startsAt: row.starts_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      players: counts.players ?? 0,
      joined: counts.joined,
      winner: winner ? { id: winner.id, name: winner.username } : this.#deletedChampion(row.id),
    };
  }
}

interface TrophyRow {
  id: number;
  user_id: string;
  kind: string;
  arena_id: string;
  place: number;
  players: number;
  season: string;
  created_at: number;
}
