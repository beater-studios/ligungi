// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Writes the conformance vectors of `ports/conformance` from the rules engine. It plays seeded games in every mode and
 * with every rule option, adds the positions of the lessons, the practice and the puzzles, names what each position
 * shows of the rules (a piece's reach on each tier, a blocked jump, a betrayal, a draft cut short), and keeps a small set
 * in which each of those appears twice, or once when play reached it a single time. Run it again after any change to the rules:
 *
 *   npm run conformance
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { LESSON_EXERCISES, PRACTICE_POSITIONS } from '../../packages/@ligungi/content/src/index.ts';
import { PUZZLES } from '../../packages/@ligungi/content/src/puzzle-data.ts';
import {
  AFTER_DRAFT,
  COLORS,
  Game,
  MODES,
  MODE_RULES,
  SQUARES,
  actionsOn,
  applyMove,
  crossedCells,
  dropFrontier,
  fileOf,
  findMarshal,
  forwardOf,
  handSize,
  hasLegalMove,
  initialPosition,
  isMarshalAttacked,
  legalMoves,
  moveToString,
  onBoard,
  opposite,
  parseFen,
  pseudoLegalMoves,
  rankOf,
  reachableSquares,
  relativeRank,
  rulebookParts,
  squareAt,
  toFen,
  topOf,
  type Color,
  type Move,
  type Position,
  type PositionOptions,
  type Role,
  type Square,
} from '../../packages/@ligungi/engine/src/index.ts';
import {
  KINDS,
  SETS,
  VECTORS_DIR,
  fileText,
  gameRow,
  hasOptions,
  notationRow,
  optionFlags,
  outcomeText,
  perft,
  positionRow,
  setupRow,
  vectorPath,
  type VectorKind,
  type VectorSet,
} from './vectors.ts';
import { MATES_PATH, PROBLEMS_PATH, matesText, problemsText } from './analysis.ts';
import { SEARCHED_PATH, WEIGHED_PATH, searchedText, weighedText } from './computer.ts';

/** How many of the kept positions show each thing a position can show. */
const POSITION_COVER = 2;
const GAME_COVER = 2;
const GAME_PLIES = 240;
/** Perft is counted from the starting positions and from positions with few moves, so checking it stays quick. */
const PERFT_POSITIONS = 16;
const PERFT_MOVES_MAX = 80;
/** A position gets a third depth when the second one counts fewer nodes than this. */
const PERFT_DEEP_BELOW = 600;

const seeded = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const pick = <T>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length)]!;

/** The forward jumps of the pieces that shoot over others: the furthest square at tier 1. */
const JUMP_BASE: Readonly<Partial<Record<Role, number>>> = { cannon: 3, archer: 2, musketeer: 2 };

const bucket = (count: number): string => (count < 2 ? String(count) : count < 10 ? '2-9' : count < 50 ? '10-49' : count < 150 ? '50-149' : '150+');

