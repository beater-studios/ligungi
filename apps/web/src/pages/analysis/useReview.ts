// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { legalMoves, moveToString, toFen, type Move, type Outcome, type Position } from '@ligungi/engine';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore } from '../../core/store.ts';
import { session } from '../../core/session.ts';
import type { EvaluationBlock } from '../../game/fairPlay.ts';
import { komugiPlays } from '../../komugi/bridge.ts';
import type { AnalysisInput } from '../../komugi/analyst.ts';
import type { KomugiFailure } from '../../komugi/client.ts';
import {
  afterBest,
  endedEarly,
  markCounts,
  playoutsLeft,
  resultOf,
  reviewable,
  reviewMarks,
  reviewPlayouts,
  reviewScores,
  searched,
  toCompare,
  wonFor,
  type Judged,
  type Mark,
  type ReviewPoint,
  type ReviewPoints,
  type Settled,
} from '../../komugi/review.ts';
import { failureReason, type FailureReason } from '../computer/computerOptions.ts';
import type { MateRequest } from './mateSearch.worker.ts';
import type { Evaluation, EvaluationUnavailable } from './useEvaluation.ts';

/** The reasons the evaluation gives that keep Komugi off everywhere, not only at the position shown. */
const SITE_WIDE: ReadonlySet<EvaluationUnavailable> = new Set(['rest', 'missing', 'unreachable', 'unsupported', 'insecure', 'simd']);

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
/**
 * The shape of what is kept, and how the review values a move: a review kept by another version starts over. 5: each
 * position valued by the move Komugi chooses, and a costly move compared with that one.
 */
const STORED_VERSION = 5;

/** White's, the draw's and Black's chances, the simulations and how the review settled the position (its place in `SETTLED`). */
type StoredJudged = readonly [white: number, draw: number, black: number, playouts: number, settled: number];
/** A position, the move Komugi chooses there and the position after that move. */
type StoredPoint = readonly [StoredJudged, best?: string | null, alternative?: StoredJudged];
const SETTLED: readonly (Settled | null)[] = [null, 'mate', 'forced', 'over'];

/** How deep the review looks for a mate where Komugi played at once: the mates Komugi itself sees without searching. */
const MATE_DEPTH = 2;
/** A mate search that takes longer than this proves nothing. */
const MATE_MS = 15_000;

/** The time left follows the pace of the last searches, since the computer may get busier or freer; before `PACE_FROM` there is none. */
const PACE_OVER = 10;
const PACE_FROM = 3;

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
  /** Every position is judged. */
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

const packJudged = ({ chances: { white, draw, black }, playouts, settled }: Judged): StoredJudged => [
  white,
  draw,
  black,
  playouts,
  SETTLED.indexOf(settled ?? null),
];

const unpackJudged = ([white, draw, black, playouts, code]: StoredJudged): Judged => {
  const settled = SETTLED[code];
  return { chances: { white, draw, black }, playouts, ...(settled ? { settled } : {}) };
};

const pack = (points: ReviewPoints): StoredReview['points'] =>
  points.map((point) => {
    if (!point) return null;
    if (point.alternative) return [packJudged(point), point.best ?? null, packJudged(point.alternative)];
    return point.best === undefined ? [packJudged(point)] : [packJudged(point), point.best];
  });

const unpack = (points: StoredReview['points'], length: number): ReviewPoints | null => {
  if (points.length !== length) return null;
  return points.map((point) => {
    if (!point) return null;
    const [own, best, alternative] = point;
    return { ...unpackJudged(own), ...(best ? { best } : {}), ...(alternative ? { alternative: unpackJudged(alternative) } : {}) };
  });
};

const save = (review: StoredReview): void => {
  try {
    const others = readAll().filter((one) => one.key !== review.key);
    localStorage.setItem(STORAGE, JSON.stringify([review, ...others].slice(0, KEPT)));
  } catch {
    // A full or blocked storage only means it is not kept for next time.
  }
};

