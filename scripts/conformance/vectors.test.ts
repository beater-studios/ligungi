// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFen, toFen } from '../../packages/@ligungi/engine/src/index.ts';
import { KINDS, SETS, expectedRow, hasOptions, readRows, vectorPath } from './vectors.ts';

// The vectors are what every port is checked against, so the engine must still answer them as written: after a change
// to the rules, `npm run conformance` writes them again.
for (const set of SETS) {
  for (const kind of KINDS) {
    test(`the engine answers the ${set} ${kind} vectors as written`, () => {
      const rows = readRows(vectorPath(set, kind));
      assert.ok(rows.length > 0);
      for (const row of rows) assert.deepEqual(expectedRow(kind, row), row);
    });
  }
}

test('every position is written the way the engine writes it, in the set its rules belong to', () => {
  for (const set of SETS) {
    for (const kind of KINDS) {
      for (const row of readRows(vectorPath(set, kind))) {
        const fen = kind === 'setups' ? row[3]! : row[0]!;
        const position = parseFen(fen);
        assert.equal(toFen(position), fen);
        assert.equal(hasOptions(position), set === 'options', fen);
      }
    }
  }
});
