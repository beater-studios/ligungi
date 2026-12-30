// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Generates the puzzles: the computer plays games against itself, or the positions of a file are gone through game by
 * game, and three kinds of positions become puzzles, each with its solution line.
 *
 * - Mate: the side to move mates in 1 to 3 moves (3 only with few pieces in hand, `MATE_IN_3_HAND`), every one attacking
 *   the Marshal (tsume), with a single first move of that kind and few others that win (`WINNING_FIRST_MAX`).
 * - Material: one move wins material, clearly better than every other move at two search depths, and the line goes on
 *   while the solver keeps a single good move, until the material is won.
 * - Defense: the opponent threatens mate, and all but one or two of the moves (`SAVES_MAX`) let it mate by force in 1 or 2.
 *
 * Mates also store every other way to win by force as fast, attacking the Marshal or not (`Puzzle.wins`, worked out by
 * scripts/mate-wins.ts), which the pages accept. A mate that takes longer than `WINS_MINUTES` to work out is left out,
 * since the pages could mark a right move as wrong.
 *
 * Puzzles already in packages/@ligungi/content/src/puzzle-data.ts keep their ids, so running it again only adds new ones. The
 * file is written every few games, so a long run can be stopped without losing what it found.
 *
 *   node scripts/puzzles.ts [--games 100] [--seed 1] [--workers 4] [--komugi] [--kind defense]
 *   node scripts/puzzles.ts --positions <file> [--komugi] [--kind defense]
 *   node scripts/puzzles.ts --wins [--minutes 2] [--workers 4]
 *
 * --positions reads rows of { game, fen } (as `scripts/tune.ts selfplay` writes them), one game's positions in order,
 * such as the positions of games played on ligungi: they hold the mistakes people make, which self-play does not. A row
 * may carry `source` ({ game, ply }: the game's id on ligungi and the moves played before the position), which the page
 * links to once the puzzle is over; a puzzle already in the file takes the source of a row with its position.
 * --komugi keeps a material puzzle only when every move of its solver is also the one Komugi's network rates best, by a
 * clear margin (`scripts/komugi.ts`, on a developer machine), which leaves out the ones it cannot judge (every mode but
 * Advanced with the rulebook draft). Mates need no second opinion: the search proves them.
 * --kind looks for puzzles of that kind only (mate, material or defense); material ones take most of the time.
 * --wins finds no new puzzles: it works out the winning moves of the mates already in the file again, and takes out those
 * with too many. One that does not finish in --minutes stays as it is, since a longer run may have worked it out: the
 * hardest took four hours of processor time.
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
import { onlyLine, winningMoves, winsWithin } from './mate-wins.ts';

const MAX_MATE = 3;
/**
 * Mates in 3 are looked for only while both hands together hold at most this many pieces: every piece in hand adds
 * dozens of drops at each of the five plies, and in games where players keep their army in hand one position could take
 * minutes. With more, mates in 1 and 2 only.
 */
const MATE_IN_3_HAND = 4;
/** A mate with more winning first moves than this teaches little: nearly anything solves it. */
const WINNING_FIRST_MAX = 3;
const WINS_MINUTES = 2;
const MAX_PLIES = 400;
/** A material puzzle wins at least this much (a bit over two Soldiers), and its move beats the second best by as much. */
const GAIN = 250;
const GAP = 250;
const MAX_SOLVER_MOVES = 3;
/** Plies skipped after a material puzzle, so one game does not give the same tactic twice. */
const MATERIAL_SPACING = 6;
/** A defense puzzle's opponent mates in at most this many moves after a wrong move. */
const THREAT_MOVES = 2;
/** With more moves that stop the mate, or fewer legal moves to choose from, a guess solves it. */
const SAVES_MAX = 2;
const DEFENSE_LEGAL_MIN = 8;
/** Below this score even the best defense is lost, and finding it teaches little. */
const DEFENSE_SCORE_MIN = -1000;
/** Plies skipped after a defense puzzle, so one attack does not give the same puzzle twice. */
const DEFENSE_SPACING = 10;
/** How much Komugi's expected score for the puzzle's move must beat its second best move's, with --komugi. */
const KOMUGI_GAP = 0.1;
const OUTPUT = new URL('../packages/@ligungi/content/src/puzzle-data.ts', import.meta.url);
const WRITE_EVERY = 5;

type Found = Omit<Puzzle, 'id'>;
type Kind = Puzzle['kind'];
const KINDS: readonly Kind[] = ['mate', 'material', 'defense'];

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

/** A mate's stored fields, or why it is no puzzle: too many winning first moves (`many`), or not worked out in time (`late`). */
const matePuzzle = (fen: string, line: readonly string[], minutes = WINS_MINUTES): Found | 'many' | 'late' => {
  const moves = Math.ceil(line.length / 2);
  const base = { fen, line, kind: 'mate' as const };
  if (moves === 1) return base;
  const { wins, open } = winningMoves(parseFen(fen), moves, line, Date.now() + minutes * 60_000);
  if (Object.keys(wins).length > WINNING_FIRST_MAX) return 'many';
  if (open.length > 0) return 'late';
  return onlyLine(wins, line) ? base : { ...base, wins };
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
 * A material puzzle from this position, or null: see the header for the conditions. `pick` (with --komugi) gives the move
 * the solver must play in a position, or null when no single one stands out. It is asked before the deep analysis, which
 * scores every move and takes minutes where hundreds of drops are legal. The later moves are asked about too: once the
 * first one wins the game, others are often as good as the stored line, and the pages would refuse them.
 */
const materialPuzzle = async (position: Position, random: () => number, pick?: (at: Position) => Promise<string | null>): Promise<Found | null> => {
  const base = evaluateForSideToMove(position, BASE_WEIGHTS);
  const quick = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 2 }, random, BASE_WEIGHTS).choose(position);
  if (quick.score - base < GAIN || quick.score >= 90_000 || mateDistance(position, 2) !== null) return null;
  const wanted = await pick?.(position);
  if (wanted === null) return null;
  const first = singleBest(position, true);
  if (!first || first.score - base < GAIN || first.score >= 90_000) return null;
  const solver = position.turn;
  const before = material(position, solver);
  const line: string[] = [];
  let current = position;
  for (let step = 0; step < MAX_SOLVER_MOVES; step++) {
    const expected = step === 0 ? wanted : await pick?.(current);
    if (expected === null) return null;
    const best = step === 0 ? first : singleBest(current, false);
    if (!best || (expected !== undefined && moveToString(best.move) !== expected)) return null;
    line.push(moveToString(best.move));
    current = applyMove(current, best.move);
    if (material(current, solver) - before >= GAIN) return { fen: toFen(position), line, kind: 'material' };
    const reply = new Searcher({ timeMs: Number.POSITIVE_INFINITY, maxDepth: 3 }, random, BASE_WEIGHTS).choose(current);
    line.push(moveToString(reply.move));
    current = applyMove(current, reply.move);
  }
  return null;
};

