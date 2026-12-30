// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { fileOf, rankOf, toFen, topOf, type Color, type Move, type Outcome, type Position, type Role } from '@ligungi/engine';
import {
  ARCHETYPE_TRAIT,
  ARCHETYPES,
  DELETED_NAME,
  deletedRef,
  MILESTONE_ACHIEVEMENTS,
  RIVAL_MIN_GAMES,
  TOP_OPPONENTS,
  speedOf,
  STYLE_TRAITS,
  toCountry,
  WRAPPED,
  WRAPPED_MIN_GAMES,
  type AchievementId,
  wrappedFeatured,
  type Archetype,
  type Country,
  type PuzzleRunKind,
  type StyleTrait,
  type UserRef,
  type WrappedCommunity,
  type WrappedInvite,
  type WrappedPerson,
  type WrappedPlayer,
  type WrappedRecord,
  type WrappedView,
} from '@ligungi/protocol';
import type { Db } from './db.ts';
import { replayRow, timeControlOf, type GameRow } from './game-history.ts';
import type { Users } from './users.ts';

/** A stored game with the moves on the board after the draft, kept since they were counted. */
type Row = GameRow & { readonly board_moves: number | null };

/** A seat taken by an account, or by one deleted since: its games stay in the year of the one who played it. */
const seat = (color: Color) => `(${color}_user is not null or ${color}_name = '${DELETED_NAME}')`;

/** Finished games between two accounts, never a voided one, that ended in the year. */
const COUNTED = `status = 'ended' and voided = 0 and ${seat('white')} and ${seat('black')}
  and (white_user is null or black_user is null or white_user <> black_user) and ended_at >= ${WRAPPED.yearStart} and ended_at < ${WRAPPED.yearEnd}`;

/** How long the pass over every game of the year is kept while the year is still going (the moderators' preview). */
const CACHE_MS = 10 * 60_000;
/** The shape of a kept year in review; one kept with another is made again. */
const SNAPSHOT_VERSION = 3;
const PUZZLE_POINTS = 40;
const SOME_OPPONENTS = 9;

/** What one pass over the games of the year learns about each player. */
interface PlayerStats {
  games: number;
  /** Moves on the board after the draft, a "done" left out. */
  plays: number;
  captures: number;
  drops: number;
  betrayals: number;
  /** Stacks that made a tower of three. */
  towers: number;
  length: number;
  fast: number;
  /** How far the player's pieces moved on the board, in squares. */
  squares: number;
  moved: Partial<Record<Role, number>>;
  mates: Partial<Record<Role, number>>;
}

/** The community's longest mate, with its players by id, read again when shown. */
type Community = Omit<WrappedCommunity, 'longest'> & {
  readonly longest: { readonly id: string; readonly moves: number; readonly white: string | null; readonly black: string | null } | null;
};

interface YearPass {
  readonly at: number;
  /** Made once the year was over, so it no longer changes but for a voided game. */
  readonly closed: boolean;
  readonly stats: ReadonlyMap<string, PlayerStats>;
  readonly community: Community;
}

/**
 * A player's year in review as kept: the other players by their id only (`null` for a deleted account), so their
 * name, their emblem or the account being deleted since shows as it is when read.
 */
type Snapshot = Omit<WrappedPlayer, 'person' | 'bestWin' | 'rival' | 'opponents'> & {
  readonly bestWin: (Omit<NonNullable<WrappedPlayer['bestWin']>, 'opponent'> & { readonly opponent: string | null }) | null;
  readonly rival: (WrappedRecord & { readonly person: string; readonly games: number }) | null;
  readonly opponents: {
    readonly count: number;
    readonly some: readonly string[];
    readonly top: ReadonlyArray<{ readonly person: string; readonly games: number }>;
  };
};

