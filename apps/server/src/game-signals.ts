// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { legalMoves, type Color } from '@ligungi/engine';
import { FAIR_PLAY_DAYS, FAIR_PLAY_GAMES, type ModGameSignals, type PageSignalsExemption, type RhythmView } from '@ligungi/protocol';
import type { Db } from './db.ts';
import { timeControlOf, type GameRow } from './game-history.ts';
import { rhythmOf } from './rhythm.ts';
import type { GameRoom, MoveTime, SeatSignals } from './room.ts';

const DAY_MS = 86_400_000;

type SignalRow = {
  game_id: string;
  color: Color;
  user_id: string;
  ended_at: number | null;
  move_times: string;
  moves: number | null;
  measured: number | null;
  median_ms: number | null;
  variation: number | null;
  band: number | null;
  correlation: number | null;
  regular: number | null;
  leaves: number;
  away_ms: number;
  untrusted: number;
  screen_reader: number;
  typed: number;
};

/** One game's signals as the player downloads them with their data. */
export interface GameSignalsExport {
  readonly moveTimes: ReadonlyArray<{ readonly ply: number; readonly thinkMs: number; readonly timeTrouble: boolean }>;
  readonly rhythm: RhythmView | null;
  readonly pageLeaves: number;
  readonly awayMs: number;
  readonly untrustedPresses: number;
  readonly exempt: readonly PageSignalsExemption[];
}

/** The stored think times; anything unreadable counts as none, so a bad row never blocks a game. */
const timesFrom = (text: string): SeatSignals['times'] => {
  try {
    const value = JSON.parse(text) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter(
      (entry): entry is MoveTime => Array.isArray(entry) && (entry.length === 3 || entry.length === 4) && entry.every((n) => typeof n === 'number'),
    );
  } catch {
    return [];
  }
};

const exemptOf = (row: Pick<SignalRow, 'screen_reader' | 'typed'>): PageSignalsExemption[] => [
  ...(row.screen_reader ? (['screenReader'] as const) : []),
  ...(row.typed ? (['typed'] as const) : []),
];

const rhythmFrom = (row: SignalRow): RhythmView | null =>
  row.moves === null
    ? null
    : {
        moves: row.moves,
        measured: row.measured ?? 0,
        medianMs: row.median_ms ?? 0,
        variation: row.variation ?? 0,
        band: row.band ?? 0,
        correlation: row.correlation,
        regular: row.regular === null ? null : row.regular === 1,
      };

/**
 * The fair play signals of rated live games, one row per game and player with an account (`game_signals`): the think
 * time of each of their moves in the play phase and the rhythm measured from it once the game ended, and what their
 * page reported during their own turns. Kept `FAIR_PLAY_DAYS` days after the game ended, then deleted (the game stays);
 * deleted with the account. Only the moderators read them.
 */
export class GameSignals {
  readonly #db: Db;
  readonly #now: () => number;

