// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite, type Color, type Mode } from '@ligungi/engine';
import {
  deletedRef,
  nextSwissStart,
  SWISS,
  SWISS_RECENT,
  tournamentClock,
  type EngineRest,
  type ErrorCode,
  type NoticeKind,
  type PushPayload,
  type SwissList,
  type SwissPairing,
  type SwissSheetEntry,
  type SwissStanding,
  type SwissStatus,
  type SwissSummary,
  type SwissView,
  type TimeControl,
  type UserRef,
} from '@ligungi/protocol';
import { attempted } from './attempt.ts';
import { transaction, type Db } from './db.ts';
import type { Games } from './games.ts';
import { PROVISIONAL_DEVIATION } from './glicko.ts';
import { randomId } from './ids.ts';
import { PERMANENT_SUSPENSION } from './moderation.ts';
import type { NoticeDetails } from './notices.ts';
import type { GameRoom } from './room.ts';
import type { Users } from './users.ts';

const MINUTE = 60_000;
/** A search for a round's pairing gives up after this many steps: no pairing then, and the Swiss ends. */
const PAIRING_STEPS = 200_000;

interface SwissRow {
  id: string;
  status: SwissStatus;
  mode: Mode;
  clock_initial: number;
  clock_increment: number;
  rounds: number;
  min_players: number;
  starts_at: number;
  started_at: number | null;
  finished_at: number | null;
  round: number;
  next_round_at: number | null;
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
  withdrawn: number;
  rank: number | null;
  joined_at: number;
  /** Suspended for good: left out of the standings, as on the leaderboards. */
  banned: number;
}

interface PairingRow {
  id: number;
  swiss_id: string;
  round: number;
  game_id: string | null;
  white_user: string | null;
  white_ghost: string | null;
  black_user: string | null;
  black_ghost: string | null;
  status: 'started' | 'ended' | 'forfeit' | 'bye';
  winner: Color | null;
  white_points: number;
  black_points: number;
  created_at: number;
  ended_at: number | null;
}

/** What the Discord channel hears about: the reminder an hour before, the result and a cancellation. */
export type SwissEvent =
  | { readonly kind: 'soon'; readonly swiss: string; readonly startsAt: number; readonly timeControl: TimeControl; readonly joined: number }
  | {
      readonly kind: 'finished';
      readonly swiss: string;
      readonly players: number;
      readonly rounds: number;
      readonly podium: readonly { readonly user: UserRef; readonly rank: number; readonly points: number }[];
      readonly next: number | null;
    }
  | { readonly kind: 'canceled'; readonly swiss: string; readonly joined: number; readonly next: number | null };

export interface SwissOptions {
  readonly now: () => number;
  /** Turns the schedule off: no Swiss is created on its own (tests create theirs). */
  readonly schedule: boolean;
  /** A session where the player has the site open, to seat them with; `null` when they have none. */
  readonly session: (userId: string) => string | null;
  readonly changed: (swiss: string) => void;
  /** A round's game was created: send its players to it. */
  readonly gameStarted: (room: GameRoom) => void;
  readonly notice: (userId: string, kind: NoticeKind, details: NoticeDetails) => void;
  /** Tells a player's devices, when no page of the site is open (it expires after `ttlSeconds`). */
  readonly push: (userId: string, payload: PushPayload, ttlSeconds: number) => void;
  readonly announce: (event: SwissEvent) => void;
  /** The engines may start or stop resting for a Swiss. */
  readonly engineRestChanged: () => void;
  /** An account that cannot play now (suspended, or yet to confirm its email): it sits out the rounds paired meanwhile. */
  readonly sidelined?: (userId: string) => boolean;
}

/** A player to pair in a round. Points are half points (a win 2, a draw 1). */
export interface SwissCandidate {
  readonly id: string;
  readonly points: number;
  readonly rating: number;
  /** Everyone already paired against the player, forfeits included. */
  readonly opponents: readonly string[];
  /** The colors of the player's games, in order (byes have none). */
  readonly colors: readonly Color[];
  readonly hadBye: boolean;
}

export interface SwissRound {
  readonly pairs: ReadonlyArray<{ readonly white: string; readonly black: string }>;
  readonly bye: string | null;
}

/** The order of a round's pairing: by points, then rating, then id so it never depends on the input's order. */
const byPlace = (a: SwissCandidate, b: SwissCandidate) => b.points - a.points || b.rating - a.rating || a.id.localeCompare(b.id);

/**
 * The color a player is due: the other one after two games in a row with the same (strength 3, three in a row is avoided
 * when possible), else the one they had less (2), else the other one than in their last game (1); `null` before any game.
 */
