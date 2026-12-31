// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Every source file of the project declares its copyright and license in its own header (SPDX tags), besides the
 * annotations of REUSE.toml: the OpenSSF Best Practices Gold criteria ask for it file by file. Vendored code keeps its own.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const SOURCE = /\.(ts|tsx|js|mjs|scss|css|py|html|sh|c|h)$/;
/** Source files with no extension to tell them by. */
const NAMED = ['Dockerfile', 'Makefile'];
const VENDORED = ['apps/web/vendor/', 'references/', 'LICENSES/'];

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split('\n')
  .filter((path) => path && !VENDORED.some((prefix) => path.startsWith(prefix)) && (SOURCE.test(path) || NAMED.includes(basename(path))));

const missing = files.filter((path) => {
  const text = readFileSync(path, 'utf8');
  return !text.includes('SPDX-FileCopyrightText:') || !text.includes('SPDX-License-Identifier:');
});

if (missing.length) {
  console.error(`Missing SPDX header (see "License headers" in CONTRIBUTING.md):\n${missing.map((path) => `  ${path}`).join('\n')}`);
  process.exit(1);
}
console.log(`SPDX headers: ${files.length} files`);
