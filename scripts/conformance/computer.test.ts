// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SEARCHED_PATH, WEIGHED_PATH, searchedText, weighedText } from './computer.ts';

// A port's stronger computer is checked against these, so they must say what the site's own still answers: after a
// change to its search or to its weights, `npm run conformance` writes them again.
test("the vectors of the stronger computer are what the site's own answers", () => {
  assert.equal(readFileSync(WEIGHED_PATH, 'utf8'), weighedText(), `${WEIGHED_PATH} is out of date: run npm run conformance`);
  assert.equal(readFileSync(SEARCHED_PATH, 'utf8'), searchedText(), `${SEARCHED_PATH} is out of date: run npm run conformance`);
});
