// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Publishes a GitHub release, with its tag, for each version of CHANGELOG.md newer than the latest release, from the
 * first commit with that version in the root package.json whose checks passed. [Unreleased] is never published.
 * Releases that already exist and have no notes get them from the changelog. Each new release carries the CycloneDX
 * SBOM of its commit. Run by CI on every push to main; `--dry-run` only prints the plan.
 */

interface Entry {
  readonly version: string;
  readonly notes: string;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const HEADING = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?$/;
const LINK = /^\[([^\]]+)\]: (\S+)$/;

const compare = (a: string, b: string): number => {
  const [, ...x] = SEMVER.exec(a)!;
  const [, ...y] = SEMVER.exec(b)!;
  for (let i = 0; i < 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  return 0;
};

/** The released versions of a Keep a Changelog file, newest first, each with its notes and comparison link. */
export const changelogEntries = (text: string): Entry[] => {
  const lines = text.split('\n');
  const links = new Map<string, string>();
  for (const line of lines) {
    const link = LINK.exec(line);
    if (link) links.set(link[1]!, link[2]!);
  }
  const entries: Entry[] = [];
  let current: { version: string; body: string[] } | null = null;
  const close = () => {
    if (!current) return;
    const body = current.body.join('\n').trim();
    if (!body) throw new Error(`CHANGELOG.md: ${current.version} has no notes`);
    const link = links.get(current.version);
    entries.push({ version: current.version, notes: link ? `${body}\n\n**Full changelog:** ${link}` : body });
    current = null;
  };
  for (const line of lines) {
    if (line.startsWith('## ')) {
      close();
      const heading = HEADING.exec(line);
      if (heading?.[1] === 'Unreleased' && !heading[2]) continue;
      if (!heading || !SEMVER.test(heading[1]!) || !heading[2]) throw new Error(`CHANGELOG.md: unexpected heading "${line}"`);
      current = { version: heading[1]!, body: [] };
    } else if (LINK.test(line)) {
      close();
    } else if (current) {
      current.body.push(line);
    }
  }
  close();
  for (let i = 1; i < entries.length; i++) {
    if (compare(entries[i - 1]!.version, entries[i]!.version) <= 0) throw new Error(`CHANGELOG.md: ${entries[i]!.version} is out of order`);
  }
  return entries;
};

const run = (command: string, args: string[], input?: string): string =>
  execFileSync(command, args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] }).trim();

const tagOf = (version: string) => `v${version}`;

const versionAt = (commit: string): string | undefined => (JSON.parse(run('git', ['show', `${commit}:package.json`])) as { version?: string }).version;

/** The first commit whose root package.json carries the version. */
const bumpCommit = (version: string): string => {
  const commits = run('git', ['log', '--reverse', '--format=%H', `-S"version": "${version}"`, 'HEAD', '--', 'package.json'])
    .split('\n')
    .filter(Boolean);
  const bump = commits.find((commit) => versionAt(commit) === version);
  if (!bump) throw new Error(`no commit bumps package.json to ${version}`);
  return bump;
};

/** A run of a check on a commit; the ids grow with time. */
export interface CheckRun {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string;
}

/** The jobs of ci.yml a release waits for, the same as in its `needs`. */
const REQUIRED = ['check', 'audit'];

/** Whether every required check passed the last time it ran. */
export const checksPassed = (runs: readonly CheckRun[]): boolean =>
  REQUIRED.every((name) => {
    const [last] = runs.filter((check) => check.name === name).sort((a, b) => b.id - a.id);
    return last?.conclusion === 'success';
  });

/**
 * The commit to tag: from the one that brought the version on, oldest first, the first whose checks passed while the
 * version was still that one. The bump itself, unless its checks failed or never ran and a later commit fixed it.
 */
export const releaseCommit = (commits: Iterable<string>, hasVersion: (commit: string) => boolean, passed: (commit: string) => boolean): string | null => {
  for (const commit of commits) {
    if (!hasVersion(commit)) return null;
    if (passed(commit)) return commit;
  }
  return null;
};

const checkedCommit = (version: string): string | null => {
  const head = run('git', ['rev-parse', 'HEAD']);
  const bump = bumpCommit(version);
  const later = run('git', ['rev-list', '--reverse', '--first-parent', `${bump}..HEAD`])
    .split('\n')
    .filter(Boolean);
  // This job only runs after the checks of the commit it is on.
  const passed = (commit: string) => commit === head || checksPassed(checkRuns(commit));
  return releaseCommit([bump, ...later], (commit) => versionAt(commit) === version, passed);
};