/** What a position shows of the rules, as names: the set kept covers each name seen in the pool. */
const featuresOf = (position: Position, legal: readonly Move[]): string[] => {
  const found = new Set<string>();
  const { mode, phase, turn } = position;
  const rules = MODE_RULES[mode];
  const hand = position.hands[turn];
  const heightAt = (square: Square): number => position.board[square]!.length;
  found.add(`turn:${mode}:${phase}:${turn}`);
  found.add(`moves:${mode}:${phase}:${bucket(legal.length)}`);
  if (position.firstPlayer === 'black') found.add(`first:black:${phase}`);
  if (hasOptions(position)) found.add(`options:${optionFlags(position)}:${phase}`);
  const missing = COLORS.filter((color) => findMarshal(position, color) === undefined);
  if (phase === 'play' && missing.length) found.add(`nomarshal:${missing.join('+')}`);
  const outcome = new Game(position).outcome;
  if (outcome) found.add(`outcome:${outcome.reason}:${mode}`);
  if (outcome?.reason === 'mate' && !isMarshalAttacked(position, turn)) found.add(`mate:unattacked:${mode}`);

  if (phase === 'draft') {
    found.add(`draft:${mode}:${hand.marshal ? 'marshal' : 'placed'}:${position.draftDone.white ? 'w' : ''}${position.draftDone.black ? 'b' : ''}`);
    if (handSize(hand) === 1) found.add(`draft:last:${mode}`);
  } else {
    if (isMarshalAttacked(position, turn)) found.add(`check:${mode}:${bucket(legal.length)}`);
    if (pseudoLegalMoves(position).length > legal.length) found.add(`pin:${mode}`);
    found.add(handSize(hand) > 0 ? `frontier:${dropFrontier(position, turn)}` : 'hand:empty');
  }

  for (const move of legal) {
    if (move.kind === 'done') {
      found.add(`done:${mode}:${turn === position.firstPlayer ? 'first' : 'second'}:${position.draftDone[opposite(turn)] ? 'after' : 'before'}`);
      continue;
    }
    const target = position.board[move.to]!;
    const levels = move.betray?.length ? `${move.betray.map((level) => level + 1).join('')}:${position.partialBetrayal ? 'partial' : 'all'}` : '';
    if (move.kind === 'drop') {
      found.add(`drop:${mode}:${phase}:${move.role}:${target.length}`);
      if (move.done) found.add(`dropdone:${mode}:${bucket(handSize(hand))}`);
      if (levels) found.add(`betray:drop:${levels}`);
      const swaps = legal.some((other) => other.kind === 'drop' && other.to === move.to && other.betray?.length);
      if (move.role === 'tactician' && phase === 'play' && !swaps && target.some((below) => below.color !== turn)) found.add('betray:drop:unaffordable');
      continue;
    }
    const tower = position.board[move.from]!;
    const piece = topOf(tower)!;
    const tier = tower.length;
    const sign = forwardOf(piece.color);
    const dx = (fileOf(move.to) - fileOf(move.from)) * sign;
    const dy = (rankOf(move.to) - rankOf(move.from)) * sign;
    const at = (x: number, y: number): Square => squareAt(fileOf(move.from) + x * sign, rankOf(move.from) + y * sign);
    found.add(`act:${mode}:${piece.role}:${tier}:${move.action}:${target.length}`);
    if (levels) found.add(`betray:move:${levels}`);
    if (move.action === 'stack') found.add(`stack:${topOf(target)!.color === piece.color ? 'own' : 'enemy'}:${target.length}`);
    if (move.action === 'capture') {
      found.add(
        topOf(target)!.role === 'marshal'
          ? 'capture:marshal'
          : `capture:keeps:${target.filter((below) => below.color === piece.color).length}:${target.length}`,
      );
      if (topOf(target)!.role === 'marshal' && isMarshalAttacked(applyMove(position, move), turn)) found.add('capture:marshal:exposed');
    }
    const jumps = JUMP_BASE[piece.role] !== undefined && dy >= 2;
    if (jumps && dx === 0) {
      const over = Math.max(0, ...Array.from({ length: dy - 1 }, (_, i) => heightAt(at(0, i + 1))));
      found.add(`jump:${turn}:${piece.role}:${tier}:${dy}:${over}`);
    } else if (jumps) {
      const over = Math.max(0, ...crossedCells(dx, dy).map(([x, y]) => heightAt(at(x, y))));
      found.add(`volley:${turn}:${tier}:${dx}:${over}`);
    } else {
      const far = Math.max(Math.abs(dx), Math.abs(dy)) > 3;
      found.add(`slide:${turn}:${piece.role}:${tier}:${far ? `${Math.sign(dx)},${Math.sign(dy)},far` : `${dx},${dy}`}`);
    }
  }
  if (phase === 'draft') return [...found];

  const betrayed = new Set(legal.flatMap((move) => (move.kind === 'move' && move.betray?.length ? [`${move.from}:${move.to}`] : [])));
  for (const from of SQUARES) {
    const tower = position.board[from]!;
    const piece = topOf(tower);
    if (piece?.color !== turn) continue;
    const tier = tower.length;
    const sign = forwardOf(piece.color);
    const at = (x: number, y: number): Square | undefined => {
      const file = fileOf(from) + x * sign;
      const rank = rankOf(from) + y * sign;
      return onBoard(file, rank) ? squareAt(file, rank) : undefined;
    };
    for (const to of reachableSquares(position, from)) {
      const target = position.board[to]!;
      const top = topOf(target);
      if (!top) continue;
      const actions = actionsOn(position, piece, tier, to);
      const full = target.length + 1 > rules.maxHeight;
      if (actions.length === 0) {
        if (target.length > tier) found.add(`no:taller:${tier}:${target.length}`);
        else if (top.role === 'marshal') found.add('no:ownMarshal');
        else found.add(full ? `no:ownFull:${mode}` : 'no:marshalStack');
      } else if (!actions.includes('stack') && top.role !== 'marshal') {
        found.add(full ? `captureOnly:full:${mode}` : 'captureOnly:marshalMover');
      }
      if (piece.role === 'tactician' && actions.includes('stack') && target.some((below) => below.color !== turn) && !betrayed.has(`${from}:${to}`)) {
        found.add('betray:unaffordable');
      }
    }
    const base = JUMP_BASE[piece.role];
    if (base !== undefined) {
      for (let distance = 1; distance < base + tier - 1; distance++) {
        const square = at(0, distance);
        if (square !== undefined && at(0, distance + 1) !== undefined && heightAt(square) > tier) found.add(`jumpBlocked:${piece.role}:${tier}:${distance}`);
      }
    }
    if (piece.role === 'archer') {
      for (let k = 1; k <= tier; k++) {
        for (const side of [-1, 1]) {
          if (at(side * k, k + 1) === undefined) continue;
          if (crossedCells(side * k, k + 1).some(([x, y]) => heightAt(at(x, y)!) > tier)) found.add(`volleyBlocked:${tier}:${k}`);
        }
      }
    }
  }
  if (handSize(hand) > 0) {
    const frontier = dropFrontier(position, turn);
    for (const square of SQUARES) {
      const target = position.board[square]!;
      const top = topOf(target);
      if (!top || relativeRank(square, turn) > frontier) continue;
      if (top.color !== turn) found.add('nodrop:enemy');
      else if (top.role === 'marshal') found.add('nodrop:marshal');
      else if (target.length + 1 > rules.maxHeight) found.add(`nodrop:full:${mode}`);
    }
  }
  return [...found];
};