/** Whether the side to move is attacked, or would be mated within `THREAT_MOVES` if it passed. */
const isThreatened = (position: Position): boolean =>
  isMarshalAttacked(position, position.turn) || mateDistance({ ...position, turn: opposite(position.turn) }, THREAT_MOVES) !== null;

/** A defense puzzle from this position, where the side to move has no mate of its own, or null. */
const defensePuzzle = (position: Position): Found | null => {
  const moves = legalMoves(position);
  if (moves.length < DEFENSE_LEGAL_MIN || !isThreatened(position)) return null;
  const saves: Position[] = [];
  const texts: string[] = [];
  for (const move of moves) {
    const next = applyMove(position, move);
    if (legalMoves(next).length === 0) return null;
    if (mateDistance(next, THREAT_MOVES) !== null) continue;
    saves.push(next);
    texts.push(moveToString(move));
    if (saves.length > SAVES_MAX) return null;
  }
  if (saves.length === 0) return null;
  // The search above keeps to moves that attack the Marshal. A defense that loses to a quiet one is no defense, and the
  // tests could not tell why it is refused, so the position is left out.
  const deadline = Date.now() + WINS_MINUTES * 60_000;
  if (saves.some((next) => winsWithin(next, THREAT_MOVES, deadline) !== false)) return null;
  const [best] = analyser.analyse(position, 2).filter(({ move }) => texts.includes(moveToString(move)));
  if (!best || best.score < DEFENSE_SCORE_MIN) return null;
  return { fen: toFen(position), line: [moveToString(best.move)], kind: 'defense', ...(texts.length > 1 ? { saves: texts } : {}) };
};

/** The move Komugi rates best, when it beats the next one by `KOMUGI_GAP`; null otherwise. */
const komugiPick = async (komugi: Komugi, position: Position): Promise<string | null> => {
  const [best, second] = await komugiChoices(komugi, position);
  return best && (!second || best.score - second.score >= KOMUGI_GAP) ? moveToString(best.move) : null;
};

