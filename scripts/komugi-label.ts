// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Labels positions with Komugi's network, to fit the computer's evaluation to it rather than to self-play results:
 *
 *   node scripts/komugi-label.ts [--data .tuning/positions.jsonl,...] [--out .tuning/komugi.jsonl] [--workers <cores - 1>]
 *
 * Reads the rows `scripts/tune.ts selfplay` writes ({ game, fen, result }), keeps the positions Komugi plays (Advanced,
 * White first, rulebook draft, in the play phase) and writes each one again with Komugi's expected score for the side
 * to move (win plus half the draw) as its result. Then `node scripts/tune.ts fit --data .tuning/komugi.jsonl` fits
 * the weights to it. Only the network's evaluation is used, without its search.
 *
 * It runs on a developer machine, never on the server, with the model `scripts/komugi-assets.sh` installed in
 * apps/web/public/komugi/ (which checks it against its card and pins). The site's own Komugi runs in the browser.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as ort from 'onnxruntime-web';
import { encodeStatesBatch, makeOrtEvaluator } from '@komugi-ai/engine';
import { Game as KomugiGame, RepetitionRule, boardFromFen } from '@komugi-ai/engine/rules';
import { KOMUGI_RULES, komugiFen, komugiPlays } from '../apps/web/src/komugi/bridge.ts';
import { parseFen } from '../packages/@ligungi/engine/src/index.ts';

const ASSETS = 'apps/web/public/komugi';

interface Row {
  readonly game: number;
  readonly fen: string;
  readonly result: number;
}

interface Model {
  readonly path: string;
  readonly planeMapVersion: number;
}

/** The model models.json recommends for Advanced, and the plane layout its card says it reads. */
const recommendedModel = (): Model => {
  const index = join(ASSETS, 'models.json');
  if (!existsSync(index)) throw new Error(`${index} not found: install Komugi with scripts/komugi-assets.sh first`);
  const models = JSON.parse(readFileSync(index, 'utf8')) as { models: Record<string, { card: string }>; recommended: { advanced: string } };
  const id = models.recommended.advanced;
  const card = JSON.parse(readFileSync(join(ASSETS, models.models[id]!.card), 'utf8')) as {
    assets: { onnx: { path: string } };
    compatibilityKey: { planeMapVersion: number };
  };
  return { path: join(ASSETS, card.assets.onnx.path), planeMapVersion: card.compatibilityKey.planeMapVersion };
};

const label = async (rows: readonly Row[], model: Model): Promise<Row[]> => {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(model.path)), { executionProviders: ['wasm'] });
  const input = session.inputMetadata[0];
  if (!input?.isTensor) throw new Error('The model has no tensor input');
  const shape = input.shape.slice(1).map(Number);
  const rowSize = shape.reduce((a, b) => a * b, 1);
  const evaluate = makeOrtEvaluator(session, ort, shape);
  const labelled: Row[] = [];
  for (const row of rows) {
    const position = parseFen(row.fen);
    if (position.phase !== 'play' || !komugiPlays(position)) continue;
    const game = new KomugiGame(boardFromFen(komugiFen(position)), RepetitionRule.FULL, 1, KOMUGI_RULES);
    // encodeStatesBatch reads only the game and the plane layout of each state, not the search methods of MatchState.
    const observation = encodeStatesBatch([{ game, planeMapVersion: model.planeMapVersion } as never], rowSize);
    const { wdl } = await evaluate(observation);
    labelled.push({ game: row.game, fen: row.fen, result: Math.round((wdl[0]! + wdl[1]! / 2) * 10_000) / 10_000 });
  }
  await session.release();
  return labelled;
};

const main = async (): Promise<void> => {
  const { values } = parseArgs({
    options: {
      data: { type: 'string', default: '.tuning/positions.jsonl' },
      out: { type: 'string', default: '.tuning/komugi.jsonl' },
      workers: { type: 'string' },
    },
  });
  const rows = values.data.split(',').flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Row),
  );
  const model = recommendedModel();
  const workers = Math.max(1, Number(values.workers ?? Math.max(1, availableParallelism() - 1)));
  const started = Date.now();
  const parts = await Promise.all(
    Array.from({ length: workers }, (_, index) => {
      const share = rows.filter((_, i) => i % workers === index);
      const thread = new Worker(new URL(import.meta.url), { workerData: { rows: share, model } });
      return new Promise<Row[]>((resolve, reject) => {
        thread.on('message', resolve);
        thread.on('error', reject);
      });
    }),
  );
  const labelled = parts.flat();
  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, labelled.map((row) => JSON.stringify(row)).join('\n') + '\n');
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${labelled.length} of ${rows.length} positions labelled in ${seconds} s. Saved to ${values.out}.`);
  console.log(`Next: node scripts/tune.ts fit --data ${values.out}`);
};

if (isMainThread) {
  await main();
} else {
  const { rows, model } = workerData as { rows: Row[]; model: Model };
  parentPort!.postMessage(await label(rows, model));
}