/**
 * A small set of `items` in which every name seen appears `need` times (or as often as it exists): rarest names first,
 * each time taking the item that brings the most names still missing, the cheapest one on a tie.
 */
const cover = <T>(items: readonly T[], names: (item: T) => readonly string[], cost: (item: T) => number, need: number): T[] => {
  const index = new Map<string, number[]>();
  items.forEach((item, i) => {
    for (const name of names(item)) {
      const holders = index.get(name);
      if (holders) holders.push(i);
      else index.set(name, [i]);
    }
  });
  const needs = new Map([...index].map(([name, holders]) => [name, Math.min(need, holders.length)]));
  const order = [...index.keys()].sort((a, b) => index.get(a)!.length - index.get(b)!.length || (a < b ? -1 : 1));
  const chosen = new Set<number>();
  for (const name of order) {
    while (needs.get(name)! > 0) {
      let best = -1;
      let bestGain = -1;
      for (const i of index.get(name)!) {
        if (chosen.has(i)) continue;
        const gain = names(items[i]!).filter((other) => needs.get(other)! > 0).length;
        if (gain > bestGain || (gain === bestGain && cost(items[i]!) < cost(items[best]!))) {
          best = i;
          bestGain = gain;
        }
      }
      chosen.add(best);
      for (const other of names(items[best]!)) needs.set(other, needs.get(other)! - 1);
    }
  }
  return [...chosen].sort((a, b) => a - b).map((i) => items[i]!);
};

interface Candidate {
  readonly fen: string;
  readonly count: number;
  readonly names: readonly string[];
}

interface Played {
  readonly start: string;
  readonly moves: readonly string[];
  readonly names: readonly string[];
}

