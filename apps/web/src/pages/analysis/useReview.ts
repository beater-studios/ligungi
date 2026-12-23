// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { legalMoves, moveToString, toFen, type Move, type Outcome, type Position } from '@ligungi/engine';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore } from '../../core/store.ts';
import { session } from '../../core/session.ts';
import type { EvaluationBlock } from '../../game/fairPlay.ts';
import { komugiActionOf, komugiCanStart, komugiPlays } from '../../komugi/bridge.ts';
import type { KomugiFailure } from '../../komugi/client.ts';
import {
  CLOSE_PLAYOUTS,
  QUICK_PLAYOUTS,
  closeRounds,
  endedEarly,
  markCounts,
  reviewable,
  reviewMarks,
  reviewScores,
  searched,
  wonFor,
  type Mark,
  type ReviewPoint,
  type ReviewPoints,
  type Settled,
} from '../../komugi/review.ts';
import { failureReason, type FailureReason } from '../computer/computerOptions.ts';
import type { MateRequest } from './mateSearch.worker.ts';
import type { Evaluation, EvaluationUnavailable } from './useEvaluation.ts';

/** The reasons the evaluation gives that keep Komugi off everywhere, not only at the position shown. */
const SITE_WIDE: ReadonlySet<EvaluationUnavailable> = new Set(['arena', 'missing', 'unreachable', 'unsupported', 'insecure', 'simd']);

/**
 * Open to moderators only while its marks are checked against what strong players think of real games; then to everyone.
 */
export const REVIEW_OPEN = false;

export const useReviewOpen = (): boolean => {
  const { moderator } = useStore(session);
  return REVIEW_OPEN || moderator;
};

/** The reviews kept in the browser: the last ones asked for, finished or not. */
const STORAGE = 'ligungi.komugiReviews';
const KEPT = 20;
/** The shape of what is kept: a review kept in another one starts over. */
const STORED_VERSION = 3;

/**
 * White's, the draw's and Black's chances and the simulations; then either the move played (its three chances and its
 * visits) or how the review settled the position (`SETTLED_CODE`).
 */
type StoredPoint = readonly number[];
const SETTLED_CODE: Readonly<Record<Settled, number>> = { mate: 1, forced: 2 };

/** How deep the review looks for a mate where Komugi played at once: the mates Komugi itself sees without searching. */
const MATE_DEPTH = 2;
/** A mate search that takes longer than this proves nothing. */
const MATE_MS = 15_000;

/**
 * Whether the side to move has a forced mate within `MATE_DEPTH` moves, searched apart from the page and Komugi; a
 * review that stops ends the search with it.
 */
const proveMate = (position: Position, signal: AbortSignal): Promise<boolean> =>
  new Promise((resolve) => {
    const worker = new Worker(new URL('./mateSearch.worker.ts', import.meta.url), { type: 'module' });
    const finish = (found: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      worker.terminate();
      resolve(found);
    };
    const stop = () => finish(false);
    const timer = setTimeout(stop, MATE_MS);
    signal.addEventListener('abort', stop);
    worker.addEventListener('message', ({ data }: MessageEvent<unknown>) => finish(data !== null));
    const request: MateRequest = { fen: toFen(position), depth: MATE_DEPTH };
    worker.postMessage(request);
  });

interface StoredReview {
  readonly v: number;
  readonly key: string;
  readonly model: string;
  readonly points: readonly (StoredPoint | null)[];
  /** Both passes are over. */
  readonly done: boolean;
}

const readAll = (): StoredReview[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? '[]');
    return Array.isArray(parsed)
      ? (parsed as StoredReview[]).filter((one) => one?.v === STORED_VERSION && typeof one.key === 'string' && Array.isArray(one.points))
      : [];
  } catch {
    return [];
  }
};

const pack = (points: ReviewPoints): StoredReview['points'] =>
  points.map((point) => {
    if (!point) return null;
    const own = [point.chances.white, point.chances.draw, point.chances.black, point.playouts];
    if (point.settled) return [...own, SETTLED_CODE[point.settled]];
    return point.played ? [...own, point.played.chances.white, point.played.chances.draw, point.played.chances.black, point.played.visits] : own;
  });