const emptyStats = (): PlayerStats => ({
  games: 0,
  plays: 0,
  captures: 0,
  drops: 0,
  betrayals: 0,
  towers: 0,
  length: 0,
  fast: 0,
  squares: 0,
  moved: {},
  mates: {},
});

const add = <K extends string>(counts: Partial<Record<K, number>>, key: K, by = 1): void => {
  counts[key] = (counts[key] ?? 0) + by;
};

const top = <K extends string>(counts: Partial<Record<K, number>>): { role: K; count: number } | null => {
  const [entry] = (Object.entries(counts) as Array<[K, number]>).sort((a, b) => b[1] - a[1]);
  return entry ? { role: entry[0], count: entry[1] } : null;
};

/** The piece a move plays: the one dropped, or the top of the tower it leaves. */
const roleOf = (position: Position, move: Move): Role | null => {
  if (move.kind === 'drop') return move.role;
  if (move.kind === 'move') return topOf(position.board[move.from]!)?.role ?? null;
  return null;
};

const isFast = (row: GameRow): boolean => {
  const speed = speedOf(timeControlOf(row), row.days_per_move);
  return speed === 'bullet' || speed === 'blitz';
};

/** The time zone the page sent, or `null` for none or one this server does not know. */
const knownZone = (timeZone: string | null): string | null => {
  if (!timeZone || timeZone.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return timeZone;
  } catch {
    return null;
  }
};

/** The days the player's games ended on, with how many on each, and how many ended between 22:00 and 5:00, in a time zone. */
const readClock = (ends: readonly number[], timeZone: string): { days: Array<[string, number]>; night: number } => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const hour = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' });
  const days = new Map<string, number>();
  let night = 0;
  for (const at of ends) {
    days.set(day.format(at), (days.get(day.format(at)) ?? 0) + 1);
    const h = Number(hour.format(at)) % 24;
    if (h >= 22 || h < 5) night++;
  }
  return { days: [...days.entries()].sort((a, b) => a[0].localeCompare(b[0])), night };
};

/** Board traits per 100 moves, `length` per game, `fast` as a share of the games; `night` is the player's own. */
const traitsOf = (stats: PlayerStats): Record<Exclude<StyleTrait, 'night'>, number> => {
  const per100 = (n: number) => (stats.plays > 0 ? (100 * n) / stats.plays : 0);
  return {
    towers: per100(stats.towers),
    captures: per100(stats.captures),
    drops: per100(stats.drops),
    betrayals: per100(stats.betrayals),
    length: stats.games > 0 ? stats.length / stats.games : 0,
    fast: stats.games > 0 ? stats.fast / stats.games : 0,
  };
};

/** How much above the average a trait has to be, and above how many of the others, to make a profile. */
export const PROFILE_RULES = {
  ratio: 1.25,
  /** The share of the other players below; not asked for while there are too few of them to tell. */
  percentile: 0.6,
  percentileFrom: 4,
  /** Fewer moves than this on the board say too little about how one plays. */
  plays: 60,
  betrayals: 3,
  fast: 3,
  night: { share: 0.35, games: 3 },
  /** The ways of playing count in full; how long and how fast the games were, a little less. */
  weight: { builder: 1, hunter: 1, paratrooper: 1, traitor: 1, marathoner: 0.85, lightning: 0.85 } as Readonly<Record<string, number>>,
} as const;

export interface ProfileInput {
  /** The player's traits; `night` is the share of their games played between 22:00 and 5:00 where they are. */
  readonly mine: Readonly<Record<StyleTrait, number>>;
  readonly counts: { readonly plays: number; readonly betrayals: number; readonly fast: number; readonly night: number };
  /** The same traits for every player with a year in review, the player among them. */
  readonly others: ReadonlyArray<Readonly<Record<Exclude<StyleTrait, 'night'>, number>>>;
  readonly averages: Readonly<Record<Exclude<StyleTrait, 'night'>, number>>;
}