  constructor(db: Db, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  /** What was kept of a game being played, to go on from after a restart. */
  load(gameId: string): Record<Color, SeatSignals> | null {
    const rows = this.#db.prepare('select * from game_signals where game_id = ?').all(gameId) as SignalRow[];
    if (rows.length === 0) return null;
    const seat = (color: Color): SeatSignals => {
      const row = rows.find((entry) => entry.color === color);
      return {
        times: row ? timesFrom(row.move_times) : [],
        leaves: row?.leaves ?? 0,
        awayMs: row?.away_ms ?? 0,
        untrusted: row?.untrusted ?? 0,
        exempt: new Set(row ? exemptOf(row) : []),
      };
    };
    return { white: seat('white'), black: seat('black') };
  }

  #write(room: GameRoom, final: boolean): void {
    const signals = room.signals;
    if (!signals) return;
    const statement = this.#db.prepare(
      `insert into game_signals (game_id, color, user_id, ended_at, move_times, moves, measured, median_ms, variation, band, correlation, regular,
         leaves, away_ms, untrusted, screen_reader, typed)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (game_id, color) do update set ended_at = excluded.ended_at, move_times = excluded.move_times, moves = excluded.moves,
         measured = excluded.measured, median_ms = excluded.median_ms, variation = excluded.variation, band = excluded.band,
         correlation = excluded.correlation, regular = excluded.regular, leaves = excluded.leaves, away_ms = excluded.away_ms,
         untrusted = excluded.untrusted, screen_reader = excluded.screen_reader, typed = excluded.typed`,
    );
    for (const color of ['white', 'black'] as const) {
      const userId = room.seats[color].userId;
      if (!userId) continue;
      const seat = signals[color];
      const rhythm = final ? this.#rhythm(room, seat) : null;
      statement.run(
        room.id,
        color,
        userId,
        final ? room.endedAt : null,
        JSON.stringify(seat.times),
        rhythm?.moves ?? null,
        rhythm?.measured ?? null,
        rhythm?.medianMs ?? null,
        rhythm?.variation ?? null,
        rhythm?.band ?? null,
        rhythm?.correlation ?? null,
        rhythm === null || rhythm.regular === null ? null : Number(rhythm.regular),
        seat.leaves,
        seat.awayMs,
        seat.untrusted,
        Number(seat.exempt.has('screenReader')),
        Number(seat.exempt.has('typed')),
      );
    }
    room.signalsChanged = false;
  }

  /**
   * The complexity of each position is how many legal moves it offered, counted as each move was played: counting them
   * all when the game ends would hold every other game meanwhile.
   */
  #rhythm(room: GameRoom, seat: SeatSignals): RhythmView {
    const positions = room.game.positions;
    return rhythmOf(
      seat.times.flatMap(([ply, thinkMs, trouble, options]) => {
        const position = positions[ply];
        return position ? [{ thinkMs, complexity: options ?? legalMoves(position).length, timeTrouble: trouble === 1 }] : [];
      }),
    );
  }

  /** A game being played: saved when its signals changed since the last time. */
  save(room: GameRoom): void {
    if (room.status === 'started' && room.signalsChanged) this.#write(room, false);
  }

  /** The game ended: the rhythm of each player is measured and kept with the rest. */
  finish(room: GameRoom): void {
    this.#write(room, true);
  }

  /** An aborted game says nothing about anyone. */
  drop(gameId: string): void {
    this.#db.prepare('delete from game_signals where game_id = ?').run(gameId);
  }

  /** A player's latest rated live games with signals, for the moderators' card, with the moves either side made in time trouble. */
  forPlayer(userId: string): ModGameSignals[] {
    const rows = this.#db
      .prepare(
        `select game_signals.*, games.mode, games.clock_initial, games.clock_increment, games.clock_byoyomi, games.clock_periods,
           games.white_name, games.black_name
         from game_signals join games on games.id = game_signals.game_id
         where game_signals.user_id = ? and game_signals.ended_at is not null
         order by game_signals.ended_at desc limit ?`,
      )
      .all(userId, FAIR_PLAY_GAMES) as unknown as Array<SignalRow & GameRow>;
    const times = this.#db.prepare('select move_times from game_signals where game_id = ?');
    const trouble = (gameId: string): number[] =>
      (times.all(gameId) as Array<Pick<SignalRow, 'move_times'>>)
        .flatMap((row) => timesFrom(row.move_times).flatMap(([ply, , inTrouble]) => (inTrouble === 1 ? [ply] : [])))
        .sort((a, b) => a - b);
    return rows.map((row) => ({
      id: row.game_id,
      endedAt: row.ended_at!,
      mode: row.mode,
      timeControl: timeControlOf(row),
      color: row.color,
      opponent: row.color === 'white' ? row.black_name : row.white_name,
      rhythm: rhythmFrom(row),
      leaves: row.leaves,
      awayMs: row.away_ms,
      untrusted: row.untrusted,
      exempt: exemptOf(row),
      trouble: trouble(row.game_id),
    }));
  }

  /** The account's own signals, by game, for its data download. */
  exportFor(userId: string): Map<string, GameSignalsExport> {
    const rows = this.#db.prepare('select * from game_signals where user_id = ?').all(userId) as SignalRow[];
    return new Map(
      rows.map((row) => [
        row.game_id,
        {
          moveTimes: timesFrom(row.move_times).map(([ply, thinkMs, trouble]) => ({ ply, thinkMs, timeTrouble: trouble === 1 })),
          rhythm: rhythmFrom(row),
          pageLeaves: row.leaves,
          awayMs: row.away_ms,
          untrustedPresses: row.untrusted,
          exempt: exemptOf(row),
        },
      ]),
    );
  }

  /** Deletes the signals of games that ended more than `FAIR_PLAY_DAYS` days ago. */
  sweep(): void {
    this.#db.prepare('delete from game_signals where ended_at is not null and ended_at < ?').run(this.#now() - FAIR_PLAY_DAYS * DAY_MS);
  }
}