const pool: Record<VectorSet, Map<string, Candidate>> = { rulebook: new Map(), options: new Map() };
const games: Record<VectorSet, Played[]> = { rulebook: [], options: [] };
const notation: Record<VectorSet, Map<string, readonly [string, string]>> = { rulebook: new Map(), options: new Map() };

const setOf = (position: Position): VectorSet => (hasOptions(position) ? 'options' : 'rulebook');

/** `label` names a position written by hand, so the kept set always has it. */
const collect = (position: Position, legal: readonly Move[] = legalMoves(position), label?: string): void => {
  const fen = toFen(position);
  const candidates = pool[setOf(position)];
  const known = candidates.get(fen) ?? { fen, count: legal.length, names: featuresOf(position, legal) };
  candidates.set(fen, label ? { ...known, names: [...known.names, label] } : known);
};

const noteNotation = (position: Position, move: Move): void => {
  const parts = rulebookParts(position, move);
  const key = parts.done ? 'done' : `${parts.role}:${parts.level}:${parts.drop}:${parts.capture}:${parts.betray}:${parts.withDone}`;
  const examples = notation[setOf(position)];
  if (!examples.has(key)) examples.set(key, [toFen(position), moveToString(move)]);
};

const POLICIES = ['wander', 'hunter', 'placer', 'shuffler', 'mater'] as const;
type Policy = (typeof POLICIES)[number];

/** How often a player who may declare done does, by policy: `placer` never, so its drafts run until the hands are empty. */
const DONE_CHANCE: Readonly<Record<Policy, number>> = { wander: 0.05, hunter: 0.1, placer: 0, shuffler: 0.3, mater: 0.1 };

/** What a move of a game does, so the games kept play each of those: applying a move is only checked by playing it. */
const playNames = (position: Position, move: Move): string[] => {
  if (move.kind === 'done') return ['plays:done'];
  const target = position.board[move.to]!;
  const swap = move.betray?.length ? [`plays:betray:${move.kind}:${move.betray.length}:${position.partialBetrayal ? 'partial' : 'all'}`] : [];
  if (move.kind === 'drop') return [`plays:drop:${position.phase}:${target.length}`, ...(move.done ? ['plays:dropdone'] : []), ...swap];
  const top = topOf(target);
  const own = target.filter((below) => below.color === position.turn).length;
  const what =
    move.action === 'move'
      ? ''
      : move.action === 'stack'
        ? `:${top!.color === position.turn ? 'own' : 'enemy'}:${target.length}`
        : top!.role === 'marshal'
          ? ':marshal'
          : `:keeps${own}:${target.length}`;
  return [`plays:${move.action}${what}`, ...swap];
};

const declaresDone = (move: Move): boolean => move.kind === 'done' || (move.kind === 'drop' && move.done === true);

const takesMarshal = (position: Position, move: Move): boolean =>
  move.kind === 'move' && move.action === 'capture' && topOf(position.board[move.to]!)!.role === 'marshal';

const choose = (position: Position, legal: readonly Move[], policy: Policy, random: () => number, last: ReadonlyMap<Color, Move>): Move => {
  if (position.phase === 'draft') {
    const done = legal.filter(declaresDone);
    const others = legal.filter((move) => !declaresDone(move));
    return done.length > 0 && (others.length === 0 || random() < DONE_CHANCE[policy]) ? pick(done, random) : pick(others, random);
  }
  if (policy === 'shuffler') {
    const before = last.get(position.turn);
    const back =
      before?.kind === 'move'
        ? legal.find((move) => move.kind === 'move' && move.action === 'move' && move.from === before.to && move.to === before.from)
        : undefined;
    const quiet = legal.filter((move) => move.kind === 'move' && move.action === 'move');
    return back ?? pick(quiet.length ? quiet : legal, random);
  }
  if (policy === 'wander' || policy === 'placer') return pick(legal, random);
  const decisive = legal.find((move) => takesMarshal(position, move));
  if (decisive) return decisive;
  if (policy === 'mater') {
    const mate = legal.find((move) => {
      const next = applyMove(position, move);
      return isMarshalAttacked(next, next.turn) && !hasLegalMove(next);
    });
    if (mate) return mate;
  }
  const swaps = legal.filter((move) => move.kind !== 'done' && move.betray?.length);
  if (swaps.length > 0 && random() < 0.5) return pick(swaps, random);
  const captures = legal.filter((move) => move.kind === 'move' && move.action === 'capture');
  return captures.length > 0 && random() < 0.6 ? pick(captures, random) : pick(legal, random);
};

