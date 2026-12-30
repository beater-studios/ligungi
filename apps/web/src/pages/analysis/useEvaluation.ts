// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, parseMove, toFen, type Move, type Position } from '@ligungi/engine';
import type { Me } from '@ligungi/protocol';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { useStore } from '../../core/store.ts';
import { engineRest } from '../../game/engineRest.ts';
import { evaluationBlocked, type EvaluationBlock } from '../../game/fairPlay.ts';
import { rememberedPlaying, rememberPlaying, type GameInProgress } from '../../game/playing.ts';
import { KomugiAnalyst, type KomugiEvaluation } from '../../komugi/analyst.ts';
import { komugiCanStart, komugiPlays } from '../../komugi/bridge.ts';
import {
  findKomugiAssets,
  komugiUnsupported,
  type KomugiAssetsLookup,
  type KomugiFailure,
  type KomugiLoadState,
  type KomugiUnsupported,
} from '../../komugi/client.ts';
import { createKomugiWorker } from '../../komugi/worker.ts';
import { prefs, updatePrefs } from '../../prefs/prefs.ts';
import { failureReason, looksAgain, type FailureReason } from '../computer/computerOptions.ts';
import type { FoundMate } from './mateSearch.ts';

/** Simulations a position gets: about 20 seconds on a laptop. Its evaluation barely moves after a few hundred. */
const CEILING = 1600;
/** With "Look deeper". */
const DEEP_CEILING = 6400;
/** Stepping quickly through a game starts no search at the positions passed by. */
const SETTLE_MS = 200;
/** How often the games in progress are asked for while the evaluation is on: one may start in another tab. */
const PLAYING_MS = 30_000;
/** A mate this long in coming is left to Komugi. */
const MATE_MS = 15_000;
const KEPT = 300;

/** Why there is no evaluation here: the kind of game, the position, the browser, the server, or fair play. */
export type EvaluationUnavailable = 'format' | 'position' | 'missing' | 'unreachable' | 'rest' | EvaluationBlock | KomugiUnsupported;

interface Judged {
  readonly evaluation: KomugiEvaluation;
  /** The ceiling its search reached, or 0 when it was left midway. */
  readonly reached: number;
}

export interface EvaluationInput {
  readonly position: Position;
  readonly start: Position;
  /** The moves that lead from the start to the position. */
  readonly moves: readonly Move[];
  /** Every position from the start to the one shown. */
  readonly positions: readonly Position[];
  readonly over: boolean;
  /** The address that keeps the evaluation off until asked for there, whatever the preference; `null` for the others. */
  readonly quiet: string | null;
  /** The whole game's review has Komugi meanwhile: the position shown waits. */
  readonly paused?: boolean;
}