const unpack = (points: StoredReview['points'], length: number): ReviewPoint[] | null => {
  if (points.length !== length) return null;
  return points.map((p) =>
    p
      ? {
          chances: { white: p[0]!, draw: p[1]!, black: p[2]! },
          playouts: p[3]!,
          played: p.length >= 8 ? { chances: { white: p[4]!, draw: p[5]!, black: p[6]! }, visits: p[7]! } : null,
          ...(p.length === 5 ? { settled: p[4] === SETTLED_CODE.mate ? ('mate' as const) : ('forced' as const) } : {}),
        }
      : null,
  ) as ReviewPoint[];
};

const save = (review: StoredReview): void => {
  try {
    const others = readAll().filter((one) => one.key !== review.key);
    localStorage.setItem(STORAGE, JSON.stringify([review, ...others].slice(0, KEPT)));
  } catch {
    // A full or blocked storage only means it is not kept for next time.
  }
};

export type ReviewStage = 'idle' | 'quick' | 'close' | 'done';

export interface ReviewProgress {
  readonly pass: 1 | 2;
  readonly done: number;
  readonly total: number;
}

export interface ReviewInput {
  readonly evaluation: Evaluation;
  readonly start: Position;
  readonly moves: readonly Move[];
  readonly positions: readonly Position[];
  readonly outcome: Outcome | null;
  /**
   * Held by the page, which also pauses the evaluation of the position shown with it: both then change in the same
   * render, so the two never ask Komugi at once.
   */
  readonly running: boolean;
  readonly setRunning: (running: boolean) => void;
}

