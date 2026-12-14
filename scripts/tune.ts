// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Tunes the computer's evaluation by self-play (Texel tuning), in three steps:
 *
 *   node scripts/tune.ts selfplay [--games 400] [--nodes 4000]
 *     The computer plays itself and every quiet position of each game is saved with the game's result
 *     (.tuning/positions.jsonl, appended, so runs with other seeds add up).
 *   node scripts/tune.ts fit [--data .tuning/positions.jsonl]
 *     Fits the weights of the evaluation to those results and writes them rounded (.tuning/weights.json). With the rows
 *     of scripts/komugi-label.ts, it fits them to Komugi's view of each position instead.
 *   node scripts/tune.ts match [--pairs 200] [--nodes 8000] [--candidate-nodes <n>]
 *     Plays the new weights against the current ones (DEFAULT_WEIGHTS in packages/@ligungi/bot/src/eval.ts), each start
 *     twice with colors swapped. They are accepted only when the whole 95% interval of their score is above 50%; then
 *     the script prints them, to replace DEFAULT_WEIGHTS by hand. An evaluation slower than the current one gets fewer
 *     nodes (--candidate-nodes, in proportion to its speed), so the match weighs it at the same time per move.
 *   node scripts/tune.ts match --draft steps [--base-draft classic]
 *     Plays a draft style (DRAFT_STYLES in packages/@ligungi/bot/src/levels.ts) against another, both sides with
 *     DEFAULT_WEIGHTS unless --candidate is given. Each side drafts in every game, in the modes with a draft.
 *
 * Common options: --modes advanced,intermediate,beginner --seed 1 --workers <cores - 1> --max-plies 300. Searches stop
 * at a number of nodes rather than a time, so a run plays the same on any machine and with any load.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DEFAULT_WEIGHTS, DRAFT_STYLES, Searcher, chooseMove, type DraftStyleName, type EvalWeights } from '../packages/@ligungi/bot/src/index.ts';
import {
  TUNED_ROLES,
  features,
  isQuiet,
  matchStats,
  playDraft,
  playGame,
  roundWeights,
  tune,
  type Player,
  type Sample,
} from '../packages/@ligungi/bot/src/tuning.ts';
import { Game, MODES, MODE_RULES, initialPosition, parseFen, toFen, type Color, type Mode, type Position } from '../packages/@ligungi/engine/src/index.ts';

const DATA = '.tuning/positions.jsonl';
const WEIGHTS = '.tuning/weights.json';
/** Positions this close to the start of play are left out: the first moves after the draft say little about the result. */
const SKIP_PLIES = 8;
/** A position is quiet when the quiescence search moves its score by at most this much. */
const QUIET_MARGIN = 30;
/** Random moves after the draft (or the fixed setup), so games from the same setup do not all repeat. */
const RANDOM_PLIES = 4;

type Command = 'selfplay' | 'fit' | 'match';

interface Config {
  readonly command: Command;
  readonly seed: number;
  readonly modes: readonly Mode[];
  readonly nodes: number;
  /** The candidate's node budget, when it differs from the base's. */
  readonly candidateNodes: number;
  readonly maxPlies: number;
  readonly candidate: EvalWeights;
  readonly base: EvalWeights;
  /** Draft styles of a draft match; without them both sides share a drafted start. */
  readonly candidateDraft?: DraftStyleName;
  readonly baseDraft?: DraftStyleName;
}

interface Row {
  readonly game: number;
  readonly fen: string;
  readonly result: number;
}

type Outcome =
  | { readonly kind: 'selfplay'; readonly index: number; readonly winner: Color | null; readonly capped: boolean; readonly rows: Row[] }
  | { readonly kind: 'match'; readonly index: number; readonly first: number; readonly second: number };

const randomFor = (seed: number, index: number) => {
  let state = (seed * 7919 + index * 104729) % 2147483647 || 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
};

/** A start for game `index`: the mode in turn, its draft played out, then a few random moves. */
const startFor = (config: Config, index: number, random: () => number): Position => {
  const mode = config.modes[index % config.modes.length]!;
  const first = MODE_RULES[mode].draft ? playDraft(initialPosition(mode), random) : initialPosition(mode);
  const game = new Game(first);
  for (let ply = 0; ply < RANDOM_PLIES && !game.outcome; ply++) game.play(chooseMove(game.position, 1, { random }));
  return game.outcome ? first : game.position;
};

