// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Generates the puzzles: the computer plays games against itself, or the positions of a file are gone through game by
 * game, and two kinds of positions become puzzles, each with its solution line.
 *
 * - Mate: the side to move mates in 1 to 3 moves (3 only with few pieces in hand, `MATE_IN_3_HAND`), every one attacking
 *   the Marshal (tsume), with a single first move.
 * - Material: one move wins material, clearly better than every other move at two search depths, and the line goes on
 *   while the solver keeps a single good move, until the material is won.
 *
 * Mates also store the quiet moves along their line (`Puzzle.quiet`): moves that do not attack the Marshal yet force mate
 * just as fast, which the pages accept although their search, kept to checks, cannot find them in time.
 *
 * Puzzles already in packages/@ligungi/content/src/puzzle-data.ts keep their ids, so running it again only adds new ones. The
 * file is written every few games, so a long run can be stopped without losing what it found.
 *
 *   node scripts/puzzles.ts [--games 100] [--seed 1] [--workers 4] [--komugi]
 *   node scripts/puzzles.ts --positions <file> [--komugi]
 *   node scripts/puzzles.ts --quiet [--workers 4]
 *
 * --positions reads rows of { game, fen } (as `scripts/tune.ts selfplay` writes them), one game's positions in order,
 * such as the positions of games played on ligungi: they hold the mistakes people make, which self-play does not. A row
 * may carry `source` ({ game, ply }: the game's id on ligungi and the moves played before the position), which the page
 * links to once the puzzle is over; a puzzle already in the file takes the source of a row with its position.
 * --komugi keeps a material puzzle only when its first move is also the move Komugi's network rates best, by a clear
 * margin (`scripts/komugi.ts`, on a developer machine), which leaves out the ones it cannot judge (every mode but
 * Advanced with the rulebook draft). Mates need no second opinion: the search proves them.
 * --quiet finds no new puzzles: it works out the quiet moves of the mates already in the file again. It is slow (a quiet
 * move in an Advanced mate in 3 can take minutes to prove), which is why the pages do not do it.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  BASE_WEIGHTS,
  Searcher,
  VALUE,
  chooseMove,
  evaluateForSideToMove,
  isForcedMate,
  longestDefense,
  mateDistance,
  mateSolutions,
} from '../packages/@ligungi/bot/src/index.ts';
import {
  Game,
  MODES,
  applyMove,
  findMarshal,
  handSize,
  hasLegalMove,
  initialPosition,
  isMarshalAttacked,
  legalMoves,
  moveToString,
  opposite,
  parseFen,
  parseMove,
  toFen,
} from '../packages/@ligungi/engine/src/index.ts';
import type { Color, Position } from '../packages/@ligungi/engine/src/index.ts';
import { PUZZLES } from '../packages/@ligungi/content/src/puzzle-data.ts';
import type { Puzzle, PuzzleSource } from '../packages/@ligungi/content/src/puzzles.ts';
import { komugiChoices, komugiJudges, loadKomugi, type Komugi } from './komugi.ts';

const MAX_MATE = 3;
/**
 * Mates in 3 are looked for only while both hands together hold at most this many pieces: every piece in hand adds
 * dozens of drops at each of the five plies, and in games where players keep their army in hand one position could take
 * minutes. With more, mates in 1 and 2 only.
 */
const MATE_IN_3_HAND = 4;
const MAX_PLIES = 400;
/** A material puzzle wins at least this much (a bit over two Soldiers), and its move beats the second best by as much. */
const GAIN = 250;
const GAP = 250;
const MAX_SOLVER_MOVES = 3;
/** Plies skipped after a material puzzle, so one game does not give the same tactic twice. */
const MATERIAL_SPACING = 6;
/** How much Komugi's expected score for the puzzle's move must beat its second best move's, with --komugi. */
const KOMUGI_GAP = 0.1;
const OUTPUT = new URL('../packages/@ligungi/content/src/puzzle-data.ts', import.meta.url);
const WRITE_EVERY = 5;

type Found = Omit<Puzzle, 'id'>;

interface Row {
  readonly game: number;
  readonly fen: string;
  readonly source?: PuzzleSource;
}

const mateLine = (start: Position, moves: number): string[] => {
  const line: string[] = [];
  let position = start;
  for (let left = moves; left >= 1; left--) {
    const move = mateSolutions(position, left)[0]!;
    line.push(moveToString(move));
    position = applyMove(position, move);
    if (left === 1) break;
    const defense = longestDefense(position, left - 1)!;
    line.push(moveToString(defense));
    position = applyMove(position, defense);
  }
  return line;
};

