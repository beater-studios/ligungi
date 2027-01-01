// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LESSON_EXERCISES, PRACTICE_POSITIONS } from '../../packages/@ligungi/content/src/index.ts';
import { LESSONS_PATH, PLAYS_PATH, PRACTICE_PATH, lessonsText, playsText, practiceText } from './lessons.ts';
import { readRows } from './puzzles.ts';
import { LANGUAGES, TEXTS_PATH, textsText } from './texts.ts';

// The ports carry these files, so they must say what the site says: after a change to the lessons, the practice
// positions, how they are judged or their texts, `npm run content` writes them again.
test("the lessons, the practice positions and the texts of the ports are the site's", () => {
  for (const [path, text] of [
    [LESSONS_PATH, lessonsText()],
    [PLAYS_PATH, playsText()],
    [PRACTICE_PATH, practiceText()],
    [TEXTS_PATH, textsText()],
  ] as const) {
    assert.equal(readFileSync(path, 'utf8'), text, `${path} is out of date: run npm run content`);
  }
});

/** The moves of the solver down the first answer of each step. */
const firstAnswers = (answers: string): string[] => {
  const first = answers.split(/[ )]/)[0]!;
  const reply = first.indexOf(':');
  if (reply < 0) return [first];
  return [first.slice(0, reply), ...firstAnswers(answers.slice(answers.indexOf('(') + 1))];
};

test('every exercise and practice position is there, and a mate takes the moves its goal says', () => {
  const rows = readRows(LESSONS_PATH);
  assert.deepEqual(
    rows.map((row) => row[1]),
    LESSON_EXERCISES.map((exercise) => exercise.id),
  );
  rows.forEach((row, index) => {
    const exercise = LESSON_EXERCISES[index]!;
    if (exercise.goal.kind !== 'mate') return assert.equal(row[5], '-', exercise.id);
    assert.equal(firstAnswers(row[5]!).length, exercise.goal.moves, exercise.id);
  });
  assert.deepEqual(
    readRows(PRACTICE_PATH).map((row) => row[1]),
    PRACTICE_POSITIONS.map((position) => position.id),
  );
});

test('the plays reach the goal of every exercise the opponent does not move in, and end in every way a play can', () => {
  const plays = readRows(PLAYS_PATH);
  for (const exercise of LESSON_EXERCISES) {
    if (exercise.goal.kind === 'mate') continue;
    assert.ok(
      plays.some((row) => row[0] === exercise.id && row[2]!.split(' ').at(-1)!.startsWith('done=3')),
      exercise.id,
    );
  }
  for (const end of ['done=3', 'done=2', 'done=1', 'stuck', 'missed', 'play']) {
    assert.ok(
      plays.some((row) => row[2]!.split(' ').at(-1)!.split('/')[0] === end),
      end,
    );
  }
});

test('the texts are sorted by key and have what every exercise and practice position says, in each language', () => {
  const rows = readRows(TEXTS_PATH);
  const keys = rows.map((row) => row[0]!);
  assert.deepEqual(
    keys,
    [...keys].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))),
  );
  const texts = new Map(rows.map((row) => [row[0]!, row.slice(1)]));
  const wanted = [
    ...LESSON_EXERCISES.flatMap((exercise) => [`lessons.exercises.${exercise.id}.instruction`, `lessons.exercises.${exercise.id}.hint`]),
    ...PRACTICE_POSITIONS.map((position) => `practice.positions.${position.id}`),
  ];
  for (const key of wanted) {
    const row = texts.get(key);
    assert.equal(row?.length, LANGUAGES.length, key);
    for (const text of row!) assert.ok(text.length > 0, key);
  }
});
