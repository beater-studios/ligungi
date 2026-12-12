// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/komugi-assets.sh run on a release directory, in a copy of the repository's layout that shares its installed
// packages: what it installs, and the releases it refuses while keeping the install the site already has.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

/** A repository holding only the script, the installed packages (for the assets command of @komugi-ai/engine) and public/. */
const checkout = () => {
  const root = temp('ligungi-checkout-');
  mkdirSync(join(root, 'scripts'));
  copyFileSync(join(REPO, 'scripts', 'komugi-assets.sh'), join(root, 'scripts', 'komugi-assets.sh'));
  symlinkSync(join(REPO, 'node_modules'), join(root, 'node_modules'), 'dir');
  mkdirSync(join(root, 'apps', 'web', 'public'), { recursive: true });
  return root;
};

const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

interface ReleaseOptions {
  readonly model?: string;
  /** The model file's name: by default the model's id, which ends with the start of its sha256, as a release names it. */
  readonly file?: (id: string) => string;
  /** What models.json recommends: by default the model, for Advanced. */
  readonly recommended?: (id: string) => Record<string, string>;
}

/** A release directory: models.json, the model's card and the model. */
const release = ({ model = 'a stand-in for the onnx model', file = (id) => `${id}.onnx`, recommended = (id) => ({ advanced: id }) }: ReleaseOptions = {}) => {
  const dir = temp('komugi-release-');
  const sha = sha256(model);
  const id = `komugi-test-s1-${sha.slice(0, 8)}`;
  const onnx = file(id);
  const card = {
    id,
    campaign: 'test',
    iteration: 1,
    step: 1,
    compatibilityKey: { planeMapVersion: 3, actionEncodingVersion: 2, rulesProfile: 'ligungi', architectureTag: 'b1c8' },
    modesTrained: ['advanced'],
    assets: { pt: { path: 'model.pt', sha256: '0'.repeat(64) }, onnx: { path: onnx, sha256: sha, bytes: Buffer.byteLength(model) } },
    sourceCheckpoint: { name: 'checkpoint.pt', sha256: '0'.repeat(64) },
    exportOpset: 17,
    exportParity: { n: 1, maxAbsDelta: 0, atol: 0, rtol: 0 },
    evalPointers: [],
    license: 'MIT, Copyright (c) 2026 chessai',
    createdAt: '2026-11-22T00:00:00Z',
  };
  writeFileSync(join(dir, onnx), model);
  writeFileSync(join(dir, `${id}.card.json`), JSON.stringify(card));
  const models = { schemaVersion: 1, recommended: recommended(id), models: { [id]: { card: `${id}.card.json`, onnxSha256: sha } } };
  writeFileSync(join(dir, 'models.json'), JSON.stringify(models));
  return { dir, id };
};

/** Runs the script on a release under umask 077, so that the modes it sets are its own. */
const install = (root: string, from: string) =>
  spawnSync('bash', ['-c', 'umask 077 && exec bash "$0" "$@"', join(root, 'scripts', 'komugi-assets.sh'), from], { encoding: 'utf8' });

const installed = (root: string) => join(root, 'apps', 'web', 'public', 'komugi');

/** Every file under a directory with its contents' sha256: the install as the site serves it. */
const snapshot = (dir: string) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((path) => statSync(join(dir, path)).isFile())
      .sort()
      .map((path) => [path, sha256(readFileSync(join(dir, path)))]),
  );

/** Installs a release, then the next one, which must be refused with `error`, leaving the first install as it was. */
const refused = (next: (root: string) => string, error: RegExp) => {
  const root = checkout();
  const first = install(root, release().dir);
  expect(first.status, first.stderr).toBe(0);
  const before = snapshot(installed(root));
  const result = install(root, next(root));
  expect(result.status, result.stdout).toBe(1);
  expect(result.stderr).toMatch(error);
  expect(snapshot(installed(root))).toEqual(before);
  return root;
};

describe('scripts/komugi-assets.sh', () => {
  it('installs a release where the site looks for it, readable by everyone, and leaves nothing behind', () => {
    const root = checkout();
    const { dir, id } = release();
    const result = install(root, dir);
    expect(result.status, result.stderr).toBe(0);
    const komugi = installed(root);
    const files = Object.keys(snapshot(komugi));
    expect(files).toEqual(expect.arrayContaining(['models.json', 'ort-assets.json', `${id}.card.json`, `${id}.onnx`]));
    expect(files.some((file) => /^ort-[^/]+\/[^/]+\.wasm$/.test(file))).toBe(true);
    expect(readFileSync(join(komugi, `${id}.onnx`), 'utf8')).toBe('a stand-in for the onnx model');
    expect(JSON.parse(readFileSync(join(komugi, 'models.json'), 'utf8')).recommended).toEqual({ advanced: id });
    expect(statSync(komugi).mode & 0o777).toBe(0o755);
    for (const file of files) expect(statSync(join(komugi, file)).mode & 0o777, file).toBe(0o644);
    expect(existsSync(join(root, '.komugi-install'))).toBe(false);
  });

  it('refuses a model named after a hash that is not the start of its sha256', () => {
    // The engine holds the model's id to its sha256, but not the name of the model file its card gives.
    const root = refused(() => release({ model: 'other bytes', file: () => 'komugi-test-s1-deadbeef.onnx' }).dir, /named after hash deadbeef/);
    expect(existsSync(join(root, '.komugi-install'))).toBe(false);
  });

  it.each([
    ['recommends no model for Advanced', () => ({})],
    ['recommends for Advanced a model it does not install', () => ({ advanced: 'komugi-test-s1-00000000' })],
  ])('refuses a release that %s', (_, recommended) => {
    const root = refused(() => release({ model: 'other bytes', recommended }).dir, /does not recommend an installed model for Advanced/);
    expect(existsSync(join(root, '.komugi-install'))).toBe(false);
  });

  it('stops at once while another install holds the lock, and leaves the lock to it', () => {
    const root = refused((root) => {
      mkdirSync(join(root, '.komugi-install', 'lock'), { recursive: true });
      return release({ model: 'other bytes' }).dir;
    }, /another install is running/);
    expect(readdirSync(join(root, '.komugi-install'))).toEqual(['lock']);
  });
});
