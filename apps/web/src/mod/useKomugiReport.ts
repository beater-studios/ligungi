// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite, positionOptionsOf, type Color } from '@ligungi/engine';
import type { GameView, Me, ModGameSignals } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useStore } from '../core/store.ts';
import { engineRest } from '../game/engineRest.ts';
import { evaluationBlocked } from '../game/fairPlay.ts';
import { rememberedPlaying, type GameInProgress } from '../game/playing.ts';
import { replayGame } from '../game/replay.ts';
import { KomugiAnalyst, type KomugiEvaluation } from '../komugi/analyst.ts';
import { komugiPlays } from '../komugi/bridge.ts';
import { findKomugiAssets, komugiUnsupported, type KomugiUnsupported } from '../komugi/client.ts';
import {
  addSummaries,
  COMPARE_PLAYOUTS,
  comparePlan,
  EMPTY_SUMMARY,
  judgeMove,
  packCheck,
  summarize,
  unpackCheck,
  type CompareSummary,
  type MoveCheck,
  type PackedCheck,
} from '../komugi/compare.ts';
import { createKomugiWorker } from '../komugi/worker.ts';
import { failureReason, type FailureReason } from '../pages/computer/computerOptions.ts';
import { KOMUGI_COMPARE_KEY } from './komugiStore.ts';

/** How many of the player's latest games can be compared, and how many are offered first. */
export const REPORT_GAMES = [1, 3, 5, 10, 15, 20] as const;
export const DEFAULT_REPORT_GAMES = 5;

/** The method's version: a change in how moves are judged, or in what is kept, starts over. */
const REPORT_VERSION = 2;
/** Games kept, the latest compared first. */
const KEPT = 100;

interface StoredGame {
  readonly id: string;
  /** Komugi does not play this game (not Advanced with the rulebook draft). */
  readonly unsupported?: true;
  /** White's and Black's ratings at the game. */
  readonly ratings?: readonly [number | null, number | null];
  /** Moves of the play phase to compare. */
  readonly total?: number;
  readonly done?: boolean;
  readonly checks?: readonly PackedCheck[];
}

/** The results of one model: another model, or another version of the method, starts over. */
interface Stored {
  readonly v: number;
  readonly model: string;
  readonly games: readonly StoredGame[];
}

const EMPTY: Stored = { v: REPORT_VERSION, model: '', games: [] };

const isRating = (value: unknown): boolean => value === null || typeof value === 'number';

/** A game as `StoredGame` says: what is kept may be damaged, or from a page that wrote it otherwise. */
const isStoredGame = (value: unknown): value is StoredGame => {
  if (typeof value !== 'object' || value === null) return false;
  const { id, ratings, total, checks } = value as Readonly<Record<string, unknown>>;
  return (
    typeof id === 'string' &&
    (ratings === undefined || (Array.isArray(ratings) && ratings.length === 2 && ratings.every(isRating))) &&
    (total === undefined || typeof total === 'number') &&
    (checks === undefined || (Array.isArray(checks) && checks.every((check) => unpackCheck(check) !== null)))
  );
};

const readStored = (): Stored => {
  try {
    const parsed = JSON.parse(localStorage.getItem(KOMUGI_COMPARE_KEY) ?? 'null') as Partial<Stored> | null;
    if (parsed?.v !== REPORT_VERSION || typeof parsed.model !== 'string' || !Array.isArray(parsed.games)) return EMPTY;
    return { v: REPORT_VERSION, model: parsed.model, games: parsed.games.filter(isStoredGame) };
  } catch {
    return EMPTY;
  }
};

const writeStored = (stored: Stored): void => {
  try {
    localStorage.setItem(KOMUGI_COMPARE_KEY, JSON.stringify(stored));
  } catch {
    // A full or blocked storage only means it is not kept for next time.
  }
};

export type GameReport =
  | { readonly kind: 'unsupported' }
  | {
      readonly kind: 'checked';
      readonly ratings: Readonly<Record<Color, number | null>>;
      readonly total: number;
      readonly done: boolean;
      readonly checks: readonly MoveCheck[];
    };