/**
 * `Puzzle.quiet` for a mate line: at each solver move, the moves that do not attack the Marshal and do not leave the
 * defender without a move (both accepted already), yet force mate with checking moves in the moves left. Undefined when
 * there are none; trailing empty steps are left out.
 */
const quietMoves = (fen: string, line: readonly string[]): string[][] | undefined => {
  const moves = Math.ceil(line.length / 2);
  const steps: string[][] = [];
  let position = parseFen(fen);
  for (let step = 0; step < moves; step++) {
    const left = moves - step;
    const found: string[] = [];
    if (left > 1) {
      for (const move of legalMoves(position)) {
        const next = applyMove(position, move);
        if (isMarshalAttacked(next, opposite(position.turn)) || !hasLegalMove(next)) continue;
        if (isForcedMate(next, left - 1)) found.push(moveToString(move));
      }
    }
    steps.push(found);
    if (left === 1) break;
    position = applyMove(applyMove(position, parseMove(line[step * 2]!)!), parseMove(line[step * 2 + 1]!)!);
  }
  while (steps.length > 0 && steps[steps.length - 1]!.length === 0) steps.pop();
  return steps.length > 0 ? steps : undefined;
};

/** A mate puzzle's stored fields, with its quiet moves. */
const matePuzzle = (fen: string, line: string[]): Found => {
  const quiet = quietMoves(fen, line);
  return { fen, line, kind: 'mate', ...(quiet ? { quiet } : {}) };
};

const material = (position: Position, color: Color): number => {
  let total = 0;
  for (const tower of position.board) for (const piece of tower) total += (piece.color === color ? 1 : -1) * VALUE[piece.role];
  for (const side of ['white', 'black'] as const) {
    for (const [role, count] of Object.entries(position.hands[side])) total += (side === color ? 1 : -1) * count * VALUE[role as keyof typeof VALUE];
  }
  return total;
};

const analyser = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 4 }, Math.random, BASE_WEIGHTS);

/** The best move when it beats every other one by `GAP` at depth 3, and stays first at depth 4. */
const singleBest = (position: Position, deep: boolean) => {
  const scores = analyser.analyse(position, 3);
  const [best, second] = scores;
  if (!best || !second || best.score - second.score < GAP) return null;
  if (deep) {
    const deeper = analyser.analyse(position, 4);
    if (moveToString(deeper[0]!.move) !== moveToString(best.move) || deeper[0]!.score - deeper[1]!.score < GAP * 0.8) return null;
  }
  return best;
};

/**
 * A material puzzle from this position, or null: see the header for the conditions. `expected` (with --komugi) is asked
 * between the quick search and the deep analysis, which scores every move at depths 3 and 4 and takes minutes where
 * hundreds of drops are legal: the move the solution must start with, or null to give up at once.
 */
const materialPuzzle = async (position: Position, random: () => number, expected?: () => Promise<string | null>): Promise<Found | null> => {
  const base = evaluateForSideToMove(position, BASE_WEIGHTS);
  const quick = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 2 }, random, BASE_WEIGHTS).choose(position);
  if (quick.score - base < GAIN || quick.score >= 90_000 || mateDistance(position, 2) !== null) return null;
  const wanted = expected ? await expected() : undefined;
  if (wanted === null) return null;
  const first = singleBest(position, true);
  if (!first || first.score - base < GAIN || first.score >= 90_000) return null;
  if (wanted !== undefined && moveToString(first.move) !== wanted) return null;
  const solver = position.turn;
  const before = material(position, solver);
  const line: string[] = [];
  let current = position;
  for (let step = 0; step < MAX_SOLVER_MOVES; step++) {
    const best = step === 0 ? first : singleBest(current, false);
    if (!best) return null;
    line.push(moveToString(best.move));
    current = applyMove(current, best.move);
    if (material(current, solver) - before >= GAIN) return { fen: toFen(position), line, kind: 'material' };
    const reply = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 3 }, random, BASE_WEIGHTS).choose(current);
    line.push(moveToString(reply.move));
    current = applyMove(current, reply.move);
  }
  return null;
};

/** The move Komugi rates best, when it beats the next one by `KOMUGI_GAP`; null otherwise. */
const komugiPick = async (komugi: Komugi, position: Position): Promise<string | null> => {
  const [best, second] = await komugiChoices(komugi, position);
  return best && (!second || best.score - second.score >= KOMUGI_GAP) ? moveToString(best.move) : null;
};

