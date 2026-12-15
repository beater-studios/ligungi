// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Komugi plays itself, so scripts/puzzles.ts finds puzzles in stronger play than the computer's own games. Both sides
 * draft as the computer does at level 5 (Komugi's network judges only the play phase), then each move is drawn among
 * Komugi's best by expected score, with a little temperature: games differ, and keep the slips that make puzzles. Every
 * position of the play phase is written in order, as the rows `puzzles.ts --positions` reads ({ game, fen }).
 *
 *   node scripts/komugi-selfplay.ts [--games 40] [--seed 1] [--workers <cores - 1>] [--max-plies 300]
 *     [--out .tuning/komugi-games.jsonl]
 *   node scripts/puzzles.ts --positions .tuning/komugi-games.jsonl --komugi
 *
 * Komugi here is its network a move ahead, without the site's search (`scripts/komugi.ts`). It runs only on a developer
 * machine, with the model scripts/komugi-assets.sh installs; the server never runs it. The file is appended to, so runs
 * with other seeds add up.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { chooseMove } from '../packages/@ligungi/bot/src/index.ts';
import { Game, initialPosition, toFen } from '../packages/@ligungi/engine/src/index.ts';
import { komugiChoices, komugiJudges, loadKomugi, type Komugi, type KomugiChoice } from './komugi.ts';

const OUT = '.tuning/komugi-games.jsonl';
/** Moves within this much expected score of the best are drawn among; the rest are never played. */
const SPREAD = 0.08;
/** How sharply the draw favours the best moves: the smaller, the closer to always playing the best. */
const TEMPERATURE = 0.02;

const randomFor = (seed: number, index: number) => {
  let state = (seed * 7919 + index * 104729) % 2147483647 || 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
};

/** One of Komugi's best moves, drawn with weights falling off from the best one's score. */
const draw = (choices: readonly KomugiChoice[], random: () => number): KomugiChoice => {
  const best = choices[0]!.score;
  const near = choices.filter((choice) => best - choice.score <= SPREAD);
  const weights = near.map((choice) => Math.exp((choice.score - best) / TEMPERATURE));
  let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < near.length; i++) if ((left -= weights[i]!) <= 0) return near[i]!;
  return near[near.length - 1]!;
};

interface Played {
  readonly game: number;
  readonly fens: string[];
  readonly winner: string | null;
  readonly plies: number;
}

const playOne = async (komugi: Komugi, seed: number, index: number, maxPlies: number): Promise<Played> => {
  const random = randomFor(seed, index);
  const game = new Game(initialPosition('advanced'));
  while (game.position.phase === 'draft') game.play(chooseMove(game.position, 5, { random }));
  const fens: string[] = [];
  for (let ply = 0; ply < maxPlies && !game.outcome; ply++) {
    const position = game.position;
    fens.push(toFen(position));
    if (!komugiJudges(position)) break;
    game.play(draw(await komugiChoices(komugi, position), random).move);
  }
  if (!game.outcome) fens.push(toFen(game.position));
  return { game: seed * 1_000_000 + index, fens, winner: game.outcome?.winner ?? null, plies: fens.length };
};

if (isMainThread) {
  const { values } = parseArgs({
    options: {
      games: { type: 'string', default: '40' },
      seed: { type: 'string', default: '1' },
      workers: { type: 'string' },
      'max-plies': { type: 'string', default: '300' },
      out: { type: 'string', default: OUT },
    },
  });
  const games = Number(values.games);
  const seed = Number(values.seed);
  const maxPlies = Number(values['max-plies']);
  const workers = Math.max(1, Math.min(games, Number(values.workers ?? Math.max(1, availableParallelism() - 1))));
  mkdirSync(dirname(values.out), { recursive: true });
  const started = Date.now();
  let next = 0;
  let done = 0;
  let positions = 0;
  // One game at a time per worker, the next to whichever is free: games take from one to many minutes.
  await Promise.all(
    Array.from(
      { length: workers },
      () =>
        new Promise<void>((resolve, reject) => {
          const thread = new Worker(new URL(import.meta.url), { workerData: { seed, maxPlies } });
          const send = () => {
            if (next >= games) return void thread.terminate().then(() => resolve());
            thread.postMessage(next++);
          };
          thread.on('message', (message: 'ready' | Played) => {
            if (message !== 'ready') {
              appendFileSync(values.out, message.fens.map((fen) => JSON.stringify({ game: message.game, fen })).join('\n') + '\n');
              done++;
              positions += message.fens.length;
              const minutes = ((Date.now() - started) / 60_000).toFixed(1);
              console.log(`game ${done}/${games}: ${message.plies} positions, winner ${message.winner ?? 'none'}; ${positions} in all (${minutes} min)`);
            }
            send();
          });
          thread.on('error', reject);
        }),
    ),
  );
  console.log(`Saved to ${values.out}.`);
} else {
  const { seed, maxPlies } = workerData as { seed: number; maxPlies: number };
  const komugi = await loadKomugi();
  parentPort!.on('message', async (index: number) => parentPort!.postMessage(await playOne(komugi, seed, index, maxPlies)));
  parentPort!.postMessage('ready');
}