const reportOf = (stored: StoredGame | undefined): GameReport | null => {
  if (!stored) return null;
  if (stored.unsupported) return { kind: 'unsupported' };
  const checks = (stored.checks ?? []).map(unpackCheck).filter((check) => check !== null);
  const [white = null, black = null] = stored.ratings ?? [];
  return { kind: 'checked', ratings: { white, black }, total: stored.total ?? 0, done: stored.done === true, checks };
};

/** Why the report cannot run: the browser, the server's files, a game of the moderator's own, a game that did not load, or Komugi failing. */
export type ReportProblem = FailureReason | KomugiUnsupported | 'missing' | 'unreachable' | 'blocked' | 'load';

export interface ReportProgress {
  /** The game being compared, from 1, and how many are. */
  readonly game: number;
  readonly games: number;
  /** Moves of that game compared so far, and its moves to compare; 0 while it loads. */
  readonly done: number;
  readonly total: number;
}

export interface ReportRow {
  readonly game: ModGameSignals;
  readonly report: GameReport | null;
  /** The player's numbers and their opponent's, once any move is compared. */
  readonly player: CompareSummary | null;
  readonly opponent: CompareSummary | null;
}

/**
 * The comparison of a player's moves with Komugi's choices in their latest rated live games, run in the moderator's
 * browser with the Komugi the site ships, kept there by game, model and method, and taken up where it stopped.
 */