export const dueColor = (colors: readonly Color[]): { readonly color: Color; readonly strength: 1 | 2 | 3 } | null => {
  const last = colors[colors.length - 1];
  if (!last) return null;
  if (colors[colors.length - 2] === last) return { color: opposite(last), strength: 3 };
  const whites = colors.filter((color) => color === 'white').length;
  const blacks = colors.length - whites;
  if (whites !== blacks) return { color: whites > blacks ? 'black' : 'white', strength: 2 };
  return { color: opposite(last), strength: 1 };
};

/**
 * Who plays White between `higher` and `lower` (the better placed first): each gets their due color when they differ;
 * when both are due the same, the stronger claim wins, and the better placed player on equal claims. Two players due no
 * color yet (the first round) alternate by board, the better placed player White on the first.
 */
export const swissColors = (higher: SwissCandidate, lower: SwissCandidate, board: number): { readonly white: string; readonly black: string } => {
  const a = dueColor(higher.colors);
  const b = dueColor(lower.colors);
  const higherWhite =
    a && b
      ? a.color !== b.color || a.strength >= b.strength
        ? a.color === 'white'
        : b.color === 'black'
      : a
        ? a.color === 'white'
        : b
          ? b.color === 'black'
          : board % 2 === 0;
  return higherWhite ? { white: higher.id, black: lower.id } : { white: lower.id, black: higher.id };
};

/** Both are due the same color after two games with it: one of them would get it three times in a row. */
const colorClash = (a: SwissCandidate, b: SwissCandidate): boolean => {
  const due = [dueColor(a.colors), dueColor(b.colors)];
  return due[0]?.strength === 3 && due[1]?.strength === 3 && due[0].color === due[1].color;
};

/**
 * A round's pairing, as a Dutch Swiss: the best placed player still free meets the player half their score group below
 * (the top half against the bottom half), a player left over floats down to the next group, and nobody meets the same
 * opponent twice, backtracking when a choice leaves the rest without a pairing. Pairings that would give a player the
 * same color three times in a row come last. With an odd number, the lowest placed player without a bye gets it (one
 * per player). `null` when no pairing exists: the Swiss is over.
 */
export const pairSwiss = (candidates: readonly SwissCandidate[]): SwissRound | null => {
  const placed = [...candidates].sort(byPlace);
  const failed = new Set<string>();
  let steps = 0;
  const preferences = (player: SwissCandidate, rest: readonly SwissCandidate[]): SwissCandidate[] => {
    const group = [player, ...rest.filter((other) => other.points === player.points)];
    const half = Math.floor(group.length / 2);
    const same = [...group.slice(Math.max(half, 1)), ...group.slice(1, Math.max(half, 1)).reverse()];
    const lower = rest.filter((other) => other.points !== player.points);
    const free = (other: SwissCandidate) => !player.opponents.includes(other.id) && !other.opponents.includes(player.id);
    const tiers = [same, lower].map((tier) => tier.filter(free));
    return tiers.flatMap((tier) => [...tier.filter((other) => !colorClash(player, other)), ...tier.filter((other) => colorClash(player, other))]);
  };
  const solve = (remaining: readonly SwissCandidate[]): Array<[SwissCandidate, SwissCandidate]> | null => {
    if (remaining.length === 0) return [];
    const key = remaining.map((c) => c.id).join(' ');
    if (failed.has(key) || ++steps > PAIRING_STEPS) return null;
    const [player, ...rest] = remaining as [SwissCandidate, ...SwissCandidate[]];
    for (const opponent of preferences(player, rest)) {
      const others = solve(rest.filter((other) => other !== opponent));
      if (others) return [[player, opponent], ...others];
    }
    failed.add(key);
    return null;
  };
  const byes = placed.length % 2 === 0 ? [null] : [...placed].reverse().filter((c) => !c.hadBye);
  for (const bye of byes) {
    const boards = solve(placed.filter((c) => c !== bye));
    if (boards) return { pairs: boards.map(([higher, lower], board) => swissColors(higher, lower, board)), bye: bye?.id ?? null };
  }
  return null;
};

/** One board as the standings read it: a game (`black` set), or a bye. */
export interface SwissBoard {
  readonly white: string;
  readonly black: string | null;
  readonly status: PairingRow['status'];
  readonly winner: Color | null;
  readonly whitePoints: number;
  readonly blackPoints: number;
}