/** Komugi's review of the whole game: two passes over its positions, kept in the browser and taken up where it stopped. */
export const useReview = ({ evaluation, start, moves, positions, outcome, running, setRunning }: ReviewInput) => {
  const open = useReviewOpen();
  const key = useMemo(() => [toFen(start), ...moves.map(moveToString)].join(' '), [start, moves]);
  const model = evaluation.review.model;
  const [points, setPoints] = useState<{ readonly key: string; readonly value: ReviewPoints; readonly done: boolean } | null>(null);
  const [wanted, setWanted] = useState(false);
  const [progress, setProgress] = useState<ReviewProgress | null>(null);
  const [failure, setFailure] = useState<FailureReason | null>(null);
  const runs = useRef(0);

  // What this browser kept of the game, read again whenever the game or the model changes.
  useEffect(() => {
    setFailure(null);
    if (!model) return setPoints((known) => (known?.key === key ? known : null));
    const stored = readAll().find((one) => one.key === key && one.model === model);
    const value = stored ? unpack(stored.points, positions.length) : null;
    setPoints(value && stored ? { key, value, done: stored.done } : null);
  }, [key, model]);

  const blocked: EvaluationBlock | null = useMemo(() => evaluation.review.blocked(positions), [evaluation.review.blocked, positions]);
  const can = open && komugiPlays(start) && positions.some((position) => position.phase === 'play') && !blocked;
  // Whatever the position shown: the review does not depend on whether Komugi can judge that one.
  const ready = can && evaluation.review.ready;
  // Why Komugi cannot start at all here (the browser, the server, the Arena), which the review waits on.
  const unavailable = evaluation.on && evaluation.unavailable && SITE_WIDE.has(evaluation.unavailable) ? evaluation.unavailable : null;

  useEffect(() => {
    if (!running || !ready || !model) return;
    const run = ++runs.current;
    const live = () => runs.current === run;
    const ended = new AbortController();
    const over = outcome !== null;
    const judged = reviewable(positions, over);
    const value: (ReviewPoint | null)[] = points?.key === key ? [...points.value] : positions.map(() => null);
    const keep = (done: boolean) => {
      save({ v: STORED_VERSION, key, model, points: pack(value), done });
      setPoints({ key, value: [...value], done });
    };
    const judge = async (index: number, playouts: number): Promise<'done' | 'stopped' | KomugiFailure> => {
      const analyst = evaluation.review.analyst();
      if (!analyst) return 'stopped';
      const position = positions[index]!;
      const move = moves[index];
      const action = move && komugiCanStart(position) ? komugiActionOf(position, move) : null;
      let last: ReviewPoint | null = null;
      const result = await analyst.analyse(
        { position, start, moves: moves.slice(0, index) },
        playouts,
        (seen) => {
          const played = action === null ? undefined : seen.roots?.find((root) => root.action === action);
          last = { chances: seen.chances, playouts: seen.playouts, played: played ? { chances: played.chances, visits: played.visits } : null };
        },
        true,
      );
      if (!live()) return 'stopped';
      if (typeof result === 'object') return result;
      if (result === 'cancelled' || !last) return 'stopped';
      value[index] = await settle(position, last, playouts);
      return live() ? 'done' : 'stopped';
    };
    // Komugi played at once (a single move, or a mate it sees): its value there is only a guess.
    const settle = async (position: Position, point: ReviewPoint, playouts: number): Promise<ReviewPoint> => {
      if (position.phase !== 'play' || !endedEarly(point, playouts)) return point;
      if (legalMoves(position).length === 1) return { ...point, played: null, settled: 'forced' };
      return (await proveMate(position, ended.signal)) ? { chances: wonFor(position.turn), playouts: point.playouts, played: null, settled: 'mate' } : point;
    };
    const pass = async (pass: 1 | 2, wanted: readonly number[], playouts: number) => {
      const todo = wanted.filter((index) => !searched(value[index], playouts));
      for (const [done, index] of todo.entries()) {
        setProgress({ pass, done, total: todo.length });
        const result = await judge(index, playouts);
        if (result !== 'done') return result;
        keep(false);
      }
      return 'done' as const;
    };
    void (async () => {
      const first = await pass(
        1,
        judged.flatMap((yes, index) => (yes ? [index] : [])),
        QUICK_PLAYOUTS,
      );
      let second: Awaited<ReturnType<typeof pass>> = first;
      if (first === 'done') {
        second = 'done';
        await closeRounds(positions, value, outcome, async (todo) => {
          second = await pass(2, todo, CLOSE_PLAYOUTS);
          return second === 'done';
        });
      }
      if (!live()) return;
      if (second === 'done') keep(true);
      else if (typeof second === 'object') setFailure(failureReason(second));
      setRunning(false);
      setProgress(null);
    })();
    return () => {
      runs.current++;
      ended.abort();
      evaluation.review.analyst()?.stop();
    };
  }, [running, ready, key, model]);

  // A game that changes (a move played or taken back) stops a review under way: it was of another game.
  useEffect(() => {
    setRunning(false);
    setProgress(null);
  }, [key]);

  // Asked for before Komugi was ready (from the end of a game, or with the evaluation off): it starts once it is.
  useEffect(() => {
    if (wanted && ready) {
      setWanted(false);
      setRunning(true);
    }
  }, [wanted, ready]);

  const shown = points?.key === key ? points : null;
  const marks = useMemo(() => (shown?.done ? reviewMarks(positions, shown.value, outcome) : new Map<number, Mark>()), [shown, positions, outcome]);
  return {
    /** Whether a review can be asked for here at all. */
    available: can,
    blocked,
    unavailable,
    running,
    waiting: wanted && !ready,
    progress,
    failure,
    /** Some positions are judged, but not all: the review can go on from there. */
    partial: Boolean(shown && !shown.done && shown.value.some(Boolean)),
    done: Boolean(shown?.done),
    scores: shown ? reviewScores(shown.value, outcome) : null,
    marks,
    counts: shown?.done ? markCounts(positions, marks) : null,
    start: () => {
      setFailure(null);
      if (!evaluation.on) evaluation.setOn(true);
      if (ready) setRunning(true);
      else setWanted(true);
    },
    stop: () => {
      setWanted(false);
      setRunning(false);
      setProgress(null);
    },
  };
};

export type Review = ReturnType<typeof useReview>;
