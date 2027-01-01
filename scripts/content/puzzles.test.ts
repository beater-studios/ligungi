// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PUZZLES } from '../../packages/@ligungi/content/src/puzzle-data.ts';
import { solvesPuzzle, startPuzzle } from '../../packages/@ligungi/content/src/index.ts';
import { PUZZLES_PATH, answers, everyMove, puzzlesText, readRows } from './puzzles.ts';

// The ports carry this file, so it must say what the site says: after a change to the puzzles or to how they are judged,
// `npm run content` writes it again.
test("the puzzles of the ports are the site's, judged as the site judges them", () => {
  assert.equal(readFileSync(PUZZLES_PATH, 'utf8'), puzzlesText(), 'ports/content/puzzles.tsv is out of date: run npm run content');
});

/** The moves of the solver down the first answer of each step, which is how a port shows the solution. */
const firstAnswers = (answers: string): string[] => {
  const first = answers.split(/[ )]/)[0]!;
  const reply = first.indexOf(':');
  if (reply < 0) return [first];
  return [first.slice(0, reply), ...firstAnswers(answers.slice(answers.indexOf('(') + 1))];
};

test("the first answer of each step is the puzzle's own solution", () => {
  const rows = readRows(PUZZLES_PATH);
  assert.equal(rows.length, PUZZLES.length);
  rows.forEach((row, index) => {
    const puzzle = PUZZLES[index]!;
    const solution = firstAnswers(row[6]!);
    assert.deepEqual(
      solution,
      puzzle.line.filter((_, ply) => ply % 2 === 0),
      puzzle.id,
    );
    assert.ok(solvesPuzzle(puzzle, solution), puzzle.id);
    assert.equal(Number(row[2]), solution.length, puzzle.id);
  });
});

// The file is written asking the judge only about the moves that can be right. Here it is asked about every legal move,
// for the puzzles with the fewest of them of each kind and length, which is what there is time for.
test('no move the judge takes as right is missing from the answers', () => {
  const rows = readRows(PUZZLES_PATH);
  const seen = new Map<string, number>();
  PUZZLES.forEach((puzzle, index) => {
    const shape = `${puzzle.kind}:${puzzle.line.length}:${puzzle.wins ? 'wins' : ''}:${puzzle.saves ? 'saves' : ''}`;
    const count = seen.get(shape) ?? 0;
    if (count >= 2) return;
    seen.set(shape, count + 1);
    assert.equal(answers(puzzle, startPuzzle(puzzle), everyMove), rows[index]![6], puzzle.id);
  });
});