export interface ReviewProgress {
  /** The positions looked at, of all the ones Komugi judges. */
  readonly done: number;
  readonly total: number;
  /** The minutes left, 0 for less than one; `null` until there is a pace to tell them from. */
  readonly minutes: number | null;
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

/**
 * Komugi's review of the whole game: one search per position and one more per move that looks costly, kept in the
 * browser and taken up where it stopped.
 */
export const useReview = ({ evaluation, start, moves, positions, outcome, running, setRunning }: ReviewInput) => {
  const open = useReviewOpen();
  const key = useMemo(() => [toFen(start), ...moves.map(moveToString)].join(' '), [start, moves]);
  const model = evaluation.review.model;
  const [points, setPoints] = useState<{ readonly key: string; readonly value: ReviewPoints; readonly done: boolean } | null>(null);
  const [wanted, setWanted] = useState(false);
  const [progress, setProgress] = useState<ReviewProgress | null>(null);
  const [failure, setFailure] = useState<FailureReason | null>(null);
  const runs = useRef(0);
  // The rule as it stands now, for a review that goes on while a game starts or moves on.
  const blockedNow = useRef(evaluation.review.blocked);
  blockedNow.current = evaluation.review.blocked;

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
    const judged = reviewable(positions, outcome !== null);
    const value: (ReviewPoint | null)[] = points?.key === key ? [...points.value] : positions.map(() => null);
    /** `later`: something was left out that another review can add, so it is not kept as finished. */
    const keep = (done: boolean, later = false) => {
      save({ v: STORED_VERSION, key, model, points: pack(value), done: done && !later });
      setPoints({ key, value: [...value], done });
    };
    const pace: { readonly ms: number; readonly playouts: number }[] = [];
    const minutesLeft = (playouts: number): number | null => {
      if (pace.length < PACE_FROM) return null;
      const last = pace.slice(-PACE_OVER);
      const perPlayout = last.reduce((sum, { ms }) => sum + ms, 0) / last.reduce((sum, one) => sum + one.playouts, 0);
      const ms = playouts * perPlayout;
      return ms < 60_000 ? 0 : Math.round(ms / 60_000);
    };
    /** Judges a position with one search, and says which move Komugi chooses there. */
    const look = async (input: AnalysisInput): Promise<ReviewPoint | 'stopped' | KomugiFailure> => {
      const analyst = evaluation.review.analyst();
      if (!analyst) return 'stopped';
      const playouts = reviewPlayouts(input.position);
      const from = performance.now();
      let last: ReviewPoint | null = null;
      const result = await analyst.analyse(input, playouts, (seen) => {
        const best = seen.line[0];
        last = { chances: seen.value, playouts: seen.playouts, ...(best ? { best: moveToString(best) } : {}) };
      });
      if (!live()) return 'stopped';
      if (typeof result === 'object') return result;
      if (result === 'cancelled' || !last) return 'stopped';
      const point = await settle(input.position, last, playouts);
      pace.push({ ms: performance.now() - from, playouts });
      return live() ? point : 'stopped';
    };
    // Komugi played at once (a single move, or a mate it sees): its value there is only a guess.
    const settle = async (position: Position, point: ReviewPoint, playouts: number): Promise<ReviewPoint> => {
      if (position.phase !== 'play' || !endedEarly(point, playouts)) return point;
      if (legalMoves(position).length === 1) return { ...point, settled: 'forced' };
      return (await proveMate(position, ended.signal)) ? { chances: wonFor(position.turn), playouts: point.playouts, settled: 'mate' } : point;
    };
    /**
     * The position after Komugi's move from position `index`, judged as the one after the move played was; `null` when
     * fair play leaves it out: the game reviewed may be free while this other line comes near a game in progress.
     */
    const lookAfterBest = async (index: number, best: string): Promise<Judged | 'stopped' | KomugiFailure | null> => {
      const game = afterBest(start, moves, index, best);
      if (blockedNow.current(game.positions)) return null;
      if (game.outcome) return { chances: resultOf(game.outcome), playouts: 0, settled: 'over' };
      const seen = await look({ position: game.position, start, moves: game.moves });
      if (typeof seen === 'string' || 'code' in seen) return seen;
      const { best: _reply, ...judged } = seen;
      return judged;
    };
    let leftOut = false;
    /** A costly move, with the position after Komugi's own move judged too. */
    const compare = async (index: number): Promise<ReviewPoint | 'stopped' | KomugiFailure> => {
      const point = value[index]!;
      const alternative = await lookAfterBest(index, point.best!);
      if (!alternative) {
        leftOut = true;
        return point;
      }
      return typeof alternative === 'string' || 'code' in alternative ? alternative : { ...point, alternative };
    };
    /**
     * Looks at the positions in order, and compares each costly move as soon as it is known to be one, so the marks
     * come along the way. Each point is kept as it comes; whatever is not a point ends the review there.
     */
    const goOver = async (): Promise<'done' | 'stopped' | KomugiFailure> => {
      const total = judged.filter(Boolean).length;
      const left = judged.flatMap((yes, index) => (yes && !searched(value[index], reviewPlayouts(positions[index]!)) ? [index] : []));
      // Once each: one left out, or whose search settled nothing, would come back forever.
      const compared = new Set<number>();
      for (;;) {
        const game = { positions, moves, points: value, outcome };
        const waiting = toCompare(game).filter((index) => !compared.has(index));
        const costly = waiting[0];
        const index = costly ?? left[0];
        if (index === undefined) return 'done';
        setProgress({ done: total - left.length, total, minutes: minutesLeft(playoutsLeft(game, left, waiting)) });
        const point = await (costly === undefined ? look({ position: positions[index]!, start, moves: moves.slice(0, index) }) : compare(index));
        if (typeof point === 'string' || 'code' in point) return point as 'stopped' | KomugiFailure;
        if (costly === undefined) left.shift();
        else compared.add(index);
        value[index] = point;
        keep(false);
      }
    };
    void (async () => {
      const result = await goOver();
      if (!live()) return;
      if (result === 'done') keep(true, leftOut);
      else if (typeof result === 'object') setFailure(failureReason(result));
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
    setWanted(false);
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
  const marks = useMemo(
    () => (shown ? reviewMarks({ positions, moves, points: shown.value, outcome }) : new Map<number, Mark>()),
    [shown, positions, moves, outcome],
  );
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
    /** The marks found so far: a move has its own once it is compared. */
    marks,
    counts: shown && (shown.done || marks.size > 0) ? markCounts(positions, marks) : null,
    start: () => {
      if (!can) return;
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