interface Script {
  readonly moves: readonly string[];
  /** A name of its own keeps the game, and each of its positions when `whole`, in the vectors. */
  readonly label: string;
  readonly whole?: boolean;
  /** How the game must stand after the moves; the generator stops when it does not. */
  readonly outcome?: string;
}

/** Plays a game from `start`, or `script` when given, keeping every position on the way for the pool. */
const play = (start: Position, policy: Policy, seed: number, script?: Script): void => {
  const random = seeded(seed);
  const game = new Game(start);
  const last = new Map<Color, Move>();
  const moves: string[] = [];
  const plays = new Set<string>();
  let draftEnd = '';
  while (!game.outcome && moves.length < (script?.moves.length ?? GAME_PLIES)) {
    const position = game.position;
    const legal = game.legalMoves();
    collect(position, legal, script?.whole ? `${script.label}:${moves.length}` : undefined);
    const scripted = script?.moves[moves.length];
    const move = scripted === undefined ? choose(position, legal, policy, random, last) : legal.find((candidate) => moveToString(candidate) === scripted);
    if (!move) throw new Error(`Scripted move ${scripted} is not legal in ${toFen(position)}`);
    noteNotation(position, move);
    for (const name of playNames(position, move)) plays.add(name);
    last.set(position.turn, move);
    const next = game.play(move);
    moves.push(moveToString(move));
    if (position.phase === 'draft' && next.phase === 'play') {
      const left = (color: Color) => (handSize(next.hands[color]) > 0 ? 'left' : 'empty');
      draftEnd = `draftEnd:${start.mode}:${left(start.firstPlayer)}:${left(opposite(start.firstPlayer))}:${next.turn === start.firstPlayer ? 'first' : 'second'}`;
    }
  }
  collect(game.position, undefined, script?.whole ? `${script.label}:${moves.length}` : undefined);
  if (script?.outcome !== undefined && outcomeText(game.outcome) !== script.outcome) {
    throw new Error(`${script.label} ends as ${outcomeText(game.outcome)}, not ${script.outcome}`);
  }
  const options = hasOptions(start) ? [`options:${optionFlags(start)}`] : [];
  const names = [
    `mode:${start.mode}:${policy}`,
    `first:${start.firstPlayer}`,
    `end:${start.mode}:${outcomeText(game.outcome)}`,
    ...(draftEnd ? [draftEnd] : []),
    ...options,
    ...plays,
  ];
  games[setOf(start)].push({ start: toFen(start), moves, names: script ? [...names, script.label] : names });
};

const OPTION_SETS: readonly PositionOptions[] = [
  { freeDraft: true },
  { doneWithLast: true },
  { freeDraft: true, doneWithLast: true },
  { fullDraft: true },
  { partialBetrayal: true },
  ...AFTER_DRAFT.filter((after) => after !== 'first').flatMap((afterDraft) => [
    { afterDraft },
    { afterDraft, freeDraft: true },
    { afterDraft, fullDraft: true },
    { afterDraft, doneWithLast: true },
  ]),
];

