// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Komugi as an analyst: it judges the position shown, with the chances it gives each side, the line it expects and its
// best moves, updated while it searches. It runs in the player's browser, like the opponent in `client.ts`.

import { KomugiClient } from '@komugi-ai/engine';
import type { RootMoveStat, WorkerProgressEvent } from '@komugi-ai/engine';
import type { Move, Position } from '@ligungi/engine';
import { KOMUGI_RULES, komugiLineToLigungi, komugiPlays, komugiReplyMapper, komugiSearchInput, type KomugiPosition } from './bridge.ts';
import { loadClient, type KomugiFailure, type KomugiLoad, type KomugiPlayerOptions } from './client.ts';

/** The chances of each result, from 0 to 1. */
export interface Chances {
  readonly white: number;
  readonly draw: number;
  readonly black: number;
}

/** White's expected score: a win counts as 1 and a draw as half. */
export const whiteScore = ({ white, draw }: Chances): number => white + draw / 2;

export interface JudgedMove {
  /** One move, or a placement and the `done` that goes with it. */
  readonly moves: readonly Move[];
  /** `null` when the search did not look into it. */
  readonly chances: Chances | null;
}

/** A move from the position searched, by Komugi's action, with what the search found of it. */
export interface RootValue {
  readonly action: number;
  readonly visits: number;
  readonly chances: Chances;
}

export interface KomugiEvaluation {
  /** The mean over every move the search tried, weighted by its visits. */
  readonly chances: Chances;
  /**
   * The position's value: that of the move Komugi chooses, the first of `best`, or the root's mean while it has looked
   * into no move.
   */
  readonly value: Chances;
  readonly playouts: number;
  /** The line Komugi expects from here; once the search is over, it starts with the move Komugi chooses. */
  readonly line: readonly Move[];
  /** Its best moves, the one it chooses first. */
  readonly best: readonly JudgedMove[];
  /** Every move the search looked at, the one Komugi chooses first, when asked for (`roots` in `analyse`). */
  readonly roots?: readonly RootValue[];
}

/** The position to judge, and the game that led to it: repetitions depend on it. */
export interface AnalysisInput {
  readonly position: Position;
  readonly start: Position;
  readonly moves: readonly Move[];
}

/** `done`: the search reached its ceiling. `cancelled`: another position took its place, or the analysis stopped. */
export type AnalysisResult = 'done' | 'cancelled' | KomugiFailure;

/** How many of the best moves are shown. */
export const BEST_MOVES = 3;
/** More root moves than any position has, so a search gives them all: the one Komugi plays in the end can be any of them. */
const ALL_ROOTS = 10_000;
const PROGRESS_MS = 500;

interface Job {
  readonly input: AnalysisInput;
  readonly ceiling: number;
  readonly roots: boolean;
  readonly onUpdate: (evaluation: KomugiEvaluation) => void;
  readonly settle: (result: AnalysisResult) => void;
}

type Wdl = readonly number[];

/** What a search says of a position, read into ligungi's moves and White's point of view. */
const reader = (position: KomugiPosition) => {
  const reply = komugiReplyMapper(position);
  const chances = ([win = 0, draw = 0, loss = 0]: Wdl): Chances =>
    position.turn === 'white' ? { white: win, draw, black: loss } : { white: loss, draw, black: win };
  let known = { pv: '', line: [] as readonly Move[] };
  // Following a line builds every move of each of its positions, so it is followed again only when it changes.
  const line = (pv: readonly string[]): readonly Move[] => {
    const key = pv.join(' ');
    if (key !== known.pv) known = { pv: key, line: komugiLineToLigungi(position, pv) };
    return known.line;
  };
  const moves = (action: number): readonly Move[] => {
    try {
      return reply({ action }).moves;
    } catch {
      return [];
    }
  };
  const best = (stats: readonly RootMoveStat[]): readonly JudgedMove[] =>
    stats
      .slice(0, BEST_MOVES)
      .map(({ action, visits, wdlMean }) => ({ moves: moves(action), chances: visits > 0 ? chances(wdlMean) : null }))
      .filter((judged) => judged.moves.length > 0);
  const value = (rootWdl: Wdl, stats: readonly RootMoveStat[]): Chances => {
    const chosen = stats[0];
    return chances(chosen && chosen.visits > 0 ? chosen.wdlMean : rootWdl);
  };
  const roots = (stats: readonly RootMoveStat[]): readonly RootValue[] =>
    stats.map(({ action, visits, wdlMean }) => ({ action, visits, chances: chances(wdlMean) }));
  return { chances, line, moves, best, value, roots };
};

/**
 * The root moves with the one Komugi plays first. The engine ranks them as it picks that one, but at the very end it
 * can still drop its first for another, when it sees a reply that wins at once: only the reply's action says so.
 */
const chosenFirst = (stats: readonly RootMoveStat[], action: number): readonly RootMoveStat[] => {
  const chosen = stats.find((one) => one.action === action);
  return chosen && chosen !== stats[0] ? [chosen, ...stats.filter((one) => one !== chosen)] : stats;
};