/** The profile from the ways of playing that stand out, the strongest first, and the games played at night. */
const withNight = (ranked: readonly Archetype[], games: number, share: number): { archetype: Archetype; also: Archetype[] } => {
  const owl = games >= PROFILE_RULES.night.games && share >= PROFILE_RULES.night.share;
  const [archetype = 'balanced', ...also] = owl ? [...ranked, 'owl' as const] : ranked;
  return { archetype, also: also.slice(0, 2) };
};

/**
 * The player's profile: the trait furthest above the others, then up to two more. Playing at night makes one only when
 * no way of playing stands out; nothing standing out makes the balanced one.
 */
export const pickProfile = ({ mine, counts, others, averages }: ProfileInput): { archetype: Archetype; also: Archetype[] } => {
  const scored: Array<{ archetype: Archetype; score: number }> = [];
  for (const archetype of ARCHETYPES) {
    if (archetype === 'balanced' || archetype === 'owl') continue;
    const trait = ARCHETYPE_TRAIT[archetype] as Exclude<StyleTrait, 'night'>;
    if (['towers', 'captures', 'drops', 'betrayals'].includes(trait) && counts.plays < PROFILE_RULES.plays) continue;
    if (trait === 'betrayals' && counts.betrayals < PROFILE_RULES.betrayals) continue;
    if (trait === 'fast' && counts.fast < PROFILE_RULES.fast) continue;
    const average = averages[trait];
    const value = mine[trait];
    if (average <= 0 || value / average < PROFILE_RULES.ratio) continue;
    // The share of the other players below, a tie counting half.
    const rest = others.length - 1;
    let below = 0;
    for (const other of others) below += other[trait] < value ? 1 : other[trait] === value ? 0.5 : 0;
    const percentile = rest > 0 ? (below - 0.5) / rest : 1;
    if (rest >= PROFILE_RULES.percentileFrom && percentile < PROFILE_RULES.percentile) continue;
    scored.push({ archetype, score: Math.min(1, percentile) * (PROFILE_RULES.weight[archetype] ?? 1) + Math.min(value / average, 4) / 1000 });
  }
  scored.sort((a, b) => b.score - a.score);
  return withNight(
    scored.map(({ archetype }) => archetype),
    counts.night,
    mine.night,
  );
};

/** A few dozen points of the puzzle rating, the highest always among them. */
const thin = (points: readonly number[]): number[] => {
  if (points.length <= PUZZLE_POINTS) return [...points];
  const peak = points.indexOf(Math.max(...points));
  const out: number[] = [];
  const size = points.length / PUZZLE_POINTS;
  for (let i = 0; i < PUZZLE_POINTS; i++) {
    const from = Math.floor(i * size);
    const to = Math.floor((i + 1) * size);
    out.push(peak >= from && peak < to ? points[peak]! : points[to - 1]!);
  }
  return out;
};

export interface WrappedOptions {
  readonly now: () => number;
  /** A player with a year in review of their own came to the site; called on every visit. */
  readonly ready: (userId: string) => void;
  /** Every day the player solved the puzzle of the day (UTC, `YYYY-MM-DD`), oldest first. */
  readonly dailyDays: (userId: string) => readonly string[];
}

/**
 * The year in review: one pass over the games of the year for everyone, then each player's own part when asked. Once
 * the year is over, a player's part is made the first time they open it and kept, until a game of theirs is voided.
 */
export class Wrapped {
  readonly #db: Db;
  readonly #users: Users;
  readonly #now: () => number;
  readonly #ready: (userId: string) => void;
  readonly #dailyDays: WrappedOptions['dailyDays'];
  #pass: YearPass | null = null;

  constructor(db: Db, users: Users, { now, ready, dailyDays }: WrappedOptions) {
    this.#db = db;
    this.#users = users;
    this.#now = now;
    this.#ready = ready;
    this.#dailyDays = dailyDays;
  }