/** What the analysis board shows of Komugi's opinion of the position, searched only while the player has it on. */
export const useEvaluation = ({ position, start, moves, positions, over, quiet, paused = false }: EvaluationInput) => {
  const { evaluation: preferred } = useStore(prefs);
  const [asked, setAsked] = useState<string | null>(null);
  const on = preferred && (quiet === null || asked === quiet);
  const key = useMemo(() => [toFen(start), ...moves.map(moveToString)].join(' '), [start, moves]);
  const [assets, setAssets] = useState<KomugiAssetsLookup | KomugiUnsupported | null>(null);
  const [lookup, setLookup] = useState(0);
  const [playing, setPlaying] = useState<readonly GameInProgress[] | null>(null);
  const [loading, setLoading] = useState<KomugiLoadState | null>(null);
  const [judged, setJudged] = useState<{ readonly key: string; readonly value: Judged } | null>(null);
  const [mate, setMate] = useState<{ readonly key: string; readonly value: FoundMate } | null>(null);
  const [failure, setFailure] = useState<{ readonly key: string; readonly reason: FailureReason; readonly lookAgain: boolean } | null>(null);
  const [deep, setDeep] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const analyst = useRef<KomugiAnalyst | null>(null);
  const kept = useRef(new Map<string, Judged>());
  /** The mates looked for, `null` where none was found in the time given. */
  const mates = useRef(new Map<string, FoundMate | null>());

  const rest = useStore(engineRest);
  const resting = rest?.stage === 'on';
  const format = komugiPlays(start);
  const judges = useMemo(() => !over && komugiCanStart(position), [position, over]);

  useEffect(() => {
    if (!on || !format || resting) return;
    const unsupported = komugiUnsupported();
    if (unsupported) return setAssets(unsupported);
    let live = true;
    setAssets(null);
    void findKomugiAssets(location.href).then((found) => live && setAssets(found));
    return () => {
      live = false;
    };
  }, [on, format, lookup, resting]);

  useEffect(() => {
    if (!on || !format) return;
    let live = true;
    const ask = () =>
      void api
        .get<Me>('/api/me')
        .then((me) => {
          rememberPlaying(me.playing);
          if (live) setPlaying(me.playing);
        })
        .catch(() => live && setPlaying((known) => known ?? rememberedPlaying()));
    const seen = () => !document.hidden && ask();
    ask();
    const timer = setInterval(seen, PLAYING_MS);
    document.addEventListener('visibilitychange', seen);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
      setPlaying(null);
    };
  }, [on, format]);

  const files = typeof assets === 'object' ? assets : null;
  useEffect(() => {
    if (!on || !files || resting) return;
    const made = new KomugiAnalyst({ assets: files, createWorker: createKomugiWorker, onLoad: setLoading });
    analyst.current = made;
    return () => {
      made.dispose();
      analyst.current = null;
      setLoading(null);
    };
  }, [on, files, resting]);

  const blocked = useMemo(() => (playing ? evaluationBlocked(positions, playing) : null), [positions, playing]);
  const unavailable: EvaluationUnavailable | null = !format
    ? 'format'
    : !on
      ? null
      : resting
        ? 'rest'
        : (blocked ?? (typeof assets === 'string' ? assets : !over && !judges ? 'position' : null));
  const active = on && judges && playing !== null && files !== null && unavailable === null;

  // The mate search reads every reply, so it runs apart from the page and Komugi, and ends with the position.
  useEffect(() => {
    if (!active || position.phase !== 'play') return;
    const known = mates.current.get(key);
    if (known) setMate({ key, value: known });
    if (known !== undefined) return;
    const keep = (value: FoundMate | null) => {
      mates.current.set(key, value);
      if (mates.current.size > KEPT) mates.current.delete(mates.current.keys().next().value!);
      if (value) setMate({ key, value });
    };
    let worker: Worker | null = null;
    let timer = setTimeout(() => {
      const search = new Worker(new URL('./mateSearch.worker.ts', import.meta.url), { type: 'module' });
      worker = search;
      timer = setTimeout(() => {
        search.terminate();
        keep(null);
      }, MATE_MS);
      search.addEventListener('message', ({ data }: MessageEvent<{ moves: number; line: string[] } | null>) => {
        clearTimeout(timer);
        search.terminate();
        keep(data && { moves: data.moves, line: data.line.map(parseMove).filter((move): move is Move => Boolean(move)) });
      });
      search.postMessage(toFen(position));
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [active, key]);

  const found = mate?.key === key ? mate.value : null;
  const ceiling = deep === key ? DEEP_CEILING : CEILING;
  const failed = failure?.key === key ? failure : null;
  useEffect(() => {
    // A proven mate needs no opinion.
    if (!active || found || failed || paused) return;
    const known = kept.current.get(key);
    if (known) setJudged({ key, value: known });
    if (known && known.reached >= ceiling) return;
    const keep = (value: Judged) => {
      kept.current.delete(key);
      kept.current.set(key, value);
      if (kept.current.size > KEPT) kept.current.delete(kept.current.keys().next().value!);
      setJudged({ key, value });
    };
    let shown = known?.evaluation.playouts ?? 0;
    let searching = false;
    const timer = setTimeout(() => {
      searching = true;
      const search = analyst.current?.analyse({ position, start, moves }, ceiling, (evaluation) => {
        // A search started over says less than the one before it until it catches up.
        if (evaluation.playouts < shown) return;
        shown = evaluation.playouts;
        keep({ evaluation, reached: known?.reached ?? 0 });
      });
      void search?.then((result) => {
        const last = kept.current.get(key);
        if (result === 'done' && last) keep({ ...last, reached: ceiling });
        else if (typeof result === 'object') setFailure({ key, reason: failureReason(result), lookAgain: looksAgain(result satisfies KomugiFailure) });
      });
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      if (searching) analyst.current?.stop();
    };
  }, [active, key, ceiling, Boolean(found), Boolean(failed), attempt, paused]);

  const shown = judged?.key === key && active ? judged.value : null;
  // Kept from one render to the next, so the review checks the game again only when the games in progress change.
  const reviewBlocked = useCallback((all: readonly Position[]) => (playing ? evaluationBlocked(all, playing) : null), [playing]);
  return {
    on,
    setOn: (value: boolean) => {
      setAsked(value ? quiet : null);
      updatePrefs({ evaluation: value });
    },
    unavailable,
    /** The Arena it is about to rest for; `null` when there is none, or once it rests. */
    restsSoon: on && rest?.stage === 'soon' ? rest : null,
    /** Asks the server again whether it has Komugi's files. */
    lookAgain: () => setLookup((n) => n + 1),
    /** How far Komugi got in getting ready, until it is. */
    loading: active && !failed && !found && loading?.stage !== 'ready' ? loading : null,
    evaluation: shown?.evaluation ?? null,
    mate: active ? found : null,
    /** From 0 to 1, how far the search of this position got; 1 once it is over. */
    progress: found || (shown && shown.reached >= ceiling) ? 1 : Math.min(1, (shown?.evaluation.playouts ?? 0) / ceiling),
    computing: active && !paused && !found && !failed && !(shown && shown.reached >= ceiling),
    paused: active && paused && !found,
    deeper: active && !found && shown && shown.reached >= CEILING && shown.reached < DEEP_CEILING && deep !== key ? () => setDeep(key) : null,
    failure: active ? (failed?.reason ?? null) : null,
    /** What the whole game's review needs: the same Komugi, and the same fair play rule over every position of the game. */
    review: {
      ready: on && format && !resting && files !== null && playing !== null,
      analyst: () => analyst.current,
      blocked: reviewBlocked,
      /** The model's card, which names its version: a review by another model is not reused. */
      model: files?.cardUrl ?? null,
    },
    retry: () => {
      analyst.current?.retry();
      // The files the page found may have been replaced since: look for them again first.
      if (failed?.lookAgain) setLookup((n) => n + 1);
      setFailure(null);
      setAttempt((n) => n + 1);
    },
  };
};

export type Evaluation = ReturnType<typeof useEvaluation>;
