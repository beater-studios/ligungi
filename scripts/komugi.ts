// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Komugi's network for the scripts that run on a developer machine (`komugi-label.ts`, `puzzles.ts --komugi`), with the
 * model `scripts/komugi-assets.sh` installed in apps/web/public/komugi/. Only the network's evaluation, without its
 * search. Never used by the server: the site's Komugi runs in the browser.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ort from 'onnxruntime-web';
import { encodeStatesBatch, runOrtBatch, type OrtModule, type OrtSession } from '@komugi-ai/engine';
import { Game as KomugiGame, RepetitionRule, boardFromFen } from '@komugi-ai/engine/rules';
import { KOMUGI_RULES, komugiFen, komugiPlays, type KomugiPosition } from '../apps/web/src/komugi/bridge.ts';
import { applyMove, findMarshal, hasLegalMove, legalMoves, moveToString, type Move, type Position } from '../packages/@ligungi/engine/src/index.ts';

const ASSETS = 'apps/web/public/komugi';
/** The most positions the runtime evaluates in one call. */
const BATCH = 16;

export interface Komugi {
  /** Komugi's expected score for the side to move of each position (a win plus half a draw). */
  readonly scores: (positions: readonly Position[]) => Promise<number[]>;
  readonly release: () => Promise<void>;
}

/** Whether Komugi can judge a position: Advanced, White first, the rulebook draft, in the play phase. */
export const komugiJudges = (position: Position): position is KomugiPosition => position.phase === 'play' && komugiPlays(position);

/** onnxruntime-web's session as Komugi's batch evaluator reads it: every output a tensor of 32-bit floats. */
const asKomugiSession = (session: ort.InferenceSession): OrtSession => ({
  run: async (feeds) => {
    const outputs = await session.run(feeds as ort.InferenceSession.FeedsType);
    return Object.fromEntries(
      Object.entries(outputs).map(([name, tensor]) => {
        if (!(tensor.data instanceof Float32Array)) throw new Error(`Komugi's output ${name} is not a float32 tensor`);
        return [name, { data: tensor.data }];
      }),
    );
  },
});

/** What Komugi's batch evaluator takes from onnxruntime: only the tensor; the session is made here. */
const KOMUGI_ORT: OrtModule = {
  env: { wasm: { numThreads: 1 } },
  InferenceSession: {
    create: () => {
      throw new Error('Sessions are made with onnxruntime-web itself');
    },
  },
  Tensor: ort.Tensor,
};

/** Loads the model models.json recommends for Advanced, on one thread (scripts run one per worker). */
export const loadKomugi = async (): Promise<Komugi> => {
  const index = join(ASSETS, 'models.json');
  if (!existsSync(index)) throw new Error(`${index} not found: install Komugi with scripts/komugi-assets.sh first`);
  const models = JSON.parse(readFileSync(index, 'utf8')) as { models: Record<string, { card: string }>; recommended: { advanced: string } };
  const card = JSON.parse(readFileSync(join(ASSETS, models.models[models.recommended.advanced]!.card), 'utf8')) as {
    assets: { onnx: { path: string } };
    compatibilityKey: { planeMapVersion: number };
  };
  ort.env.wasm.numThreads = 1;
  const runtime = await ort.InferenceSession.create(new Uint8Array(readFileSync(join(ASSETS, card.assets.onnx.path))), { executionProviders: ['wasm'] });
  const session = asKomugiSession(runtime);
  const input = runtime.inputMetadata[0];
  if (!input?.isTensor) throw new Error('The model has no tensor input');
  const shape = input.shape.slice(1).map(Number);
  const rowSize = shape.reduce((a, b) => a * b, 1);
  const planeMapVersion = card.compatibilityKey.planeMapVersion;
  const scores = async (positions: readonly Position[]): Promise<number[]> => {
    const result: number[] = [];
    for (let start = 0; start < positions.length; start += BATCH) {
      const states = positions.slice(start, start + BATCH).map((position) => {
        if (!komugiJudges(position)) throw new Error(`Komugi cannot judge ${position.mode} positions in the ${position.phase} phase`);
        const game = new KomugiGame(boardFromFen(komugiFen(position)), RepetitionRule.FULL, 1, KOMUGI_RULES);
        // encodeStatesBatch reads only the game and the plane layout of each state, not the search methods of MatchState.
        return { game, planeMapVersion } as never;
      });
      const evaluations = await runOrtBatch(session, KOMUGI_ORT, encodeStatesBatch(states, rowSize), states.length, shape);
      for (const { wdl } of evaluations) result.push(wdl[0]! + wdl[1]! / 2);
    }
    return result;
  };
  return { scores, release: () => runtime.release() };
};

export interface KomugiChoice {
  readonly move: Move;
  /** Komugi's expected score for the side to move after it. */
  readonly score: number;
}

/**
 * Every legal move with Komugi's expected score for the side that plays it, best first: a move that leaves the opponent
 * without a move or without its Marshal wins outright, the others are scored by the position they lead to.
 */
export const komugiChoices = async (komugi: Komugi, position: Position): Promise<KomugiChoice[]> => {
  const moves = legalMoves(position);
  const after = moves.map((move) => applyMove(position, move));
  const open = after.flatMap((next, index) => (findMarshal(next, next.turn) !== undefined && hasLegalMove(next) ? [index] : []));
  const opponent = await komugi.scores(open.map((index) => after[index]!));
  const scoreOf = new Map(open.map((index, i) => [index, 1 - opponent[i]!]));
  return moves
    .map((move, index) => ({ move, score: scoreOf.get(index) ?? 1 }))
    .sort((a, b) => b.score - a.score || moveToString(a.move).localeCompare(moveToString(b.move)));
};