const limitsOf = (config: Config, nodes = config.nodes) => ({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 12, maxNodes: nodes });

const selfplay = (config: Config, index: number): Outcome => {
  const random = randomFor(config.seed, index);
  const player: Player = { weights: config.candidate, limits: limitsOf(config) };
  const game = playGame(startFor(config, index, random), { white: player, black: player }, random, config.maxPlies);
  const quiet = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 1 }, random, config.candidate);
  const rows: Row[] = [];
  // A capped game is a draw only by the limit: its positions would teach that being ahead does not matter.
  if (!game.capped) {
    game.positions.forEach((position, ply) => {
      if (ply < SKIP_PLIES || !isQuiet(position, quiet, config.candidate, QUIET_MARGIN)) return;
      const result = game.winner === null ? 0.5 : game.winner === position.turn ? 1 : 0;
      rows.push({ game: config.seed * 1_000_000 + index, fen: toFen(position), result });
    });
  }
  return { kind: 'selfplay', index, winner: game.winner, capped: game.capped, rows };
};

const points = (winner: Color | null, color: Color): number => (winner === null ? 0.5 : winner === color ? 1 : 0);

const matchPair = (config: Config, index: number): Outcome => {
  const random = randomFor(config.seed, index);
  const drafting = config.candidateDraft !== undefined;
  const start = drafting ? initialPosition(config.modes[index % config.modes.length]!) : startFor(config, index, random);
  const candidate: Player = {
    weights: config.candidate,
    limits: limitsOf(config, config.candidateNodes),
    ...(drafting ? { draft: DRAFT_STYLES[config.candidateDraft!] } : {}),
  };
  const base: Player = { weights: config.base, limits: limitsOf(config), ...(drafting ? { draft: DRAFT_STYLES[config.baseDraft ?? 'classic'] } : {}) };
  const first = playGame(start, { white: candidate, black: base }, randomFor(config.seed + 1, index), config.maxPlies);
  const second = playGame(start, { white: base, black: candidate }, randomFor(config.seed + 2, index), config.maxPlies);
  return { kind: 'match', index, first: points(first.winner, 'white'), second: points(second.winner, 'black') };
};

const readWeights = (path: string): EvalWeights => {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { weights?: EvalWeights };
  const weights = raw.weights ?? (raw as EvalWeights);
  const numbers = [
    weights.height,
    weights.advance,
    weights.frontier,
    weights.stepping,
    weights.escapes,
    weights.zone,
    weights.mobility,
    ...TUNED_ROLES.flatMap((role) => [weights.value?.[role], weights.hand?.[role]]),
  ];
  if (!numbers.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error(`${path} does not hold a full set of weights`);
  return { ...weights, value: { ...weights.value, marshal: 0 }, hand: { ...weights.hand, marshal: 0 } };
};

/** Runs `count` jobs over the worker threads, one at a time per worker, and hands each outcome to `onOutcome`. */
const runJobs = async (config: Config, count: number, workers: number, onOutcome: (outcome: Outcome) => void): Promise<void> => {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, count) }, () => {
      const thread = new Worker(new URL(import.meta.url), { workerData: config });
      return new Promise<void>((resolve, reject) => {
        const send = () => (next < count ? thread.postMessage(next++) : void thread.terminate().then(() => resolve()));
        thread.on('message', (outcome: Outcome) => {
          onOutcome(outcome);
          send();
        });
        thread.on('error', reject);
        send();
      });
    }),
  );
};

const signed = (x: number) => `${x >= 0 ? '+' : ''}${x}`;
const percent = (x: number) => `${(x * 100).toFixed(1)}%`;

const printWeights = (weights: EvalWeights, against: EvalWeights): void => {
  const rows: Array<[string, number, number]> = [
    ...TUNED_ROLES.map((role): [string, number, number] => [role, against.value[role], weights.value[role]]),
    ['height', against.height, weights.height],
    ...TUNED_ROLES.map((role): [string, number, number] => [`${role} (hand)`, against.hand[role], weights.hand[role]]),
    ['advance', against.advance, weights.advance],
    ['frontier', against.frontier, weights.frontier],
    ['stepping', against.stepping, weights.stepping],
    ['escapes', against.escapes, weights.escapes],
    ['zone', against.zone, weights.zone],
    ['mobility', against.mobility, weights.mobility],
  ];
  for (const [name, before, after] of rows) {
    console.log(`  ${name.padEnd(18)} ${String(before).padStart(7)} -> ${String(after).padStart(7)}  (${signed(Math.round((after - before) * 1000) / 1000)})`);
  }
};

