// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What the site's board editor and analysis board answer: what keeps a position set up by hand from being one a game
 * can be in (`positionProblems` of the rules engine), and the forced mate the analysis finds (`findMate`, over the mate
 * search of `packages/@ligungi/bot`). A port that has them is checked against these, as its rules are against the
 * other vectors.
 */
import { findMate } from '../../apps/web/src/pages/analysis/mateSearch.ts';
import { PUZZLES } from '../../packages/@ligungi/content/src/puzzle-data.ts';
import {
  COLORS,
  MODES,
  ROLES,
  findMarshal,
  legalMoves,
  moveToString,
  parseFen,
  positionProblems,
  toFen,
  type Color,
  type Piece,
  type Position,
  type Role,
} from '../../packages/@ligungi/engine/src/index.ts';
import { VECTORS_DIR, readRows, vectorPath } from './vectors.ts';

export const PROBLEMS_PATH = `${VECTORS_DIR}/analysis/problems.tsv`;
export const MATES_PATH = `${VECTORS_DIR}/analysis/mates.tsv`;

const seeded = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/** The positions of the rulebook set past the draft. */
const played = (): Position[] =>
  readRows(vectorPath('rulebook', 'positions'))
    .map((row) => parseFen(row[0]!))
    .filter((position) => position.phase === 'play');

/** A position as someone at the editor leaves it. */
interface Edited {
  mode: Position['mode'];
  turn: Color;
  board: Piece[][];
  hands: Record<Color, Record<Role, number>>;
}

/** The tallest tower a port keeps, whatever the mode allows. */
const TALLEST = 3;

/**
 * A few changes by hand to a position of a game, each of them what the editor lets a person do: a piece put on a
 * square or taken off it, a piece into a hand or out of it, the other side to move, another mode.
 */
const edit = (position: Position, random: () => number): Position => {
  const edited: Edited = {
    mode: position.mode,
    turn: position.turn,
    board: position.board.map((tower) => [...tower]),
    hands: { white: { ...position.hands.white }, black: { ...position.hands.black } },
  };
  const any = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const changes = Math.floor(random() * 4);
  for (let change = 0; change < changes; change++) {
    const tower = any(edited.board);
    const color = any(COLORS);
    const role = any(ROLES);
    const kind = Math.floor(random() * 8);
    if (kind <= 1 && tower.length < TALLEST) tower.push({ role, color });
    else if (kind <= 3) tower.pop();
    else if (kind === 4) edited.hands[color][role] = Math.min(9, edited.hands[color][role] + 1);
    else if (kind === 5) edited.hands[color][role] = Math.max(0, edited.hands[color][role] - 1);
    else if (kind === 6) edited.turn = edited.turn === 'white' ? 'black' : 'white';
    else if (kind === 7) edited.mode = any(MODES);
  }
  return { ...position, ...edited };
};

/** How many positions of each mode are edited. */
const EDITED_A_MODE = 60;

/** The problems of a position by kind, in the order of the alphabet, each once: what a port can tell without words. */
export const problemsRows = (): string[][] => {
  const random = seeded(20270101);
  const positions = played();
  const rows = new Map<string, string>();
  for (const mode of MODES) {
    const ofMode = positions.filter((position) => position.mode === mode);
    for (let count = 0; count < EDITED_A_MODE; count++) {
      const position = edit(ofMode[Math.floor(random() * ofMode.length)]!, random);
      const kinds = [...new Set(positionProblems(position).map((problem) => problem.kind))].sort();
      rows.set(toFen(position), kinds.join(',') || '-');
    }
  }
  return [...rows].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([fen, kinds]) => [fen, kinds]);
};

/** Mate problems of each length, and positions of games, most of which have no mate to find. */
const MATE_PUZZLES_A_LENGTH = 8;
const MATE_POSITIONS = 24;

const mateRow = (fen: string): string[] => {
  const found = findMate(parseFen(fen));
  return [fen, String(found?.moves ?? 0), found ? found.line.map(moveToString).join(' ') : '-'];
};

/** The mate the analysis finds in a position, as far as it looks there: how many moves it takes, and its line. */
export const matesRows = (): string[][] => {
  const fens: string[] = [];
  for (const length of [1, 2, 3]) {
    fens.push(
      ...PUZZLES.filter((puzzle) => puzzle.kind === 'mate' && puzzle.line.length === 2 * length - 1)
        .slice(0, MATE_PUZZLES_A_LENGTH)
        .map((puzzle) => puzzle.fen),
    );
  }
  const games = played().filter(
    (position) => findMarshal(position, 'white') !== undefined && findMarshal(position, 'black') !== undefined && legalMoves(position).length > 0,
  );
  const step = Math.max(1, Math.floor(games.length / MATE_POSITIONS));
  fens.push(
    ...games
      .filter((_, index) => index % step === 0)
      .slice(0, MATE_POSITIONS)
      .map(toFen),
  );
  return [...new Set(fens)].map(mateRow);
};

const text = (what: string, columns: readonly string[], rows: readonly string[][]): string =>
  [
    '# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors',
    '# SPDX-License-Identifier: AGPL-3.0-or-later',
    '#',
    `# Generated by scripts/conformance/generate.ts from ${what}. Do not edit by hand.`,
    `# Columns, separated by tabs: ${columns.join(', ')}. See README.md.`,
    ...rows.map((row) => row.join('\t')),
    '',
  ].join('\n');

export const problemsText = (): string => text('what keeps a position set up by hand from being valid on the site', ['fen', 'problems'], problemsRows());
export const matesText = (): string => text("the mate the site's analysis finds", ['fen', 'moves', 'line'], matesRows());