export const useKomugiReport = (games: readonly ModGameSignals[]) => {
  const rest = useStore(engineRest);
  const resting = rest?.stage === 'on';
  const [count, setCount] = useState(Math.min(DEFAULT_REPORT_GAMES, games.length));
  const [stored, setStored] = useState<Stored>(readStored);
  const data = useRef(stored);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ReportProgress | null>(null);
  const [problem, setProblem] = useState<ReportProblem | null>(null);
  const runs = useRef(0);
  const chosen = games.slice(0, count);

  const keep = (next: Stored) => {
    data.current = next;
    writeStored(next);
    setStored(next);
  };
  /** Put beside what the browser has now: another tab may be comparing other games. */
  const keepGame = (game: StoredGame) => {
    const stored = readStored();
    const { games } = stored.model === data.current.model ? stored : data.current;
    keep({ ...data.current, games: [game, ...games.filter((one) => one.id !== game.id)].slice(0, KEPT) });
  };

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== KOMUGI_COMPARE_KEY && event.key !== null) return;
      // Dropped by another tab: the moderator signed out there.
      if (event.newValue === null) setRunning(false);
      const stored = readStored();
      if (event.newValue !== null && data.current.model && stored.model !== data.current.model) return;
      data.current = stored;
      setStored(stored);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);

  useEffect(() => {
    if (!running) return;
    // The server refuses Komugi's files while the engines rest, and keeps the try: the report waits for the end.
    if (resting) {
      setRunning(false);
      setProgress(null);
      return;
    }
    const run = ++runs.current;
    const live = () => runs.current === run;
    let analyst: KomugiAnalyst | null = null;
    const finish = () => {
      if (!live()) return;
      setRunning(false);
      setProgress(null);
    };
    const fail = (reason: ReportProblem) => {
      if (live()) setProblem(reason);
      finish();
    };
    const games = chosen;
    void (async () => {
      const unsupported = komugiUnsupported();
      if (unsupported) return fail(unsupported);
      let playing: readonly GameInProgress[];
      try {
        playing = (await api.get<Me>('/api/me')).playing;
      } catch {
        playing = rememberedPlaying();
      }
      const assets = live() ? await findKomugiAssets(location.href) : null;
      if (!live() || assets === null) return;
      if (typeof assets === 'string') return fail(assets);
      if (data.current.model !== assets.cardUrl) keep({ v: REPORT_VERSION, model: assets.cardUrl, games: [] });
      const made = new KomugiAnalyst({ assets, createWorker: createKomugiWorker });
      analyst = made;
      for (const [index, game] of games.entries()) {
        const known = data.current.games.find((one) => one.id === game.id);
        const before = reportOf(known);
        if (before?.kind === 'unsupported' || (before?.kind === 'checked' && before.done)) continue;
        setProgress({ game: index + 1, games: games.length, done: 0, total: 0 });
        let view: GameView;
        try {
          view = await api.get<GameView>(`/api/games/${encodeURIComponent(game.id)}`);
        } catch {
          return fail('load');
        }
        if (!live()) return;
        const { positions, moves } = replayGame(view.mode, view.firstPlayer, positionOptionsOf(view), view.moves);
        const start = positions[0]!;
        if (!komugiPlays(start)) {
          keepGame({ id: game.id, unsupported: true });
          continue;
        }
        if (evaluationBlocked(positions, playing)) return fail('blocked');
        const plan = comparePlan(positions, moves, new Set(game.trouble));
        const checks = new Map((before?.kind === 'checked' ? before.checks : []).map((check) => [check.ply, check]));
        const save = (done: boolean) =>
          keepGame({
            id: game.id,
            ratings: [view.players.white.rating, view.players.black.rating],
            total: plan.length,
            done,
            checks: plan.flatMap((entry) => {
              const check = checks.get(entry.ply);
              return check ? [packCheck(check)] : [];
            }),
          });
        for (const [done, entry] of plan.entries()) {
          if (checks.has(entry.ply)) continue;
          setProgress({ game: index + 1, games: games.length, done, total: plan.length });
          const { ply, side, skip, action } = entry;
          if (skip !== null || action === null) {
            checks.set(ply, { ply, side, skip: skip ?? 'unsupported' });
            continue;
          }
          let last: KomugiEvaluation | null = null;
          const result = await made.analyse({ position: positions[ply]!, start, moves: moves.slice(0, ply) }, COMPARE_PLAYOUTS, (seen) => (last = seen), true);
          if (!live()) return;
          if (typeof result === 'object') return fail(failureReason(result));
          const seen = last as KomugiEvaluation | null;
          if (result === 'cancelled' || !seen?.roots) return finish();
          const judged = judgeMove({ playouts: seen.playouts, roots: seen.roots }, action, side);
          checks.set(ply, judged === 'quick' ? { ply, side, skip: 'quick' } : { ply, side, ...judged });
          save(false);
        }
        save(true);
      }
      finish();
    })();
    return () => {
      runs.current++;
      analyst?.dispose();
    };
  }, [running, resting]);

  const rows: readonly ReportRow[] = chosen.map((game) => {
    const report = reportOf(stored.games.find((one) => one.id === game.id));
    const checks = report?.kind === 'checked' && report.checks.length > 0 ? report.checks : null;
    return {
      game,
      report,
      player: checks && summarize(checks, game.color),
      opponent: checks && summarize(checks, opposite(game.color)),
    };
  });
  const compared = rows.filter((row) => row.player !== null);
  const totals =
    compared.length === 0
      ? null
      : {
          games: compared.length,
          player: compared.reduce((sum, row) => addSummaries(sum, row.player!), EMPTY_SUMMARY),
          opponent: compared.reduce((sum, row) => addSummaries(sum, row.opponent!), EMPTY_SUMMARY),
        };
  const finished = (row: ReportRow) => row.report?.kind === 'unsupported' || (row.report?.kind === 'checked' && row.report.done);

  return {
    count,
    setCount,
    running,
    progress,
    problem,
    /** The engines rest for a tournament: Komugi's files are refused until it is over. */
    resting,
    rows,
    totals,
    /** Every chosen game is compared, or cannot be. */
    complete: rows.length > 0 && rows.every(finished),
    /** Some of the chosen games are compared, at least in part. */
    started: rows.some((row) => row.report !== null),
    start: () => {
      setProblem(null);
      if (!resting) setRunning(true);
    },
    stop: () => {
      setRunning(false);
      setProgress(null);
    },
  };
};