const runSelfplay = async (config: Config, games: number, workers: number, out: string): Promise<void> => {
  mkdirSync(dirname(out), { recursive: true });
  const tally = { white: 0, black: 0, draw: 0, capped: 0, rows: 0, done: 0 };
  const started = Date.now();
  await runJobs(config, games, workers, (outcome) => {
    if (outcome.kind !== 'selfplay') return;
    if (outcome.rows.length) appendFileSync(out, outcome.rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
    tally.done++;
    tally.rows += outcome.rows.length;
    if (outcome.capped) tally.capped++;
    else if (outcome.winner === null) tally.draw++;
    else tally[outcome.winner]++;
    const minutes = ((Date.now() - started) / 60_000).toFixed(1);
    console.log(
      `game ${tally.done}/${games}: white ${tally.white}, black ${tally.black}, draws ${tally.draw}, capped ${tally.capped}; ${tally.rows} positions (${minutes} min)`,
    );
  });
  console.log(`Saved to ${out}.`);
};

const runFit = (dataPath: string, out: string, start: EvalWeights, epochs: number, rate: number, patience: number): void => {
  if (!existsSync(dataPath)) throw new Error(`${dataPath} not found: run "node scripts/tune.ts selfplay" first`);
  const train: Sample[] = [];
  const valid: Sample[] = [];
  const lines = readFileSync(dataPath, 'utf8').split('\n').filter(Boolean);
  const games = new Set<number>();
  for (const line of lines) {
    const row = JSON.parse(line) as Row;
    games.add(row.game);
    // One game in ten is kept apart, whole, to tell when the fit starts learning the games rather than the game.
    (row.game % 10 === 0 ? valid : train).push({ features: features(parseFen(row.fen)), result: row.result });
  }
  console.log(`${lines.length} positions from ${games.size} games: ${train.length} to fit, ${valid.length} to check.`);
  const result = tune(train, valid, start, {
    epochs,
    rate,
    patience,
    onEpoch: (epoch, trainLoss, validLoss) => {
      if (epoch % 100 === 0) console.log(`epoch ${epoch}: loss ${trainLoss.toFixed(6)}, check ${validLoss.toFixed(6)}`);
    },
  });
  const weights = roundWeights(result.weights);
  console.log(`k ${result.k.toFixed(4)}; best epoch ${result.epochs}`);
  console.log(
    `loss ${result.start.train.toFixed(6)} -> ${result.end.train.toFixed(6)}, check ${result.start.valid.toFixed(6)} -> ${result.end.valid.toFixed(6)}`,
  );
  printWeights(weights, start);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify({ weights, k: result.k, epochs: result.epochs, start: result.start, end: result.end, positions: lines.length, games: games.size }, null, 2) +
      '\n',
  );
  console.log(`Saved to ${out}. Next: node scripts/tune.ts match`);
};

const runMatch = async (config: Config, pairs: number, workers: number): Promise<void> => {
  const results: Array<{ first: number; second: number }> = [];
  await runJobs(config, pairs, workers, (outcome) => {
    if (outcome.kind !== 'match') return;
    results.push({ first: outcome.first, second: outcome.second });
    const stats = matchStats(results);
    if (results.length % 10 === 0 || results.length === pairs) {
      console.log(
        `pair ${stats.pairs}/${pairs}: +${stats.wins} =${stats.draws} -${stats.losses}, score ${percent(stats.score)} (${percent(stats.low)} to ${percent(stats.high)}), Elo ${signed(Math.round(stats.elo))}`,
      );
    }
  });
  const stats = matchStats(results);
  console.log(`Elo ${signed(Math.round(stats.elo))} (${signed(Math.round(stats.eloLow))} to ${signed(Math.round(stats.eloHigh))}, 95%).`);
  if (stats.low > 0.5 && config.candidateDraft) {
    console.log(
      `Accepted: the ${config.candidateDraft} draft is stronger than ${config.baseDraft ?? 'classic'}. Make it the default in packages/@ligungi/bot/src/levels.ts.`,
    );
  } else if (stats.low > 0.5) {
    console.log('Accepted: the candidate is stronger. Replace DEFAULT_WEIGHTS in packages/@ligungi/bot/src/eval.ts with:');
    printWeights(config.candidate, config.base);
    console.log(JSON.stringify(config.candidate, null, 2));
  } else {
    console.log(stats.high < 0.5 ? 'Rejected: the candidate is weaker.' : 'Not accepted: no clear difference. More pairs may tell.');
  }
};