/**
 * Judges one position at a time: asking for another one drops the search under way, which ends on its own instead of
 * taking its worker down, so the next search starts at once.
 */
export class KomugiAnalyst {
  readonly #options: KomugiPlayerOptions;
  #load: KomugiLoad | null = null;
  #ready: KomugiClient | KomugiFailure | null = null;
  /** The position wanted now. */
  #job: Job | null = null;
  /** The search in the engine: its job, and how its progress is read. */
  #searching: { readonly job: Job; readonly onProgress: (event: WorkerProgressEvent) => void } | null = null;
  #running = false;
  #disposed = false;

  constructor(options: KomugiPlayerOptions) {
    this.#options = options;
  }

  /**
   * Judges a position with up to `ceiling` simulations; `onUpdate` hears each step, the last one included. With `roots`,
   * the last step also says what the search found of every move from the position.
   */
  analyse(input: AnalysisInput, ceiling: number, onUpdate: (evaluation: KomugiEvaluation) => void, roots = false): Promise<AnalysisResult> {
    this.stop();
    if (this.#disposed) return Promise.resolve('cancelled');
    return new Promise((resolve) => {
      this.#job = { input, ceiling, roots, onUpdate, settle: resolve };
      void this.#run();
    });
  }

  /** Drops the position being judged, if any. */
  stop(): void {
    const job = this.#job;
    this.#job = null;
    job?.settle('cancelled');
    if (this.#searching && this.#ready instanceof KomugiClient) this.#ready.moveNow();
  }

  /** After a failure: the next search loads the model, or starts the engine, again. */
  retry(): void {
    if (this.#ready instanceof KomugiClient) {
      if (this.#ready.state === 'failed') this.#ready.retry();
    } else if (this.#ready) {
      this.#ready = null;
      this.#load = null;
    }
  }

  dispose(): void {
    this.stop();
    this.#disposed = true;
    this.#load?.stop();
    if (this.#ready instanceof KomugiClient) this.#ready.dispose();
  }

  async #run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    while (this.#job && !this.#disposed) {
      const job = this.#job;
      const result = await this.#search(job);
      // Replaced meanwhile: it was settled then, and the loop goes on with the new one.
      if (this.#job !== job) continue;
      this.#job = null;
      job.settle(result);
    }
    this.#running = false;
  }

  async #search(job: Job): Promise<AnalysisResult> {
    const { position, start, moves } = job.input;
    const live = () => this.#job === job && !this.#disposed;
    try {
      if (!komugiPlays(position)) return { code: 'bridge-error', message: 'Komugi does not play this position' };
      const search = komugiSearchInput(position, moves, start);
      const client = await this.#client();
      if (!live()) return 'cancelled';
      if (!(client instanceof KomugiClient)) return client;
      const ready = await client.init();
      if (ready.status === 'failed') return { code: ready.failure.code, message: ready.failure.message, stage: 'init' };
      this.#options.onLoad?.({ stage: 'ready' });
      if (!live()) return 'cancelled';
      const read = reader(position);
      let line: readonly Move[] = [];
      const onProgress = ({ rootWdl, playouts, pv, topMoves = [] }: WorkerProgressEvent) => {
        line = read.line(pv);
        job.onUpdate({ chances: read.chances(rootWdl), value: read.value(rootWdl, topMoves), playouts, line, best: read.best(topMoves) });
      };
      this.#searching = { job, onProgress };
      const result = await client.analyze({
        ...search,
        rules: KOMUGI_RULES,
        batch: ready.info.batch,
        topN: ALL_ROOTS,
        nodeCeiling: job.ceiling,
        progressEveryMs: PROGRESS_MS,
      });
      this.#searching = null;
      if (!live()) return 'cancelled';
      if (result.status === 'failed') return { code: result.failure.code, message: result.failure.message };
      if (result.status === 'stopped') return 'cancelled';
      const { stats, topMoves = [], action } = result.reply;
      const ranked = chosenFirst(topMoves, action);
      // The reply has no line of its own: the last one heard stands while it still starts with the move chosen.
      const chosen = read.moves(action);
      const follows = chosen.length > 0 && chosen.every((move, index) => JSON.stringify(line[index]) === JSON.stringify(move));
      job.onUpdate({
        chances: read.chances(stats.rootWdl),
        value: read.value(stats.rootWdl, ranked),
        playouts: stats.playouts,
        line: follows ? line : chosen,
        best: read.best(ranked),
        ...(job.roots ? { roots: read.roots(ranked) } : {}),
      });
      return 'done';
    } catch (error) {
      this.#searching = null;
      return live() ? { code: 'bridge-error', message: error instanceof Error ? error.message : String(error) } : 'cancelled';
    }
  }

  #client(): Promise<KomugiClient | KomugiFailure> {
    this.#load ??= loadClient(this.#options, (ready) => (this.#ready = ready), {
      // Nothing is played here, so there is no reply to think ahead of.
      ponder: { enabled: false },
      onProgress: (event) => {
        const searching = this.#searching;
        if (searching && searching.job === this.#job) searching.onProgress(event);
      },
    });
    return this.#load.client;
  }
}
