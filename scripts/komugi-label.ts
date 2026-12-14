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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { parseFen } from '../packages/@ligungi/engine/src/index.ts';
import { komugiJudges, loadKomugi } from './komugi.ts';

interface Row {
  readonly game: number;
  readonly fen: string;
  readonly result: number;
}

const label = async (rows: readonly Row[]): Promise<Row[]> => {
  const komugi = await loadKomugi();
  const kept = rows.filter((row) => komugiJudges(parseFen(row.fen)));
  const scores = await komugi.scores(kept.map((row) => parseFen(row.fen)));
  await komugi.release();
  return kept.map((row, index) => ({ game: row.game, fen: row.fen, result: Math.round(scores[index]! * 10_000) / 10_000 }));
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
  const workers = Math.max(1, Number(values.workers ?? Math.max(1, availableParallelism() - 1)));
  const started = Date.now();
  const parts = await Promise.all(
    Array.from({ length: workers }, (_, index) => {
      const share = rows.filter((_, i) => i % workers === index);
      const thread = new Worker(new URL(import.meta.url), { workerData: share });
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
  parentPort!.postMessage(await label(workerData as Row[]));
}
