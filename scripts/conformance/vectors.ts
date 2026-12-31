// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The conformance vectors of `ports/conformance`: what the rules engine answers for a set of positions and games, so an
 * engine written in another language can be checked against it. The format is described in `ports/conformance/README.md`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  Game,
  MODES,
  applyMove,
  initialPosition,
  isMarshalAttacked,
  legalMoves,
  moveToRulebook,
  moveToString,
  parseFen,
  parseMove,
  toFen,
  type AfterDraft,
  type Mode,
  type Outcome,
  type Position,
} from '../../packages/@ligungi/engine/src/index.ts';

export const VECTORS_DIR = fileURLToPath(new URL('../../ports/conformance', import.meta.url));

/** `rulebook`: the official rules alone. `options`: positions and games with one of the casual rule options on. */
export const SETS = ['rulebook', 'options'] as const;
export type VectorSet = (typeof SETS)[number];

export const KINDS = ['setups', 'positions', 'games', 'perft', 'notation'] as const;
export type VectorKind = (typeof KINDS)[number];

export const vectorPath = (set: VectorSet, kind: VectorKind): string => `${VECTORS_DIR}/${set}/${kind}.tsv`;

/** Whether a position has a rule option the rulebook does not have. */
export const hasOptions = (position: Position): boolean =>
  position.freeDraft || position.doneWithLast || position.fullDraft || position.partialBetrayal || position.afterDraft !== 'first';

const LETTER = { white: 'w', black: 'b' } as const;

export const outcomeText = (outcome: Outcome | undefined): string => {
  if (!outcome) return '-';
  return outcome.winner ? `${outcome.reason}:${LETTER[outcome.winner]}` : outcome.reason;
};

/** The rule options of a position as its FEN writes them after the phase letter (`+!s`), or `-` for the rulebook. */
export const optionFlags = (position: Position): string =>
  toFen(position)
    .split(' ')[4]!
    .replace(/^(?:p|dw?b?)/, '') || '-';

const AFTER_DRAFT_LETTERS: Readonly<Record<string, AfterDraft>> = { s: 'second', f: 'finishedFirst', l: 'finishedLast' };

/** The position a game starts from in a mode, by who places or moves first and the rule options. */
export const setupRow = (mode: string, first: string, flags: string): string[] => {
  const match = /^(\+?)(\*?)(!?)(\^?)([sfl]?)$/.exec(flags === '-' ? '' : flags);
  if (!match || !(MODES as readonly string[]).includes(mode) || (first !== 'w' && first !== 'b')) throw new Error(`Bad setup ${mode} ${first} ${flags}`);
  const position = initialPosition(mode as Mode, first === 'w' ? 'white' : 'black', {
    freeDraft: match[1] === '+',
    fullDraft: match[2] === '*',
    doneWithLast: match[3] === '!',
    partialBetrayal: match[4] === '^',
    afterDraft: AFTER_DRAFT_LETTERS[match[5]!] ?? 'first',
  });
  return [mode, first, flags, toFen(position)];
};

/** `fen`, whether the side to move has its Marshal attacked, how a game starting there stands, and the legal moves. */
export const positionRow = (fen: string): string[] => {
  const position = parseFen(fen);
  const moves = legalMoves(position).map(moveToString).sort();
  return [fen, isMarshalAttacked(position, position.turn) ? 'check' : '-', outcomeText(new Game(position).outcome), String(moves.length), moves.join(' ')];
};

/** The start, the moves played, how the game stands after them and the position it reached. */
export const gameRow = (start: string, moves: readonly string[]): string[] => {
  const game = new Game(parseFen(start));
  for (const move of moves) game.play(move);
  return [start, moves.join(' '), outcomeText(game.outcome), toFen(game.position)];
};

/** Move sequences of `depth` moves from a position, counted with the move generator alone: no game ends on the way. */
export const perft = (position: Position, depth: number): number => {
  if (depth === 0) return 1;
  const moves = legalMoves(position);
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const move of moves) nodes += perft(applyMove(position, move), depth - 1);
  return nodes;
};

const perftRow = (fen: string, depth: number): string[] => [fen, String(depth), String(perft(parseFen(fen), depth))];

export const notationRow = (fen: string, move: string): string[] => {
  const parsed = parseMove(move);
  if (!parsed) throw new Error(`Bad move ${move}`);
  return [fen, move, moveToRulebook(parseFen(fen), parsed)];
};

/** What the engine answers for the first columns of a row, to compare with the row as written. */
export const expectedRow = (kind: VectorKind, row: readonly string[]): string[] => {
  if (kind === 'setups') return setupRow(row[0]!, row[1]!, row[2]!);
  if (kind === 'positions') return positionRow(row[0]!);
  if (kind === 'games') return gameRow(row[0]!, row[1] ? row[1].split(' ') : []);
  if (kind === 'perft') return perftRow(row[0]!, Number(row[1]));
  return notationRow(row[0]!, row[1]!);
};

const HEADERS: Readonly<Record<VectorKind, string>> = {
  setups: 'mode\tfirst\toptions\tfen',
  positions: 'fen\tcheck\toutcome\tcount\tmoves',
  games: 'start\tmoves\toutcome\tfinal',
  perft: 'fen\tdepth\tnodes',
  notation: 'fen\tmove\trulebook',
};

export const fileText = (kind: VectorKind, rows: readonly (readonly string[])[]): string =>
  [
    '# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors',
    '# SPDX-License-Identifier: AGPL-3.0-or-later',
    '#',
    '# Generated by scripts/conformance/generate.ts from the rules engine. Do not edit by hand.',
    `# Columns, separated by tabs: ${HEADERS[kind].replaceAll('\t', ', ')}. See ../README.md.`,
    ...rows.map((row) => row.join('\t')),
    '',
  ].join('\n');

/** The rows of a vector file: lines that start with `#` and empty lines are skipped. */
export const readRows = (path: string): string[][] =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split('\t'));