/** Goes through one game's positions in order: at most one mate of each length, material ones spaced out. */
const scanner = (random: () => number, komugi: Komugi | null) => {
  const mates = new Map<number, Found>();
  const found: Found[] = [];
  let lastMaterial = -MATERIAL_SPACING;
  const visit = async (position: Position, ply: number): Promise<void> => {
    // A Marshal left attacked on the opponent's move only happens right after the draft: not a puzzle position. A game's
    // last position may also be over (no Marshal, or no move left), when it comes from a file.
    if (position.phase !== 'play' || isMarshalAttacked(position, opposite(position.turn))) return;
    if (findMarshal(position, 'white') === undefined || findMarshal(position, 'black') === undefined || legalMoves(position).length === 0) return;
    const depth = handSize(position.hands.white) + handSize(position.hands.black) <= MATE_IN_3_HAND ? MAX_MATE : MAX_MATE - 1;
    const moves = mateDistance(position, depth);
    if (moves !== null) {
      if (!mates.has(moves) && mateSolutions(position, moves).length === 1) mates.set(moves, matePuzzle(toFen(position), mateLine(position, moves)));
    } else if (ply - lastMaterial >= MATERIAL_SPACING && (!komugi || komugiJudges(position))) {
      const puzzle = await materialPuzzle(position, random, komugi ? () => komugiPick(komugi, position) : undefined);
      if (puzzle) {
        found.push(puzzle);
        lastMaterial = ply;
      }
    }
  };
  return { visit, puzzles: (): Found[] => [...mates.values(), ...found] };
};

const randomFor = (seed: number, index: number) => {
  let state = (seed * 7919 + index * 104729) % 2147483647 || 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
};

/** Plays one game and returns its puzzles. */
const puzzlesOfGame = async (index: number, seed: number, komugi: Komugi | null): Promise<Found[]> => {
  const random = randomFor(seed, index);
  const game = new Game(initialPosition(MODES[index % MODES.length]!));
  const scan = scanner(random, komugi);
  for (let ply = 0; ply < MAX_PLIES && !game.outcome; ply++) {
    const position = game.position;
    await scan.visit(position, ply);
    game.play(chooseMove(position, random() < 0.5 ? 3 : 2, { random }));
  }
  return scan.puzzles();
};

/** The puzzles of one game given by its positions, each with the source of its row. */
const puzzlesOfPositions = async (rows: readonly Row[], index: number, seed: number, komugi: Komugi | null): Promise<Found[]> => {
  const scan = scanner(randomFor(seed, index), komugi);
  for (const [ply, row] of rows.entries()) await scan.visit(parseFen(row.fen), ply);
  const sources = new Map(rows.flatMap((row) => (row.source ? [[toFen(parseFen(row.fen)), row.source] as const] : [])));
  return scan.puzzles().map((puzzle) => {
    const source = sources.get(puzzle.fen);
    return source ? { ...puzzle, source } : puzzle;
  });
};

/** The rows of a file, one list per game, in the order of the file. */
const gamesOf = (path: string): Row[][] => {
  const games = new Map<number, Row[]>();
  for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
    const row = JSON.parse(line) as Row;
    let rows = games.get(row.game);
    if (!rows) games.set(row.game, (rows = []));
    rows.push(row);
  }
  return [...games.values()];
};

const idOf = (fen: string): string => createHash('sha256').update(fen).digest('hex').slice(0, 8);

const write = (puzzles: readonly Puzzle[]): void => {
  const modeOf = (puzzle: Puzzle) => MODES.indexOf(parseFen(puzzle.fen).mode);
  const sorted = [...puzzles].sort((a, b) => modeOf(a) - modeOf(b) || a.line.length - b.line.length || a.id.localeCompare(b.id));
  // The same field order for every puzzle, whichever way it was built.
  const ordered = ({ id, fen, line, kind, quiet, source }: Puzzle): Puzzle => ({
    id,
    fen,
    line,
    kind,
    ...(quiet ? { quiet } : {}),
    ...(source ? { source } : {}),
  });
  const body = sorted.map((puzzle) => `  ${JSON.stringify(ordered(puzzle))},`).join('\n');
  writeFileSync(
    OUTPUT,
    `// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors\n` +
      `// SPDX-License-Identifier: AGPL-3.0-or-later\n\n` +
      `import type { Puzzle } from './puzzles.ts';\n\n` +
      `// Generated by scripts/puzzles.ts from self-play and from games played on ligungi. Do not edit by hand.\n` +
      `export const PUZZLES: readonly Puzzle[] = [\n${body}\n];\n`,
  );
};