export interface SwissScore {
  readonly id: string;
  /** Half points. */
  readonly points: number;
  /** Half points of the opponents met over the board. */
  readonly buchholz: number;
  /** Quarter points: each beaten opponent's points, and half each drawn opponent's. */
  readonly sonnebornBerger: number;
  /** Games won, forfeits included. */
  readonly wins: number;
  readonly rating: number;
}

/**
 * The standings: by points, then Buchholz (the points of the opponents met over the board; a bye or a forfeit adds
 * nothing), then Sonneborn-Berger, then wins, then the rating at join.
 */
export const rankSwiss = (players: ReadonlyArray<{ readonly id: string; readonly rating: number }>, boards: readonly SwissBoard[]): SwissScore[] => {
  const points = new Map(players.map((p) => [p.id, 0]));
  const add = (id: string, value: number) => points.set(id, (points.get(id) ?? 0) + value);
  for (const board of boards) {
    add(board.white, board.whitePoints);
    if (board.black) add(board.black, board.blackPoints);
  }
  const scores = players.map((player): SwissScore => {
    let buchholz = 0;
    let sonnebornBerger = 0;
    let wins = 0;
    for (const board of boards) {
      const color: Color | null = board.white === player.id ? 'white' : board.black === player.id ? 'black' : null;
      if (!color || !board.black) continue;
      if (board.winner === color && (board.status === 'ended' || board.status === 'forfeit')) wins++;
      if (board.status !== 'ended') continue;
      const opponent = points.get(color === 'white' ? board.black : board.white) ?? 0;
      buchholz += opponent;
      if (board.winner === color) sonnebornBerger += opponent * 2;
      else if (board.winner === null) sonnebornBerger += opponent;
    }
    return { id: player.id, points: points.get(player.id) ?? 0, buchholz, sonnebornBerger, wins, rating: player.rating };
  });
  return scores.sort(
    (a, b) =>
      b.points - a.points ||
      b.buchholz - a.buchholz ||
      b.sonnebornBerger - a.sonnebornBerger ||
      b.wins - a.wins ||
      b.rating - a.rating ||
      a.id.localeCompare(b.id),
  );
};

/** Accounts suspended for good are left out of the standings and the pairings, as on the leaderboards. */
const NOT_BANNED = `(users.suspended_until is null or users.suspended_until < ${PERMANENT_SUSPENSION})`;
/** Who a row stands for: the account, or a deleted one (`deletedRef`). */
const keyOf = (userId: string | null, ghost: string | null): string => userId ?? `deleted:${ghost}`;

export class SwissTournaments {
  readonly #db: Db;
  readonly #games: Games;
  readonly #users: Users;
  readonly #options: SwissOptions;
  /** What `engineRest` last said, to tell a change. */
  #rest: string = 'null';