/** Short games written by hand for what random play seldom reaches. Each one is checked as it is played. */
const SCRIPTS: readonly (readonly [fen: string, moves: string, outcome: string])[] = [
  // The second player declares done while the first still holds pieces, and the first captures the Marshal at once.
  [toFen(initialPosition('advanced')), 'M*a1 M*e9 G*e3 done e3e9x', 'capture:w'],
  // The first player declares done and the second goes on placing alone.
  [toFen(initialPosition('intermediate')), 'M*e1 M*e9 done P*a7 P*b7 G*e8 done e1d1', '-'],
  // The same with Black placing first.
  [toFen(initialPosition('advanced', 'black')), 'M*e9 M*e1 done P*a3 G*e2 done e9d9', '-'],
  // The last piece but the Marshals is captured, which are not neighbours: a draw.
  ['8m/7P1/9/9/9/9/9/9/M8 b - advanced p w', 'i9h8x', 'insufficient'],
  // The Marshals as neighbours with nothing else left: the side to move captures.
  ['9/9/9/9/4m4/4M4/9/9/9 w - advanced p w', 'e4e5x', 'capture:w'],
  // Only the Marshals, apart: a draw before any move.
  ['m8/9/9/9/9/9/9/9/8M w - advanced p w', '', 'insufficient'],
  // No safe move with the Marshal not attacked: a loss all the same.
  ['8m/6G2/9/9/9/9/9/9/M8 b - advanced p w', '', 'mate:w'],
  // The Tactician dropped on a tower with the enemy Tactician below cannot swap it: the piece in hand is the one dropped.
  ['8m/9/9/9/4(tP)4/9/9/9/M8 w T advanced p w', 'T*e5', '-'],
  // Only the Marshals on the board, but a piece in hand, White's or Black's: the game goes on.
  ['m8/9/9/9/9/9/9/9/8M w P advanced p w', 'i1h1 a9b9', '-'],
  ['m8/9/9/9/9/9/9/9/8M w p advanced p w', 'i1h1 a9b9', '-'],
  // The same board comes back a fourth time with one piece less in hand: not a repetition, and the game goes on.
  ['8m/9/9/3p5/2P6/9/9/9/M8 w P advanced p w', 'a1b1 i9h9 b1a1 h9i9 a1b1 i9h9 b1a1 h9i9 P*d5 d6d5x a1b1 d5d6 b1b2 i9h9 b2a1 h9i9 a1b1', '-'],
  // The same board comes back with the other side to move: each side to move is counted apart.
  ['8m/9/9/9/2P2p3/9/9/9/M8 w - advanced p w', 'a1b1 i9h9 b1b2 h9i9 b2a1 i9h9 a1b1 h9h8 b1a1 h8i9 a1b1 i9h9 b1b2 h9i9 b2a1 i9h9', '-'],
  // Betrayal over two enemy pieces: all or nothing in the rulebook, any of them with the casual option.
  ['8m/9/9/9/5(ps)3/4(PT)4/9/9/M8 w PS advanced p w', 'e4f5=^12', '-'],
  ['8m/9/9/9/5(ps)3/4(PT)4/9/9/M8 w PS advanced p^ w', 'e4f5=^2', '-'],
  ['8m/9/9/9/5(ps)3/4(PT)4/9/9/M8 w P advanced p^ w', 'e4f5=^1', '-'],
  ['8m/9/9/9/5(ps)3/4(PT)4/9/9/M8 w P advanced p w', 'e4f5=', '-'],
];

const draftModes = MODES.filter((mode) => MODE_RULES[mode].draft);
let seed = 1;

for (const mode of MODES) {
  for (const policy of POLICIES) {
    if (policy === 'placer' && !MODE_RULES[mode].draft) continue;
    const runs = policy === 'wander' || policy === 'hunter' ? 6 : 2;
    for (let run = 0; run < runs; run++) play(initialPosition(mode, run === runs - 1 ? 'black' : 'white'), policy, seed++);
  }
}
for (const mode of draftModes) {
  for (const options of OPTION_SETS) {
    const start = initialPosition(mode, 'white', options);
    if (!hasOptions(start)) continue;
    for (const policy of ['wander', 'hunter', 'placer'] as const) play(start, policy, seed++);
  }
}
SCRIPTS.forEach(([fen, moves, outcome], i) =>
  play(parseFen(fen), 'wander', seed++, { moves: moves ? moves.split(' ') : [], label: `script:${i}`, whole: true, outcome }),
);
for (const puzzle of PUZZLES) play(parseFen(puzzle.fen), 'wander', seed++, { moves: puzzle.line, label: `puzzle:${puzzle.kind}:${puzzle.line.length}` });
for (const { fen } of [...PRACTICE_POSITIONS, ...LESSON_EXERCISES]) {
  for (const policy of ['hunter', 'mater'] as const) play(parseFen(fen), policy, seed++);
}