/** --quiet: the quiet moves of every mate already in the file, worked out again, one puzzle at a time per worker. */
const refreshQuiet = async (workers: number): Promise<void> => {
  const puzzles = new Map(PUZZLES.map((puzzle) => [puzzle.id, puzzle]));
  const mates = PUZZLES.filter((puzzle) => puzzle.kind === 'mate' && puzzle.line.length > 1);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(workers, mates.length) },
      () =>
        new Promise<void>((resolve, reject) => {
          const thread = new Worker(new URL(import.meta.url), { workerData: { quiet: true } });
          const send = () => {
            if (next >= mates.length) return void thread.terminate().then(() => resolve());
            const { id, fen, line } = mates[next++]!;
            thread.postMessage({ id, fen, line });
          };
          thread.on('message', (message: 'ready' | { id: string; quiet: string[][] | undefined }) => {
            if (message !== 'ready') {
              const { quiet: _old, ...puzzle } = puzzles.get(message.id)!;
              puzzles.set(message.id, { ...puzzle, ...(message.quiet ? { quiet: message.quiet } : {}) });
              done++;
              if (done % WRITE_EVERY === 0) write([...puzzles.values()]);
              process.stdout.write(`\r${done}/${mates.length} mates`);
            }
            send();
          });
          thread.on('error', reject);
        }),
    ),
  );
  write([...puzzles.values()]);
  const withQuiet = [...puzzles.values()].filter((puzzle) => puzzle.quiet).length;
  process.stdout.write(`\n${withQuiet} mates have quiet moves.\n`);
};

if (isMainThread) {
  const { values } = parseArgs({
    options: {
      games: { type: 'string', default: '100' },
      seed: { type: 'string', default: '1' },
      workers: { type: 'string' },
      positions: { type: 'string' },
      komugi: { type: 'boolean', default: false },
      quiet: { type: 'boolean', default: false },
    },
  });
  if (values.quiet) {
    await refreshQuiet(Number(values.workers ?? Math.max(1, availableParallelism() - 1)));
    process.exit(0);
  }
  const given = values.positions ? gamesOf(values.positions) : null;
  const games = given ? given.length : Number(values.games);
  const seed = Number(values.seed);
  const workers = Math.max(1, Math.min(games, Number(values.workers ?? Math.max(1, availableParallelism() - 1))));
  const known = new Map(PUZZLES.map((puzzle) => [puzzle.fen, puzzle]));
  for (const row of given?.flat() ?? []) {
    const puzzle = row.source && known.get(toFen(parseFen(row.fen)));
    if (puzzle && !puzzle.source) known.set(puzzle.fen, { ...puzzle, source: row.source! });
  }
  const before = known.size;
  let done = 0;
  let next = 0;
  // One game at a time per worker, the next to whichever is free: games take from seconds to many minutes.
  await Promise.all(
    Array.from(
      { length: workers },
      () =>
        new Promise<void>((resolve, reject) => {
          const thread = new Worker(new URL(import.meta.url), { workerData: { seed, komugi: values.komugi } });
          const send = () => {
            if (next >= games) return void thread.terminate().then(() => resolve());
            const index = next++;
            thread.postMessage({ index, rows: given ? given[index]! : null });
          };
          thread.on('message', (message: 'ready' | Found[]) => {
            if (message !== 'ready') {
              for (const puzzle of message) if (!known.has(puzzle.fen)) known.set(puzzle.fen, { id: idOf(puzzle.fen), ...puzzle });
              done++;
              if (done % WRITE_EVERY === 0) write([...known.values()]);
              process.stdout.write(`\r${done}/${games} games, ${known.size - before} new puzzles`);
            }
            send();
          });
          thread.on('error', reject);
        }),
    ),
  );
  write([...known.values()]);
  process.stdout.write(`\nWrote ${known.size} puzzles (${known.size - before} new).\n`);
} else if ((workerData as { quiet?: boolean }).quiet) {
  parentPort!.on('message', ({ id, fen, line }: { id: string; fen: string; line: string[] }) => {
    parentPort!.postMessage({ id, quiet: quietMoves(fen, line) });
  });
  parentPort!.postMessage('ready');
} else {
  const { seed, komugi: useKomugi } = workerData as { seed: number; komugi: boolean };
  const komugi = useKomugi ? await loadKomugi() : null;
  parentPort!.on('message', async ({ index, rows }: { index: number; rows: Row[] | null }) => {
    parentPort!.postMessage(rows ? await puzzlesOfPositions(rows, index, seed, komugi) : await puzzlesOfGame(index, seed, komugi));
  });
  parentPort!.postMessage('ready');
}