  constructor(db: Db, games: Games, users: Users, options: SwissOptions) {
    this.#db = db;
    this.#games = games;
    this.#users = users;
    // Told once something is stored, one by one: a failure in one neither undoes it nor keeps the others from being told.
    this.#options = {
      ...options,
      notice: attempted('swiss notice', options.notice),
      push: attempted('swiss push', options.push),
      announce: attempted('swiss announcement', options.announce),
      gameStarted: attempted('swiss game start', options.gameStarted),
      changed: attempted('swiss change', options.changed),
    };
  }

  /** Every Swiss the player joined, with their rounds (never the opponent), oldest first, for the data export. */
  exportFor(userId: string) {
    const rounds = this.#db.prepare(
      `select round, game_id, status, winner, white_user, white_points, black_points from swiss_pairings
       where swiss_id = ?1 and (white_user = ?2 or black_user = ?2) order by round`,
    );
    const joined = this.#db
      .prepare('select swiss_id, rating, withdrawn, rank, joined_at from swiss_players where user_id = ? order by joined_at')
      .all(userId) as Array<Pick<PlayerRow, 'rating' | 'withdrawn' | 'rank' | 'joined_at'> & { swiss_id: string }>;
    return joined.map((row) => ({
      swiss: row.swiss_id,
      rating: row.rating,
      withdrawn: row.withdrawn === 1,
      place: row.rank,
      joinedAt: row.joined_at,
      rounds: (rounds.all(row.swiss_id, userId) as unknown as PairingRow[]).map((pairing) => {
        const color: Color = pairing.white_user === userId ? 'white' : 'black';
        return {
          round: pairing.round,
          game: pairing.game_id,
          color: pairing.status === 'bye' ? null : color,
          status: pairing.status,
          won: pairing.winner === null ? null : pairing.winner === color,
          points: pairing[`${color}_points`],
        };
      }),
    }));
  }

  /** Creates a Swiss (the scheduled one, or one for tests and local runs with its own start and rounds). */
  create(startsAt: number, rounds: number = SWISS.rounds): string {
    let id = randomId(8);
    while (this.#row(id)) id = randomId(8);
    const { initial, increment } = tournamentClock('swiss', startsAt);
    this.#db
      .prepare(
        `insert into swiss (id, status, mode, clock_initial, clock_increment, rounds, min_players, starts_at, created_at)
         values (?, 'created', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, SWISS.mode, initial, increment, rounds, SWISS.minPlayers, startsAt, this.#options.now());
    return id;
  }

  /** Runs the schedule: creates the next Swiss, reminds, starts, pairs the rounds, finishes or cancels. Called every few seconds. */
  tick(): void {
    const now = this.#options.now();
    if (this.#options.schedule) this.#ensureUpcoming(now);
    const rows = this.#db.prepare(`select * from swiss where status in ('created', 'started') order by starts_at`).all() as unknown as SwissRow[];
    for (const row of rows) {
      if (row.status === 'created') this.#beforeStart(row, now);
      else this.#advance(row, now);
    }
    this.#checkRest();
  }

  /** Whether the engines rest for a Swiss now: from `SWISS.engineRestMinutes` before its start until its last game ends. */
  engineRest(): EngineRest | null {
    const row = this.#db
      .prepare(
        `select id, status, starts_at from swiss where status = 'started' or (status = 'created' and starts_at <= ?) order by status desc, starts_at limit 1`,
      )
      .get(this.#options.now() + SWISS.engineRestMinutes * MINUTE) as { id: string; status: string; starts_at: number } | undefined;
    return row ? { stage: row.status === 'started' ? 'on' : 'soon', kind: 'swiss', id: row.id, startsAt: row.starts_at } : null;
  }

  join(swissId: string, userId: string): ErrorCode | null {
    const row = this.#row(swissId);
    if (!row) return 'swissNotFound';
    if (row.status === 'started') return 'swissStarted';
    if (row.status !== 'created') return 'swissOver';
    const rating = Math.round(this.#users.rating(userId, row.mode).rating);
    this.#db
      .prepare(`insert into swiss_players (swiss_id, user_id, rating, joined_at) values (?, ?, ?, ?) on conflict (swiss_id, user_id) do nothing`)
      .run(swissId, userId, rating, this.#options.now());
    this.#options.changed(swissId);
    return null;
  }

  /** Before the start, leaves the Swiss; while it runs, withdraws: the results so far stay, and no more pairings. */
  withdraw(swissId: string, userId: string): ErrorCode | null {
    const row = this.#row(swissId);
    if (!row) return 'swissNotFound';
    if (row.status === 'created') this.#db.prepare('delete from swiss_players where swiss_id = ? and user_id = ?').run(swissId, userId);
    else if (row.status === 'started') this.#db.prepare('update swiss_players set withdrawn = 1 where swiss_id = ? and user_id = ?').run(swissId, userId);
    else return 'swissOver';
    this.#options.changed(swissId);
    if (row.status === 'started') this.#advance(row, this.#options.now());
    return null;
  }

  /**
   * A Swiss game is over: scored, or, when it was aborted because a player never moved, a forfeit by the side to move
   * (White with no move yet, else Black), who is withdrawn.
   */
  gameFinished(room: GameRoom): void {
    if (!room.swiss) return;
    const pairing = this.#db.prepare(`select * from swiss_pairings where game_id = ?`).get(room.id) as PairingRow | undefined;
    if (!pairing || pairing.status !== 'started') return;
    this.#record(pairing, room);
    const row = this.#row(pairing.swiss_id);
    if (row?.status === 'started') this.#advance(row, this.#options.now());
    this.#options.changed(pairing.swiss_id);
  }

  view(swissId: string, viewerId: string | null): SwissView | null {
    return this.viewer(swissId)?.(viewerId) ?? null;
  }

  /** The Swiss as each viewer sees it: built once, with only the viewer's own state per call. */
  viewer(swissId: string): ((viewerId: string | null) => SwissView) | null {
    const row = this.#row(swissId);
    return row ? this.#view(row) : null;
  }

  /** The Swiss running, else the next one, and the latest finished or canceled ones. */
  list(viewerId: string | null): SwissList {
    const current = this.#db
      .prepare(`select * from swiss where status in ('created', 'started') order by case status when 'started' then 0 else 1 end, starts_at limit 1`)
      .get() as SwissRow | undefined;
    const recent = this.#db
      .prepare(`select * from swiss where status in ('finished', 'canceled') order by starts_at desc limit ?`)
      .all(SWISS_RECENT) as unknown as SwissRow[];
    return { current: current ? this.#view(current)(viewerId) : null, recent: recent.map((row) => this.#summary(row)) };
  }

  #row(id: string): SwissRow | undefined {
    return this.#db.prepare('select * from swiss where id = ?').get(id) as SwissRow | undefined;
  }

  #checkRest(): void {
    const rest = JSON.stringify(this.engineRest());
    if (rest === this.#rest) return;
    this.#rest = rest;
    this.#options.engineRestChanged();
  }

  #ensureUpcoming(now: number): void {
    // A change of the weekly start, clocks or rounds also applies to the Swiss already scheduled, keeping the players who
    // joined it. One moved to a new start is reminded and announced again.
    const scheduled = this.#db.prepare(`select id, starts_at from swiss where status = 'created'`).all() as Array<{ id: string; starts_at: number }>;
    const move = this.#db.prepare(`update swiss set starts_at = ?, announced = 0, reminded = 0 where id = ?`);
    const update = this.#db.prepare(
      `update swiss set clock_initial = ?, clock_increment = ?, rounds = ? where id = ? and (clock_initial != ? or clock_increment != ? or rounds != ?)`,
    );
    for (const { id, starts_at } of scheduled) {
      const startsAt = nextSwissStart(starts_at - 1) === starts_at ? starts_at : nextSwissStart(now);
      if (startsAt !== starts_at) move.run(startsAt, id);
      const { initial, increment } = tournamentClock('swiss', startsAt);
      update.run(initial, increment, SWISS.rounds, id, initial, increment, SWISS.rounds);
    }
    const open = this.#db.prepare(`select 1 from swiss where status in ('created', 'started')`).get();
    if (!open) this.create(nextSwissStart(now));
  }

  #players(swissId: string): PlayerRow[] {
    return this.#db
      .prepare(
        `select swiss_players.*, users.username, case when users.id is not null and not ${NOT_BANNED} then 1 else 0 end as banned
         from swiss_players left join users on users.id = swiss_players.user_id where swiss_id = ? order by joined_at`,
      )
      .all(swissId) as unknown as PlayerRow[];
  }

  /** The players who joined and may be paired: with an account, not withdrawn, not suspended for good. */
  #active(swissId: string): Array<PlayerRow & { user_id: string; username: string }> {
    return this.#players(swissId).filter((p): p is PlayerRow & { user_id: string; username: string } => p.user_id !== null && !p.withdrawn && !p.banned);
  }

  #pairings(swissId: string): PairingRow[] {
    return this.#db.prepare('select * from swiss_pairings where swiss_id = ? order by round, id').all(swissId) as unknown as PairingRow[];
  }

  #nextStart(): number | null {
    const next = this.#db.prepare(`select starts_at from swiss where status = 'created' order by starts_at limit 1`).get() as { starts_at: number } | undefined;
    return next?.starts_at ?? null;
  }

  #beforeStart(row: SwissRow, now: number): void {
    const expected = () => this.#active(row.id).filter((player) => !this.#options.sidelined?.(player.user_id));
    if (!row.announced && now >= row.starts_at - SWISS.announceMinutes * MINUTE) {
      this.#db.prepare('update swiss set announced = 1 where id = ?').run(row.id);
      if (now < row.starts_at)
        this.#options.announce({
          kind: 'soon',
          swiss: row.id,
          startsAt: row.starts_at,
          timeControl: { initial: row.clock_initial, increment: row.clock_increment },
          joined: expected().length,
        });
    }
    if (!row.reminded && now >= row.starts_at - SWISS.reminderMinutes * MINUTE) {
      this.#db.prepare('update swiss set reminded = 1 where id = ?').run(row.id);
      if (now < row.starts_at) for (const player of expected()) this.#options.notice(player.user_id, 'swissSoon', { ref: row.id });
    }
    if (now < row.starts_at) return;
    const count = expected().length;
    // Past the wait it never starts, whoever joined: the server was down at its time, and nobody expects it any more.
    const late = now >= row.starts_at + SWISS.startGraceMinutes * MINUTE;
    if (!late && count >= row.min_players) {
      // Stored as started together with its first round.
      this.#pairRound({ ...row, status: 'started', started_at: now }, now);
    } else if (late) {
      this.#db.prepare(`update swiss set status = 'canceled', finished_at = ? where id = ?`).run(now, row.id);
      if (this.#options.schedule) this.#ensureUpcoming(now);
      this.#options.announce({ kind: 'canceled', swiss: row.id, joined: count, next: this.#nextStart() });
      this.#options.changed(row.id);
    }
  }

  /** Records the result of a game, or of a forfeit when it was aborted. */
  #record(pairing: PairingRow, room: GameRoom): void {
    transaction(this.#db, () => this.#storeResult(pairing, room));
  }

  #storeResult(pairing: PairingRow, room: GameRoom): void {
    const now = this.#options.now();
    if (room.status === 'ended') {
      const winner = room.outcome?.winner ?? null;
      const points = (color: Color) => (winner === null ? 1 : winner === color ? 2 : 0);
      this.#db
        .prepare(`update swiss_pairings set status = 'ended', winner = ?, white_points = ?, black_points = ?, ended_at = ? where id = ?`)
        .run(winner, points('white'), points('black'), now, pairing.id);
      return;
    }
    // Aborted: nobody moved in time. The side to move never started the game; with no move at all, Black is absent too
    // when they are not on the game either, and then both lose.
    const absent: Color = room.plies === 0 ? 'white' : 'black';
    const both = room.plies === 0 && !room.present('black');
    const winner = both ? null : opposite(absent);
    this.#db
      .prepare(`update swiss_pairings set status = 'forfeit', winner = ?, white_points = ?, black_points = ?, ended_at = ? where id = ?`)
      .run(winner, winner === 'white' ? 2 : 0, winner === 'black' ? 2 : 0, now, pairing.id);
    const withdraw = this.#db.prepare('update swiss_players set withdrawn = 1 where swiss_id = ? and user_id = ?');
    for (const color of both ? (['white', 'black'] as const) : [absent]) {
      const user = color === 'white' ? pairing.white_user : pairing.black_user;
      if (user) withdraw.run(pairing.swiss_id, user);
    }
  }

  /** While a Swiss runs: once a round's games are over, the next round after the break, or the end. */
  #advance(row: SwissRow, now: number): void {
    const round = this.#pairings(row.id).filter((p) => p.round === row.round);
    // A game that ended while its result was not recorded (a restart at the wrong moment) is recorded now.
    for (const pairing of round) {
      if (pairing.status !== 'started' || !pairing.game_id) continue;
      const room = this.#games.get(pairing.game_id);
      if (room && room.status !== 'started') this.#record(pairing, room);
    }
    const current = this.#pairings(row.id).filter((p) => p.round === row.round);
    if (current.some((p) => p.status === 'started')) return;
    if (row.round >= row.rounds || this.#active(row.id).length < 2) {
      this.#finish(row, now);
      return;
    }
    const nextAt = Math.max(row.started_at ?? row.starts_at, ...current.map((p) => p.ended_at ?? 0)) + SWISS.roundBreakMinutes * MINUTE;
    if (row.next_round_at !== nextAt) {
      this.#db.prepare('update swiss set next_round_at = ? where id = ?').run(nextAt, row.id);
      this.#options.changed(row.id);
    }
    if (now >= nextAt) this.#pairRound({ ...row, next_round_at: nextAt }, now);
  }

  /**
   * Pairs the next round, or finishes the Swiss when no pairing without a rematch is left. The round, its games and its
   * pairings are stored together: a round paired by half would leave the others out of it, so if that fails the next
   * tick pairs it again whole.
   */
  #pairRound(row: SwissRow, now: number): void {
    const players = this.#active(row.id).filter((player) => !this.#options.sidelined?.(player.user_id));
    const pairings = this.#pairings(row.id);
    const candidates = players.map((player): SwissCandidate => {
      const mine = pairings.filter((p) => p.white_user === player.user_id || p.black_user === player.user_id);
      return {
        id: player.user_id,
        points: mine.reduce((sum, p) => sum + (p.white_user === player.user_id ? p.white_points : p.black_points), 0),
        rating: player.rating,
        opponents: mine.flatMap((p) => {
          if (p.status === 'bye') return [];
          const white = p.white_user === player.user_id;
          return [keyOf(white ? p.black_user : p.white_user, white ? p.black_ghost : p.white_ghost)];
        }),
        colors: mine.flatMap((p): Color[] => (p.status === 'bye' ? [] : [p.white_user === player.user_id ? 'white' : 'black'])),
        hadBye: mine.some((p) => p.status === 'bye'),
      };
    });
    const pairing = players.length >= 2 ? pairSwiss(candidates) : null;
    if (!pairing) {
      this.#finish(row, now);
      return;
    }
    const round = row.round + 1;
    const names = new Map(players.map((p) => [p.user_id, p.username]));
    const rooms = this.#games.together(() => this.#storeRound(row, round, pairing, names, now));
    for (const room of rooms) {
      for (const color of ['white', 'black'] as const) {
        const userId = room.seats[color].userId!;
        this.#options.notice(userId, 'swissRound', { ref: room.id, subject: String(round) });
        this.#options.push(userId, { kind: 'swiss', path: `/${room.id}`, name: room.seats[opposite(color)].name, mode: row.mode }, 600);
      }
      this.#options.gameStarted(room);
    }
    this.#options.changed(row.id);
  }

  #storeRound(row: SwissRow, round: number, pairing: SwissRound, names: ReadonlyMap<string, string>, now: number): GameRoom[] {
    this.#db.prepare(`update swiss set status = 'started', started_at = ?, round = ?, next_round_at = null where id = ?`).run(row.started_at, round, row.id);
    if (pairing.bye) {
      this.#db
        .prepare(
          `insert into swiss_pairings (swiss_id, round, game_id, white_user, status, white_points, black_points, created_at, ended_at)
           values (?, ?, null, ?, 'bye', 2, 0, ?, ?)`,
        )
        .run(row.id, round, pairing.bye, now, now);
    }
    return pairing.pairs.map((pair) => {
      const seat = (userId: string) => ({ sessionId: this.#options.session(userId) ?? `swiss:${row.id}`, userId, name: names.get(userId)! });
      const room = this.#games.create({
        mode: row.mode,
        rated: true,
        timeControl: { initial: row.clock_initial, increment: row.clock_increment },
        daysPerMove: null,
        freeDraft: false,
        players: { white: seat(pair.white), black: seat(pair.black) },
        swiss: row.id,
      });
      this.#db
        .prepare(`insert into swiss_pairings (swiss_id, round, game_id, white_user, black_user, status, created_at) values (?, ?, ?, ?, ?, 'started', ?)`)
        .run(row.id, round, room.id, pair.white, pair.black, now);
      return room;
    });
  }

  #finish(row: SwissRow, now: number): void {
    const standings = transaction(this.#db, () => this.#storePlaces(row, now));
    for (const s of standings) {
      if (!s.user.deleted) this.#options.notice(s.user.id, 'swissResult', { ref: row.id, subject: `${s.rank}/${standings.length}` });
    }
    if (this.#options.schedule) this.#ensureUpcoming(now);
    this.#options.announce({
      kind: 'finished',
      swiss: row.id,
      players: standings.length,
      rounds: row.round,
      podium: standings.slice(0, 3).map((s) => ({ user: s.user, rank: s.rank, points: s.points })),
      next: this.#nextStart(),
    });
    this.#options.changed(row.id);
  }

  #storePlaces(row: SwissRow, now: number): SwissStanding[] {
    this.#db
      .prepare(`update swiss set status = 'finished', started_at = ?, finished_at = ?, next_round_at = null where id = ?`)
      .run(row.started_at, now, row.id);
    const standings = this.#standings({ ...row, status: 'finished' }, true);
    const setRank = this.#db.prepare('update swiss_players set rank = ? where swiss_id = ? and user_id = ?');
    const setGhostRank = this.#db.prepare('update swiss_players set rank = ? where swiss_id = ? and ghost = ?');
    for (const s of standings) {
      if (s.user.deleted) setGhostRank.run(s.rank, row.id, s.user.id.slice('deleted:'.length));
      else setRank.run(s.rank, row.id, s.user.id);
    }
    return standings;
  }

  /** The standings: by points, then the tiebreaks (`rankSwiss`); the places given at the end once finished. */
  #standings(row: SwissRow, finishing: boolean): SwissStanding[] {
    const players = this.#players(row.id);
    const pairings = this.#pairings(row.id);
    const refs = new Map<string, UserRef>();
    for (const p of players) refs.set(keyOf(p.user_id, p.ghost), p.user_id === null ? deletedRef(p.ghost!) : { id: p.user_id, name: p.username! });
    const boards: SwissBoard[] = pairings.map((p) => ({
      white: keyOf(p.white_user, p.white_ghost),
      black: p.status === 'bye' ? null : keyOf(p.black_user, p.black_ghost),
      status: p.status,
      winner: p.winner,
      whitePoints: p.white_points,
      blackPoints: p.black_points,
    }));
    const scores = rankSwiss(
      players.map((p) => ({ id: keyOf(p.user_id, p.ghost), rating: p.rating })),
      boards,
    );
    const byKey = new Map(players.map((p) => [keyOf(p.user_id, p.ghost), p]));
    const sheet = (key: string): SwissSheetEntry[] =>
      Array.from({ length: row.round }, (_, i): SwissSheetEntry => {
        const round = i + 1;
        const index = boards.findIndex((b, j) => pairings[j]!.round === round && (b.white === key || b.black === key));
        // Every player still in the Swiss is paired or gets the bye: without a board, they had withdrawn.
        if (index < 0) return { round, result: 'withdrawn', game: null, opponent: null, color: null };
        const board = boards[index]!;
        const pairing = pairings[index]!;
        if (board.status === 'bye') return { round, result: 'bye', game: null, opponent: null, color: null };
        const color: Color = board.white === key ? 'white' : 'black';
        const opponent = refs.get(color === 'white' ? board.black! : board.white) ?? null;
        const result =
          board.status === 'started'
            ? 'playing'
            : board.status === 'forfeit'
              ? board.winner === color
                ? 'forfeitWin'
                : 'forfeitLoss'
              : board.winner === null
                ? 'draw'
                : board.winner === color
                  ? 'win'
                  : 'loss';
        return { round, result, game: pairing.game_id, opponent, color };
      });
    const stored = row.status === 'finished' && !finishing;
    const ordered = stored
      ? [...scores].sort((a, b) => (byKey.get(a.id)?.rank ?? Number.MAX_SAFE_INTEGER) - (byKey.get(b.id)?.rank ?? Number.MAX_SAFE_INTEGER))
      : scores;
    return ordered
      .filter((score) => !byKey.get(score.id)?.banned)
      .map((score, i): SwissStanding => {
        const player = byKey.get(score.id)!;
        const deleted = player.user_id === null;
        const rating = deleted ? null : this.#users.rating(player.user_id!, row.mode);
        return {
          rank: stored ? (player.rank ?? i + 1) : i + 1,
          user: refs.get(score.id)!,
          rating: player.rating,
          provisional: rating !== null && rating.deviation > PROVISIONAL_DEVIATION,
          points: score.points / 2,
          buchholz: score.buchholz / 2,
          sonnebornBerger: score.sonnebornBerger / 4,
          wins: score.wins,
          withdrawn: player.withdrawn === 1,
          sheet: sheet(score.id),
        };
      });
  }

  #view(row: SwissRow): (viewerId: string | null) => SwissView {
    const standings = this.#standings(row, false);
    const pairings = this.#pairings(row.id);
    const refs = new Map(standings.map((s) => [s.user.id, s.user]));
    const refOf = (userId: string | null, ghost: string | null): UserRef => {
      const key = keyOf(userId, ghost);
      if (refs.has(key)) return refs.get(key)!;
      if (userId === null) return deletedRef(ghost ?? '');
      return { id: userId, name: this.#users.findById(userId)?.name ?? '' };
    };
    const rounds: SwissPairing[][] = Array.from({ length: row.round }, () => []);
    for (const p of pairings) {
      rounds[p.round - 1]?.push({
        round: p.round,
        game: p.game_id,
        white: refOf(p.white_user, p.white_ghost),
        black: p.status === 'bye' ? null : refOf(p.black_user, p.black_ghost),
        status: p.status === 'started' ? 'playing' : p.status,
        winner: p.status === 'started' || p.status === 'bye' ? null : p.winner,
      });
    }
    const base = {
      id: row.id,
      status: row.status,
      mode: row.mode,
      timeControl: { initial: row.clock_initial, increment: row.clock_increment },
      rated: true,
      rounds: row.rounds,
      minPlayers: row.min_players,
      startsAt: row.starts_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      round: row.round,
      nextRoundAt: row.status === 'started' ? row.next_round_at : null,
      standings,
      pairings: rounds,
    };
    const you = (viewerId: string) => {
      const me = this.#db.prepare('select withdrawn from swiss_players where swiss_id = ? and user_id = ?').get(row.id, viewerId) as
        { withdrawn: number } | undefined;
      const game =
        pairings.find((p) => p.round === row.round && p.status === 'started' && (p.white_user === viewerId || p.black_user === viewerId))?.game_id ?? null;
      return { joined: me !== undefined, withdrawn: me?.withdrawn === 1, game };
    };
    return (viewerId) => ({ ...base, you: viewerId ? you(viewerId) : null });
  }

  #summary(row: SwissRow): SwissSummary {
    const players = this.#players(row.id).filter((p) => !p.banned);
    const first = players.find((p) => p.rank === 1);
    return {
      id: row.id,
      status: row.status,
      startsAt: row.starts_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      players: players.length,
      winner: row.status !== 'finished' || !first ? null : first.user_id === null ? deletedRef(first.ghost!) : { id: first.user_id, name: first.username! },
    };
  }
}