  /** An account as it is now: its name and emblem, or a deleted account (`key` tells apart those shown together). */
  #ref(userId: string | null, key: string): UserRef {
    const row = userId ? (this.#db.prepare('select username from users where id = ?').get(userId) as { username: string } | undefined) : undefined;
    return row ? { id: userId!, name: row.username } : deletedRef(`wrapped-${key}`);
  }

  #person(userId: string | null, key: string): WrappedPerson {
    const user = this.#ref(userId, key);
    return { user, look: user.deleted ? { emblem: null, title: null } : this.#users.looks.look(user.id) };
  }

  #closed(): boolean {
    return this.#now() >= WRAPPED.yearEnd;
  }

  #yearPass(): YearPass {
    const now = this.#now();
    const closed = this.#closed();
    if (this.#pass && (closed ? this.#pass.closed : now - this.#pass.at < CACHE_MS)) return this.#pass;
    const rows = this.#db.prepare(`select * from games where ${COUNTED} order by ended_at`).all() as unknown as Row[];
    const stats = new Map<string, PlayerStats>();
    const of = (userId: string) => {
      let found = stats.get(userId);
      if (!found) stats.set(userId, (found = emptyStats()));
      return found;
    };
    let moves = 0;
    const mates: Partial<Record<Role, number>> = {};
    let longest: Row | null = null;
    // A deleted account's side is counted in nobody's year.
    const nobody = emptyStats();
    for (const row of rows) {
      const white = row.white_user ? of(row.white_user) : nobody;
      const black = row.black_user ? of(row.black_user) : nobody;
      const fast = isFast(row);
      for (const player of [white, black]) {
        player.games++;
        player.length += row.board_moves ?? 0;
        if (fast) player.fast++;
      }
      moves += row.board_moves ?? 0;
      let replay: ReturnType<typeof replayRow>;
      try {
        replay = replayRow(row);
      } catch {
        continue;
      }
      let last: { role: Role | null; color: Color } | null = null;
      replay.moves.forEach((move, i) => {
        const position = replay.positions[i]!;
        const player = position.turn === 'white' ? white : black;
        if (position.phase !== 'play' || move.kind === 'done') return;
        player.plays++;
        if (move.kind === 'drop') player.drops++;
        if (move.kind === 'move') {
          if (move.action === 'capture') player.captures++;
          if (move.action === 'stack' && position.board[move.to]!.length === 2) player.towers++;
          if (move.betray?.length) player.betrayals++;
          player.squares += Math.hypot(fileOf(move.to) - fileOf(move.from), rankOf(move.to) - rankOf(move.from));
          const role = roleOf(position, move);
          if (role) add(player.moved, role);
        }
        last = { role: roleOf(position, move), color: position.turn };
      });
      const final = last as { role: Role | null; color: Color } | null;
      if (row.reason === 'mate' && final?.role && final.color === row.winner) {
        add(mates, final.role);
        add((final.color === 'white' ? white : black).mates, final.role);
        if (!longest || (row.board_moves ?? 0) > (longest.board_moves ?? 0)) longest = row;
      }
    }
    const players = [...stats.keys()];
    const countries = new Map<Country, number>();
    const byCountry = this.#db.prepare('select country from users where id = ?');
    for (const id of players) {
      const country = toCountry((byCountry.get(id) as { country: string | null } | undefined)?.country ?? null);
      if (country) countries.set(country, (countries.get(country) ?? 0) + 1);
    }
    const count = (sql: string) => (this.#db.prepare(sql).get(WRAPPED.yearStart, WRAPPED.yearEnd) as { n: number }).n;
    const longestRow = longest as Row | null;
    const community: Community = {
      games: rows.length,
      moves,
      puzzles: count('select count(*) as n from puzzle_attempts where win = 1 and created_at >= ? and created_at < ?'),
      accounts: count('select count(*) as n from users where created_at >= ? and created_at < ?'),
      countries: [...countries.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([country]) => country),
      checkmates: rows.filter(({ reason }) => reason === 'mate').length,
      mates: top(mates),
      longest: longestRow
        ? {
            id: longestRow.id,
            moves: longestRow.board_moves ?? 0,
            white: longestRow.white_user,
            black: longestRow.black_user,
          }
        : null,
    };
    this.#pass = { at: now, closed, stats, community };
    return this.#pass;
  }

  /** When a player opens the site while it points to the year in review: what the invitation says, and the notice that theirs is ready. */
  visited(userId: string): WrappedInvite | null {
    if (!wrappedFeatured(this.#now())) return null;
    const { n } = this.#db
      .prepare(`select count(*) as n from (select 1 from games where ${COUNTED} and (white_user = ?1 or black_user = ?1) limit ${WRAPPED_MIN_GAMES})`)
      .get(userId) as { n: number };
    const own = n >= WRAPPED_MIN_GAMES;
    if (own) this.#ready(userId);
    return { own, look: this.#users.looks.look(userId) };
  }

  view(userId: string | null, timeZone: string | null): WrappedView {
    const pass = this.#yearPass();
    const { longest, ...rest } = pass.community;
    const community: WrappedCommunity = {
      ...rest,
      longest: longest && { ...longest, white: this.#ref(longest.white, 'white'), black: this.#ref(longest.black, 'black') },
    };
    if (!userId) return { year: WRAPPED.year, community, player: null, short: null };
    const games = pass.stats.get(userId)?.games ?? 0;
    if (games < WRAPPED_MIN_GAMES) return { year: WRAPPED.year, community, player: null, short: { games } };
    return { year: WRAPPED.year, community, player: this.#show(userId, this.#snapshot(userId, pass, timeZone)), short: null };
  }

  /**
   * The kept year in review, or a new one, kept if the year is over; while it goes on it is made at every request. One
   * made without a known time zone is not kept, and a kept one follows the player to the time zone they open it in.
   */
  #snapshot(userId: string, pass: YearPass, timeZone: string | null): Snapshot {
    const zone = knownZone(timeZone);
    if (!this.#closed()) return this.#player(userId, pass, zone ?? 'UTC');
    const kept = this.#db
      .prepare('select data, time_zone from wrapped_snapshots where user_id = ? and year = ? and version = ?')
      .get(userId, WRAPPED.year, SNAPSHOT_VERSION) as { data: string; time_zone: string } | undefined;
    const year = kept && (JSON.parse(kept.data) as Snapshot);
    if (year && (zone === null || zone === kept.time_zone)) return year;
    const snapshot = year ? this.#moved(userId, year, zone!) : this.#player(userId, pass, zone ?? 'UTC');
    if (zone)
      this.#db
        .prepare(
          `insert into wrapped_snapshots (user_id, year, version, time_zone, data, created_at) values (?, ?, ?, ?, ?, ?)
           on conflict (user_id, year) do update set version = excluded.version, time_zone = excluded.time_zone, data = excluded.data, created_at = excluded.created_at`,
        )
        .run(userId, WRAPPED.year, SNAPSHOT_VERSION, zone, JSON.stringify(snapshot), this.#now());
    return snapshot;
  }

  /** A kept year read in another time zone: only the days and the night change, the rest stays as it was made. */
  #moved(userId: string, year: Snapshot, zone: string): Snapshot {
    const games = this.#db.prepare(`select ended_at from games where ${COUNTED} and (white_user = ?1 or black_user = ?1)`).all(userId) as Array<{
      ended_at: number;
    }>;
    const { days, night } = readClock(
      games.map(({ ended_at }) => ended_at),
      zone,
    );
    const share = games.length > 0 ? night / games.length : 0;
    const { archetype, also } = year.profile;
    const ways = [archetype, ...also].filter((one) => one !== 'owl' && one !== 'balanced');
    return {
      ...year,
      days,
      style: { ...year.style, traits: { ...year.style.traits, night: { ...year.style.traits.night, mine: share } } },
      profile: withNight(ways, night, share),
    };
  }

  /** The kept year with the players as they are now. */
  #show(userId: string, { bestWin, rival, opponents, ...rest }: Snapshot): WrappedPlayer {
    return {
      ...rest,
      person: this.#person(userId, 'self'),
      bestWin: bestWin && { ...bestWin, opponent: this.#person(bestWin.opponent, 'best') },
      rival: rival && { ...rival, person: this.#person(rival.person, 'rival') },
      opponents: {
        count: opponents.count,
        some: opponents.some.map((id, i) => this.#person(id, String(i))),
        top: opponents.top.map(({ person, games }, i) => ({ person: this.#person(person, `top${i}`), games })),
      },
    };
  }

  /**
   * A voided game leaves the year of both its players: their kept years in review are made again the next time they
   * open them, and so is the community's.
   */
  gameVoided(gameId: string): void {
    const row = this.#db.prepare('select white_user, black_user, ended_at from games where id = ?').get(gameId) as
      { white_user: string | null; black_user: string | null; ended_at: number | null } | undefined;
    if (!row?.ended_at || row.ended_at < WRAPPED.yearStart || row.ended_at >= WRAPPED.yearEnd) return;
    this.#db.prepare('delete from wrapped_snapshots where year = ? and user_id in (?, ?)').run(WRAPPED.year, row.white_user, row.black_user);
    this.#pass = null;
  }

  /** The player's kept years in review, for their data copy. */
  exportFor(userId: string): Array<{ year: number; timeZone: string; createdAt: number; data: unknown }> {
    const rows = this.#db.prepare('select year, time_zone, data, created_at from wrapped_snapshots where user_id = ? order by year').all(userId) as Array<{
      year: number;
      time_zone: string;
      data: string;
      created_at: number;
    }>;
    return rows.map((row) => ({ year: row.year, timeZone: row.time_zone, createdAt: row.created_at, data: JSON.parse(row.data) as unknown }));
  }

  #player(userId: string, pass: YearPass, zone: string): Snapshot {
    const stats = pass.stats.get(userId)!;
    const user = this.#db.prepare('select created_at from users where id = ?').get(userId) as { created_at: number };
    const rows = this.#db
      .prepare(`select * from games where ${COUNTED} and (white_user = ?1 or black_user = ?1) order by ended_at`)
      .all(userId) as unknown as Row[];

    const record = { wins: 0, draws: 0, losses: 0 };
    let rated = 0;
    let streak = 0;
    let bestStreak = 0;
    let time = 0;
    const sources = { arena: 0, scheduled: 0, correspondence: 0, other: 0 };
    const scheduledGames = new Set(
      (
        this.#db.prepare('select game_id from scheduled_games where game_id is not null and (creator_id = ?1 or opponent_id = ?1)').all(userId) as Array<{
          game_id: string;
        }>
      ).map(({ game_id }) => game_id),
    );
    const endings = new Map<Outcome['reason'], { games: number; won: number; lost: number }>();
    const opponents = new Map<string, { games: number; wins: number; draws: number; losses: number; last: number }>();
    let best: { row: Row; color: Color; rating: number; established: boolean } | null = null;
    for (const row of rows) {
      const color: Color = row.white_user === userId ? 'white' : 'black';
      const other: Color = color === 'white' ? 'black' : 'white';
      const result = row.winner === null ? 'draws' : row.winner === color ? 'wins' : 'losses';
      record[result]++;
      if (row.rated) rated++;
      streak = result === 'wins' ? streak + 1 : 0;
      bestStreak = Math.max(bestStreak, streak);
      if (row.reason) {
        const reason = row.reason as Outcome['reason'];
        const ending = endings.get(reason) ?? { games: 0, won: 0, lost: 0 };
        ending.games++;
        if (result === 'wins') ending.won++;
        if (result === 'losses') ending.lost++;
        endings.set(reason, ending);
      }
      const ended = row.ended_at!;
      if (row.clock_initial !== null) time += Math.max(0, ended - row.created_at);
      if (row.arena_id) sources.arena++;
      else if (scheduledGames.has(row.id)) sources.scheduled++;
      else if (row.days_per_move !== null) sources.correspondence++;
      else sources.other++;
      const opponentId = row[`${other}_user`];
      if (opponentId) {
        const met = opponents.get(opponentId) ?? { games: 0, wins: 0, draws: 0, losses: 0, last: 0 };
        met.games++;
        met[result]++;
        met.last = ended;
        opponents.set(opponentId, met);
      }
      const rating = row[`${other}_rating`];
      if (result === 'wins' && rating !== null) {
        const established = row[`${other}_provisional`] === 0;
        if (!best || (established && !best.established) || (established === best.established && rating >= best.rating))
          best = { row, color, rating, established };
      }
    }

    const { days, night } = readClock(
      rows.map((row) => row.ended_at!),
      zone,
    );
    const all = [...pass.stats.values()].filter((s) => s.games >= WRAPPED_MIN_GAMES).map(traitsOf);
    const averages = Object.fromEntries(
      (['towers', 'captures', 'drops', 'betrayals', 'length', 'fast'] as const).map((trait) => [trait, all.reduce((sum, t) => sum + t[trait], 0) / all.length]),
    ) as Record<Exclude<StyleTrait, 'night'>, number>;
    const mine = { ...traitsOf(stats), night: rows.length > 0 ? night / rows.length : 0 };
    const profile = pickProfile({ mine, counts: { plays: stats.plays, betrayals: stats.betrayals, fast: stats.fast, night }, others: all, averages });

    const ranked = [...opponents.entries()].sort((a, b) => b[1].games - a[1].games || b[1].last - a[1].last);
    const rivalEntry = ranked[0] && ranked[0][1].games >= RIVAL_MIN_GAMES ? ranked[0] : null;

    let bestWin: Snapshot['bestWin'] = null;
    if (best) {
      const { row, color } = best;
      const other: Color = color === 'white' ? 'black' : 'white';
      try {
        const { positions } = replayRow(row);
        bestWin = {
          id: row.id,
          opponent: row[`${other}_user`],
          rating: best.rating,
          reason: (row.reason ?? 'resign') as NonNullable<Snapshot['bestWin']>['reason'],
          moves: row.board_moves ?? 0,
          fen: toFen(positions[positions.length - 1]!),
          color,
        };
      } catch {
        bestWin = null;
      }
    }

    const inYear = 'created_at >= ? and created_at < ?';
    const puzzles = (
      this.#db
        .prepare(`select count(*) as n from puzzle_attempts where user_id = ? and win = 1 and ${inYear}`)
        .get(userId, WRAPPED.yearStart, WRAPPED.yearEnd) as { n: number }
    ).n;
    const tried = (
      this.#db.prepare(`select count(*) as n from puzzle_attempts where user_id = ? and ${inYear}`).get(userId, WRAPPED.yearStart, WRAPPED.yearEnd) as {
        n: number;
      }
    ).n;
    const votes = (
      this.#db
        .prepare('select count(*) as n from puzzle_votes where user_id = ? and voted_at >= ? and voted_at < ?')
        .get(userId, WRAPPED.yearStart, WRAPPED.yearEnd) as { n: number }
    ).n;
    const lessons = (
      this.#db
        .prepare('select count(*) as n from lesson_progress where user_id = ? and updated_at >= ? and updated_at < ?')
        .get(userId, WRAPPED.yearStart, WRAPPED.yearEnd) as { n: number }
    ).n;
    const puzzleRating = (
      this.#db
        .prepare(`select rating from puzzle_attempts where user_id = ? and rating is not null and ${inYear} order by created_at`)
        .all(userId, WRAPPED.yearStart, WRAPPED.yearEnd) as Array<{ rating: number }>
    ).map(({ rating }) => Math.round(rating));

    const bestRun = (kind: PuzzleRunKind) =>
      (
        this.#db
          .prepare(`select max(score) as best from puzzle_runs where user_id = ? and kind = ? and score > 0 and ${inYear}`)
          .get(userId, kind, WRAPPED.yearStart, WRAPPED.yearEnd) as { best: number | null }
      ).best;

    const arenas = this.#db
      .prepare(
        `select arenas.id as id, arena_players.rank as rank, arenas.starts_at as startsAt, arena_players.games as games from arena_players
         join arenas on arenas.id = arena_players.arena_id
         where arena_players.user_id = ? and arena_players.games > 0 and arenas.status = 'finished' and arenas.starts_at >= ? and arenas.starts_at < ?
         order by arena_players.rank is null, arena_players.rank, arenas.starts_at desc`,
      )
      .all(userId, WRAPPED.yearStart, WRAPPED.yearEnd) as Array<{ id: string; rank: number | null; startsAt: number; games: number }>;
    const bestArena = arenas[0]?.rank ? arenas[0] : null;

    const earned = this.#users.looks
      .achievements(userId)
      .filter(({ at }) => at >= WRAPPED.yearStart && at < WRAPPED.yearEnd)
      .sort((a, b) => a.at - b.at)
      .map(({ id }) => id);
    const milestone = (id: AchievementId) => (MILESTONE_ACHIEVEMENTS as readonly AchievementId[]).includes(id);

    const pieces = (Object.entries(stats.moved) as Array<[Role, number]>)
      .filter(([role]) => role !== 'marshal')
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([role, moves]) => ({ role, moves }));
    const mate = top(stats.mates);

    return {
      joinedAt: user.created_at,
      games: { total: rows.length, rated, casual: rows.length - rated, ...record },
      days,
      bestStreak,
      endings: [...endings.entries()].sort((a, b) => b[1].games - a[1].games || a[0].localeCompare(b[0])).map(([reason, ending]) => ({ reason, ...ending })),
      time,
      squares: Math.round(stats.squares * 10) / 10,
      sources,
      pieces,
      mates: mate,
      bestWin,
      rival: rivalEntry
        ? {
            person: rivalEntry[0],
            games: rivalEntry[1].games,
            wins: rivalEntry[1].wins,
            draws: rivalEntry[1].draws,
            losses: rivalEntry[1].losses,
          }
        : null,
      opponents: {
        count: opponents.size,
        some: ranked.slice(0, SOME_OPPONENTS).map(([id]) => id),
        top: ranked.slice(0, TOP_OPPONENTS).map(([id, met]) => ({ person: id, games: met.games })),
      },
      style: {
        towers: stats.towers,
        betrayals: stats.betrayals,
        traits: Object.fromEntries(
          STYLE_TRAITS.map((trait) => [trait, { mine: mine[trait], average: trait === 'night' ? null : averages[trait] }]),
        ) as WrappedPlayer['style']['traits'],
      },
      profile,
      training: {
        tried,
        puzzles,
        votes,
        lessons,
        puzzleRating: thin(puzzleRating),
        dailyDays: this.#dailyDays(userId).filter((day) => day.startsWith(`${WRAPPED.year}-`)),
        records: { storm: bestRun('storm'), streak: bestRun('streak') },
      },
      arena: {
        played: arenas.length,
        best: bestArena ? { id: bestArena.id, rank: bestArena.rank!, startsAt: bestArena.startsAt, games: bestArena.games } : null,
      },
      achievements: earned.filter((id) => !milestone(id)),
      // The page presents them as had only in that year, which a streak can be in any.
      milestones: earned.filter((id) => milestone(id) && id !== 'dayByDay'),
    };
  }
}
