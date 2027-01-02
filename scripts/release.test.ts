// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROM_ASSET, changelogEntries, checksPassed, checksumLine, releaseCommit, type CheckRun } from './release.ts';

const run = (id: number, name: string, conclusion: string): CheckRun => ({ id, name, conclusion });

test('the checks of a commit pass only when each required one succeeded', () => {
  assert.equal(checksPassed([run(1, 'check', 'success'), run(2, 'audit', 'success'), run(3, 'a11y', 'failure')]), true);
  assert.equal(checksPassed([run(1, 'check', 'success'), run(2, 'audit', 'failure')]), false);
  assert.equal(checksPassed([run(1, 'check', 'success'), run(2, 'audit', 'cancelled')]), false);
  assert.equal(checksPassed([run(1, 'check', 'success'), run(2, 'audit', '')]), false);
  assert.equal(checksPassed([run(1, 'check', 'success')]), false);
  assert.equal(checksPassed([]), false);
});

test('a check run again counts by its last run', () => {
  assert.equal(checksPassed([run(1, 'check', 'failure'), run(5, 'check', 'success'), run(2, 'audit', 'success')]), true);
  assert.equal(checksPassed([run(5, 'check', 'failure'), run(1, 'check', 'success'), run(2, 'audit', 'success')]), false);
});

const versions: Readonly<Record<string, string>> = { bump: '1.1.0', fix: '1.1.0', more: '1.1.0', next: '1.2.0' };
const history = ['bump', 'fix', 'more', 'next'];
const has = (version: string) => (commit: string) => versions[commit] === version;

test('the tag goes to the commit that bumped the version when its checks passed', () => {
  assert.equal(
    releaseCommit(history, has('1.1.0'), () => true),
    'bump',
  );
});

test('a bump whose checks failed leaves the tag to the first later commit that passed', () => {
  assert.equal(
    releaseCommit(history, has('1.1.0'), (commit) => commit !== 'bump'),
    'fix',
  );
});

test('a version no commit passed with is not tagged on a commit of the next one', () => {
  assert.equal(
    releaseCommit(history, has('1.1.0'), (commit) => commit === 'next'),
    null,
  );
});

test('the changelog gives each version its notes and link, and leaves out what is not released', () => {
  const text = `# Changelog

## [Unreleased]

- Not yet.

## [1.1.0] - 2026-01-02

- New.

## [1.0.0] - 2026-01-01

- First.

[1.1.0]: https://example.com/1.1.0
`;
  assert.deepEqual(changelogEntries(text), [
    { version: '1.1.0', notes: '- New.\n\n**Full changelog:** https://example.com/1.1.0' },
    { version: '1.0.0', notes: '- First.' },
  ]);
  assert.throws(() => changelogEntries(text.replace('2026-01-02', 'soon')), /unexpected heading/);
  assert.throws(() => changelogEntries(text.replace('[1.1.0] -', '[0.9.0] -')), /out of order/);
});

test("a port's notes are part of its version's, under their own heading", () => {
  const text = `# Changelog

## [1.1.0] - 2026-01-02

### Changed

- The site.

### Nintendo DS

- The game.
`;
  assert.deepEqual(changelogEntries(text), [{ version: '1.1.0', notes: '### Changed\n\n- The site.\n\n### Nintendo DS\n\n- The game.' }]);
});

test('the checksum beside the game is the line sha256sum checks', () => {
  assert.equal(checksumLine(new TextEncoder().encode('abc'), ROM_ASSET), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  ligungi-ds.zip\n');
});