const main = async (): Promise<void> => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      games: { type: 'string', default: '400' },
      pairs: { type: 'string', default: '200' },
      nodes: { type: 'string' },
      'candidate-nodes': { type: 'string' },
      modes: { type: 'string', default: 'advanced,intermediate,beginner' },
      seed: { type: 'string', default: '1' },
      workers: { type: 'string' },
      'max-plies': { type: 'string', default: '300' },
      data: { type: 'string', default: DATA },
      out: { type: 'string' },
      weights: { type: 'string' },
      candidate: { type: 'string' },
      base: { type: 'string' },
      draft: { type: 'string' },
      'base-draft': { type: 'string' },
      epochs: { type: 'string', default: '3000' },
      rate: { type: 'string', default: '0.002' },
      patience: { type: 'string', default: '200' },
    },
  });
  const command = positionals[0] as Command | undefined;
  if (command !== 'selfplay' && command !== 'fit' && command !== 'match') {
    console.log('Usage: node scripts/tune.ts selfplay|fit|match [options] (see the top of scripts/tune.ts)');
    process.exitCode = 1;
    return;
  }
  const styleOf = (name: string | undefined): DraftStyleName | undefined => {
    if (name === undefined) return undefined;
    if (!Object.hasOwn(DRAFT_STYLES, name)) throw new Error(`Unknown draft style: ${name} (${Object.keys(DRAFT_STYLES).join(', ')})`);
    return name as DraftStyleName;
  };
  const candidateDraft = styleOf(values.draft);
  const baseDraft = styleOf(values['base-draft']);
  if (baseDraft && !candidateDraft) throw new Error('--base-draft needs --draft');
  let modes = values.modes.split(',') as Mode[];
  const unknown = modes.filter((mode) => !MODES.includes(mode));
  if (unknown.length) throw new Error(`Unknown mode: ${unknown.join(', ')}`);
  if (candidateDraft) {
    modes = modes.filter((mode) => MODE_RULES[mode].draft);
    if (!modes.length) throw new Error('A draft match needs a mode with a draft (intermediate or advanced)');
  }
  const workers = Math.max(1, Number(values.workers ?? Math.max(1, availableParallelism() - 1)));
  const own = values.weights ? readWeights(values.weights) : DEFAULT_WEIGHTS;
  if (command === 'fit') {
    runFit(values.data, values.out ?? WEIGHTS, own, Number(values.epochs), Number(values.rate), Number(values.patience));
    return;
  }
  const nodes = Number(values.nodes ?? (command === 'match' ? 8000 : 4000));
  const config: Config = {
    command,
    seed: Number(values.seed),
    modes,
    nodes,
    candidateNodes: Number(values['candidate-nodes'] ?? nodes),
    maxPlies: Number(values['max-plies']),
    candidate: command !== 'match' ? own : values.candidate ? readWeights(values.candidate) : candidateDraft ? DEFAULT_WEIGHTS : readWeights(WEIGHTS),
    base: values.base ? readWeights(values.base) : DEFAULT_WEIGHTS,
    ...(candidateDraft ? { candidateDraft } : {}),
    ...(baseDraft ? { baseDraft } : {}),
  };
  if (command === 'selfplay') await runSelfplay(config, Number(values.games), workers, values.out ?? values.data);
  else await runMatch(config, Number(values.pairs), workers);
};

if (isMainThread) {
  await main();
} else {
  const config = workerData as Config;
  parentPort!.on('message', (index: number) => {
    parentPort!.postMessage(config.command === 'match' ? matchPair(config, index) : selfplay(config, index));
  });
}