const checkRuns = (commit: string): CheckRun[] =>
  run('gh', [
    'api',
    '--paginate',
    `repos/{owner}/{repo}/commits/${commit}/check-runs?per_page=100`,
    '--jq',
    '.check_runs[] | select(.app.slug == "github-actions") | [.id, .name, .conclusion // ""] | @tsv',
  ])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id, name, conclusion] = line.split('\t');
      return { id: Number(id), name: name!, conclusion: conclusion ?? '' };
    });

/**
 * Writes the CycloneDX SBOM of a commit, from its lockfile, into `dir`. Built tools are listed too, marked optional
 * and as development packages; `--omit=dev` would also drop preact, which the site ships.
 */
export const writeSbom = (commit: string, version: string, dir: string): string => {
  // npm names the root component after its folder.
  const tree = join(dir, 'ligungi');
  run('git', ['worktree', 'add', '--detach', tree, commit]);
  try {
    const sbom = execFileSync('npm', ['sbom', '--package-lock-only', '--sbom-format', 'cyclonedx'], {
      cwd: tree,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const file = join(dir, `ligungi-${version}-sbom.cdx.json`);
    writeFileSync(file, sbom);
    return file;
  } finally {
    run('git', ['worktree', 'remove', '--force', tree]);
  }
};

const main = () => {
  const dryRun = process.argv.includes('--dry-run');
  const entries = changelogEntries(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'));
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  const newest = entries[0];
  if (!newest) throw new Error('CHANGELOG.md has no released version');
  if (newest.version !== version) throw new Error(`package.json is at ${version} but the newest version in CHANGELOG.md is ${newest.version}`);

  const all = run('gh', ['api', '--paginate', 'repos/{owner}/{repo}/releases', '--jq', '.[] | [.tag_name, (.body // "" | length), .draft] | @tsv'])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [tag, length, draft] = line.split('\t');
      return { tag: tag!, empty: Number(length) === 0, draft: draft === 'true' };
    });
  const releases = all.filter((release) => !release.draft);
  const drafts = new Set(all.filter((release) => release.draft).map((release) => release.tag));
  const released = new Map(releases.map((release) => [release.tag, release.empty]));
  const latest = releases
    .map((release) => release.tag.slice(1))
    .filter((tag) => SEMVER.test(tag))
    .sort(compare)
    .at(-1);
  const tags = new Set(run('git', ['tag', '--list', 'v*']).split('\n').filter(Boolean));

  for (const entry of [...entries].reverse()) {
    const tag = tagOf(entry.version);
    if (released.has(tag)) {
      if (!released.get(tag)) continue;
      console.log(`${tag}: filling in the empty release notes`);
      if (dryRun) continue;
      try {
        run('gh', ['release', 'edit', tag, '--notes-file', '-'], entry.notes);
      } catch {
        console.log(`::warning::could not fill in the notes of ${tag}`);
      }
      continue;
    }
    if (latest && compare(entry.version, latest) <= 0) continue;
    const isNewest = entry === newest;
    const args = ['release', 'create', tag, '--title', tag, '--notes-file', '-', `--latest=${isNewest}`];
    let commit: string;
    if (tags.has(tag)) {
      commit = run('git', ['rev-list', '-n', '1', tag]);
      args.push('--verify-tag');
      console.log(`${tag}: publishing the release of the existing tag, with its SBOM`);
    } else {
      const checked = checkedCommit(entry.version);
      if (!checked) {
        // Only an older version can get here, and the newer ones must not wait for it.
        console.log(`::warning::${tag} is not published: no commit with that version passed its checks`);
        continue;
      }
      commit = checked;
      args.push('--target', commit);
      console.log(`${tag}: tagging ${commit.slice(0, 7)} and publishing the release, with its SBOM`);
    }
    if (dryRun) continue;
    // A draft left by a run that failed while uploading (gh publishes only after the upload) is started over.
    if (drafts.has(tag)) run('gh', ['release', 'delete', tag, '--yes']);
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-release-'));
    try {
      // With an asset, gh publishes the release only once the upload is done, as immutable releases require.
      run('gh', [...args, writeSbom(commit, entry.version, dir)], entry.notes);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
};

if (import.meta.main) main();
