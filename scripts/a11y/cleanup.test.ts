// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const MODULE = JSON.stringify(join(import.meta.dirname, 'cleanup.ts'));

const folder = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), 'ligungi-cleanup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** Runs a script whose temporary folder is `dir`; it prints a line when it is ready. */
const run = (dir: string, code: string) =>
  spawn(process.execPath, ['--input-type=module', '-e', `import { closeAll, removeLeftovers, tempDir } from ${MODULE};\n${code}`], {
    env: { ...process.env, TMPDIR: dir },
    stdio: ['ignore', 'pipe', 'ignore'],
  });

// A child writing in the folder until it ends.
const OPEN = `import { spawn } from 'node:child_process';
const dir = tempDir('profile');
tempDir('data');
const child = spawn(process.execPath, ['-e', "setInterval(() => require('fs').writeFileSync(process.argv[1] + '/' + Date.now(), ''), 1); console.log('ready')", dir.path], { stdio: ['ignore', 'pipe', 'ignore'] });
dir.usedBy(child);
await new Promise((resolve) => child.stdout.once('data', resolve));
console.log(child.pid);
`;

/** Whether the process ends; a killed one stays listed for a moment, until the system collects it. */
const ends = async (pid: number) => {
  for (let tries = 0; tries < 100; tries++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(20);
  }
  return false;
};

const ENDINGS = [
  { name: 'closing everything', code: 'await closeAll();', status: 0 },
  { name: 'process.exit without waiting', code: 'process.exit(3);', status: 3 },
  { name: 'an uncaught error', code: "throw new Error('failed');", status: 1 },
  { name: 'SIGINT', signal: 'SIGINT', status: 130 },
  { name: 'SIGTERM', signal: 'SIGTERM', status: 143 },
] as const;

for (const ending of ENDINGS)
  test(`leaves no folder and no process after ${ending.name}`, async (t) => {
    const dir = folder(t);
    const script = run(dir, `${OPEN}${'code' in ending ? ending.code : 'setInterval(() => undefined, 1000);'}`);
    const exit = once(script, 'exit');
    const [line] = (await once(script.stdout, 'data')) as [Buffer];
    if ('signal' in ending) script.kill(ending.signal);
    assert.equal((await exit)[0], ending.status);
    assert.deepEqual(readdirSync(dir), []);
    assert.ok(await ends(Number(line.toString())));
  });

test('removes only old folders of the checks that no running process uses', async (t) => {
  const dir = folder(t);
  const ended = spawn(process.execPath, ['-e', '']);
  await once(ended, 'exit');
  const old = new Date(Date.now() - 2 * 3_600_000);
  const make = (name: string, when = old) => {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, 'file'), '');
    utimesSync(join(dir, name), when, when);
    return name;
  };
  make('ligungi-a11y-AbC123');
  make('ligungi-a11y-data-AbC123');
  make(`ligungi-a11y-${ended.pid}-AbC123`);
  make(`ligungi-a11y-data-${ended.pid}-AbC123`);
  const kept = [
    make('ligungi-a11y-New123', new Date()),
    make(`ligungi-a11y-${process.pid}-AbC123`),
    make(`ligungi-a11y-data-${process.pid}-AbC123`),
    make('ligungi-AbC123'),
    make('ligungi-a11y-my-notes'),
    make('other'),
  ];
  symlinkSync(join(dir, 'other'), join(dir, 'ligungi-a11y-Link12'));
  const [status] = (await once(run(dir, 'await removeLeftovers();'), 'exit')) as [number];
  assert.equal(status, 0);
  assert.deepEqual(readdirSync(dir).sort(), [...kept, 'ligungi-a11y-Link12'].sort());
  assert.deepEqual(readdirSync(join(dir, 'other')), ['file']);
});