/** Goes through one game's positions in order: at most one mate of each length, the others spaced out. `only`: a single kind. */
const scanner = (random: () => number, komugi: Komugi | null, only: Kind | null) => {
  const mates = new Map<number, Found>();
  const found: Found[] = [];
  let lastMaterial = -MATERIAL_SPACING;
  let lastDefense = -DEFENSE_SPACING;
  const visit = async (position: Position, ply: number): Promise<void> => {
    // A Marshal left attacked on the opponent's move only happens right after the draft: not a puzzle position. A game's
    // last position may also be over (no Marshal, or no move left), when it comes from a file.
    if (position.phase !== 'play' || isMarshalAttacked(position, opposite(position.turn))) return;
    if (findMarshal(position, 'white') === undefined || findMarshal(position, 'black') === undefined || legalMoves(position).length === 0) return;
    const depth = handSize(position.hands.white) + handSize(position.hands.black) <= MATE_IN_3_HAND ? MAX_MATE : MAX_MATE - 1;
    const moves = mateDistance(position, depth);
    if (moves !== null) {
      if (only && only !== 'mate') return;
      if (!mates.has(moves) && mateSolutions(position, moves).length === 1) {
        const puzzle = matePuzzle(toFen(position), mateLine(position, moves));
        if (typeof puzzle !== 'string') mates.set(moves, puzzle);
      }
      return;
    }
    if ((!only || only === 'defense') && ply - lastDefense >= DEFENSE_SPACING) {
      const puzzle = defensePuzzle(position);
      if (puzzle) {
        found.push(puzzle);
        lastDefense = ply;
        return;
      }
    }
    if ((!only || only === 'material') && ply - lastMaterial >= MATERIAL_SPACING && (!komugi || komugiJudges(position))) {
      const puzzle = await materialPuzzle(position, random, komugi ? (at) => komugiPick(komugi, at) : undefined);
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
const puzzlesOfGame = async (index: number, seed: number, komugi: Komugi | null, only: Kind | null): Promise<Found[]> => {
  const random = randomFor(seed, index);
  const game = new Game(initialPosition(MODES[index % MODES.length]!));
  const scan = scanner(random, komugi, only);
  for (let ply = 0; ply < MAX_PLIES && !game.outcome; ply++) {
    const position = game.position;
    await scan.visit(position, ply);
    game.play(chooseMove(position, random() < 0.5 ? 3 : 2, { random }));
  }
  return scan.puzzles();
};

/** The puzzles of one game given by its positions, each with the source of its row. */
const puzzlesOfPositions = async (rows: readonly Row[], index: number, seed: number, komugi: Komugi | null, only: Kind | null): Promise<Found[]> => {
  const scan = scanner(randomFor(seed, index), komugi, only);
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
  const ordered = ({ id, fen, line, kind, wins, saves, source }: Puzzle): Puzzle => ({
    id,
    fen,
    line,
    kind,
    ...(wins ? { wins } : {}),
    ...(saves ? { saves } : {}),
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

/** --wins: the winning moves of every mate already in the file, worked out again, one puzzle at a time per worker. */
const refreshWins = async (workers: number, minutes: number): Promise<void> => {
  const puzzles = new Map(PUZZLES.map((puzzle) => [puzzle.id, puzzle]));
  const mates = PUZZLES.filter((puzzle) => puzzle.kind === 'mate' && puzzle.line.length > 1);
  const out: string[] = [];
  const late: string[] = [];
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(workers, mates.length) },
      () =>
        new Promise<void>((resolve, reject) => {
          const thread = new Worker(new URL(import.meta.url), { workerData: { minutes } });
          const send = () => {
            if (next >= mates.length) return void thread.terminate().then(() => resolve());
            const { id, fen, line } = mates[next++]!;
            thread.postMessage({ id, fen, line });
          };
          thread.on('message', (message: 'ready' | { id: string; found: ReturnType<typeof matePuzzle> }) => {
            if (message !== 'ready') {
              const { source } = puzzles.get(message.id)!;
              if (message.found === 'late') late.push(message.id);
              else if (message.found !== 'many') puzzles.set(message.id, { id: message.id, ...message.found, ...(source ? { source } : {}) });
              else {
                puzzles.delete(message.id);
                out.push(message.id);
              }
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
  process.stdout.write(`\nTaken out: ${out.join(' ') || 'none'}\nNot finished, kept as they were: ${late.join(' ') || 'none'}\n`);
};

if (isMainThread) {
  const { values } = parseArgs({
    options: {
      games: { type: 'string', default: '100' },
      seed: { type: 'string', default: '1' },
      workers: { type: 'string' },
      positions: { type: 'string' },
      komugi: { type: 'boolean', default: false },
      kind: { type: 'string' },
      wins: { type: 'boolean', default: false },
      minutes: { type: 'string', default: String(WINS_MINUTES) },
    },
  });
  if (values.wins) {
    await refreshWins(Number(values.workers ?? Math.max(1, availableParallelism() - 1)), Number(values.minutes));
    process.exit(0);
  }
  const only = KINDS.find((kind) => kind === values.kind) ?? null;
  if (values.kind !== undefined && !only) throw new Error(`Unknown kind ${values.kind}: ${KINDS.join(', ')}`);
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
          const thread = new Worker(new URL(import.meta.url), { workerData: { seed, komugi: values.komugi, only } });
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
} else if ((workerData as { minutes?: number }).minutes) {
  const { minutes } = workerData as { minutes: number };
  parentPort!.on('message', ({ id, fen, line }: { id: string; fen: string; line: string[] }) => {
    parentPort!.postMessage({ id, found: matePuzzle(fen, line, minutes) });
  });
  parentPort!.postMessage('ready');
} else {
  const { seed, komugi: useKomugi, only } = workerData as { seed: number; komugi: boolean; only: Kind | null };
  const komugi = useKomugi ? await loadKomugi() : null;
  parentPort!.on('message', async ({ index, rows }: { index: number; rows: Row[] | null }) => {
    parentPort!.postMessage(rows ? await puzzlesOfPositions(rows, index, seed, komugi, only) : await puzzlesOfGame(index, seed, komugi, only));
  });
  parentPort!.postMessage('ready');
}
