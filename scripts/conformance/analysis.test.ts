// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MATES_PATH, PROBLEMS_PATH, matesText, problemsText } from './analysis.ts';

// A port's editor and analysis are checked against these, so they must say what the site's own still answer: after a
// change to what makes a position valid or to the mate search, `npm run conformance` writes them again.
test("the vectors of the editor and the analysis are what the site's own answer", () => {
  assert.equal(readFileSync(PROBLEMS_PATH, 'utf8'), problemsText(), `${PROBLEMS_PATH} is out of date: run npm run conformance`);
  assert.equal(readFileSync(MATES_PATH, 'utf8'), matesText(), `${MATES_PATH} is out of date: run npm run conformance`);
});