const MODE_ORDER = new Map<string, number>(MODES.map((mode, i) => [mode, i]));
const byModeThenText = (a: string, b: string): number => MODE_ORDER.get(a.split(' ')[3]!)! - MODE_ORDER.get(b.split(' ')[3]!)! || (a < b ? -1 : a > b ? 1 : 0);

const written: string[] = [];
for (const set of SETS) {
  const positions = cover(
    [...pool[set].values()],
    (candidate) => candidate.names,
    (candidate) => candidate.count,
    POSITION_COVER,
  )
    .map((candidate) => candidate.fen)
    .sort(byModeThenText);
  const kept = cover(
    games[set],
    (game) => game.names,
    (game) => game.moves.length,
    GAME_COVER,
  );

  const playable = positions.filter((fen) => parseFen(fen).phase === 'play' && legalMoves(parseFen(fen)).length <= PERFT_MOVES_MAX);
  const step = Math.max(1, Math.floor(playable.length / PERFT_POSITIONS));
  const starts = set === 'rulebook' ? MODES.map((mode) => toFen(initialPosition(mode))) : [];
  const perftRows: string[][] = [];
  for (const fen of [...starts, ...playable.filter((_, i) => i % step === 0).slice(0, PERFT_POSITIONS)]) {
    const position = parseFen(fen);
    const second = perft(position, 2);
    perftRows.push([fen, '1', String(perft(position, 1))], [fen, '2', String(second)]);
    if (second < PERFT_DEEP_BELOW) perftRows.push([fen, '3', String(perft(position, 3))]);
  }

  const setups = new Map<string, string[]>();
  for (const first of ['white', 'black'] as const) {
    for (const mode of MODES) {
      for (const options of set === 'rulebook' ? [{}] : OPTION_SETS) {
        const start = initialPosition(mode, first, options);
        if (hasOptions(start) !== (set === 'options')) continue;
        const row = setupRow(mode, first === 'white' ? 'w' : 'b', optionFlags(start));
        setups.set(row.join(' '), row);
      }
    }
  }

  const rows: Record<VectorKind, string[][]> = {
    setups: [...setups.values()],
    positions: positions.map(positionRow),
    games: kept.map((game) => gameRow(game.start, game.moves)),
    perft: perftRows,
    notation: [...notation[set].values()].map(([fen, move]) => notationRow(fen, move)).sort((a, b) => byModeThenText(a[0]!, b[0]!) || (a[1]! < b[1]! ? -1 : 1)),
  };
  mkdirSync(`${VECTORS_DIR}/${set}`, { recursive: true });
  for (const kind of KINDS) {
    const text = fileText(kind, rows[kind]);
    writeFileSync(vectorPath(set, kind), text);
    written.push(`${relative(process.cwd(), vectorPath(set, kind))}: ${rows[kind].length} rows, ${Math.round(text.length / 1024)} KiB`);
  }
  const names = new Set([...pool[set].values()].flatMap((candidate) => candidate.names));
  written.push(`  ${set}: ${pool[set].size} positions and ${games[set].length} games played, ${names.size} things to show`);
}
// The stronger computer is weighed and searched on positions the loop above has just written, and the editor and the
// analysis are asked about them too.
mkdirSync(`${VECTORS_DIR}/computer`, { recursive: true });
mkdirSync(`${VECTORS_DIR}/analysis`, { recursive: true });
for (const [path, write] of [
  [WEIGHED_PATH, weighedText],
  [SEARCHED_PATH, searchedText],
  [PROBLEMS_PATH, problemsText],
  [MATES_PATH, matesText],
] as const) {
  const text = write();
  writeFileSync(path, text);
  written.push(
    `${relative(process.cwd(), path)}: ${text.split('\n').filter((line) => line && !line.startsWith('#')).length} rows, ${Math.round(text.length / 1024)} KiB`,
  );
}
console.log(written.join('\n'));
