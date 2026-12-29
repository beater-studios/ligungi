#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL } from 'node:url';

/**
 * Publishes a GitHub release, with its tag, for each version of CHANGELOG.md newer than the latest release, from the
 * commit that bumped the root package.json to it. [Unreleased] is never published. Releases that already exist and
 * have no notes get them from the changelog. Each new release carries the CycloneDX SBOM of its commit. Run by CI on
 * every push to main; `--dry-run` only prints the plan.
 */

interface Entry {
  readonly version: string;
  readonly notes: string;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const HEADING = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?$/;
const LINK = /^\[([^\]]+)\]: (\S+)$/;

const compare = (a: string, b: string): number => {
  const matchA = SEMVER.exec(a);
  const matchB = SEMVER.exec(b);
  if (!matchA || !matchB) return 0;
  
  const [, majorA, minorA, patchA] = matchA;
  const [, majorB, minorB, patchB] = matchB;
  
  const numA = [Number(majorA), Number(minorA), Number(patchA)];
  const numB = [Number(majorB), Number(minorB), Number(patchB)];
  
  for (let i = 0; i < 3; i++) {
    if (numA[i] !== numB[i]) return numA[i] - numB[i];
  }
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
    if (!body) throw new Error(`CHANGELOG.md: version ${current.version} has no release notes`);
    const link = links.get(current.version);
    entries.push({ 
      version: current.version, 
      notes: link ? `${body}\n\n**Full Changelog:** ${link}` : body 
    });
    current = null;
  };
  
  for (const line of lines) {
    if (line.startsWith('## ')) {
      close();
      const heading = HEADING.exec(line);
      if (heading?.[1] === 'Unreleased' && !heading[2]) continue;
      if (!heading || !SEMVER.test(heading[1]!) || !heading[2]) {
        throw new Error(`CHANGELOG.md: unexpected or missing date in heading "${line}". Expected format: "## [x.y.z] - YYYY-MM-DD"`);
      }
      current = { version: heading[1]!, body: [] };
    } else if (LINK.test(line)) {
      // Reference links at the bottom of the file signal the end of the current entry's body
      close();
    } else if (current) {
      current.body.push(line);
    }
  }
  close();
  
  for (let i = 1; i < entries.length; i++) {
    if (compare(entries[i - 1]!.version, entries[i]!.version) <= 0) {
      throw new Error(`CHANGELOG.md: version ${entries[i]!.version} is out of order (must be newest first)`);
    }
  }
  return entries;
};

const run = (command: string, args: string[], input?: string): string => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] }).trim();
  } catch (error: any) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}\n${error.message}`);
  }
};

const tagOf = (version: string) => `v${version}`;

/** The first commit whose root package.json carries the version: the release commit. */
const bumpCommit = (version: string): string => {
  // Chronologically scan commits touching package.json to find the first one that introduced this version.
  // This is much more reliable than `git log -S`, which can falsely match commits that *removed* the version string.
  const commits = run('git', ['log', '--reverse', '--format=%H', 'HEAD', '--', 'package.json'])
    .split('\n')
    .filter(Boolean);
    
  for (const commit of commits) {
    try {
      const manifest = JSON.parse(run('git', ['show', `${commit}:package.json`])) as { version?: string };
      if (manifest.version === version) return commit;
    } catch {
      // Ignore commits where package.json might temporarily be invalid JSON
    }
  }
  throw new Error(`No commit found that bumps package.json to version ${version}`);
};

/**
 * Writes the CycloneDX SBOM of a commit, from its lockfile, into `dir`. Built tools are listed too, marked optional
 * and as development packages; `--omit=dev` would also drop preact, which the site ships.
 */
export const writeSbom = (commit: string, version: string, dir: string): string => {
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
  } catch (error: any) {
    throw new Error(`Failed to generate SBOM for ${version} at ${commit}. Ensure package-lock.json exists and npm >= 10.5.0 is installed.\n${error.message}`);
  } finally {
    run('git', ['worktree', 'remove', '--force', tree]);
  }
};

const main = () => {
  const dryRun = process.argv.includes('--dry-run');
  const changelogPath = new URL('../CHANGELOG.md', import.meta.url);
  const packageJsonPath = new URL('../package.json', import.meta.url);
  
  const entries = changelogEntries(readFileSync(changelogPath, 'utf8'));
  const { version } = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string };
  const newest = entries[0];
  
  if (!newest) throw new Error('CHANGELOG.md has no released version');
  if (newest.version !== version) {
    throw new Error(`package.json is at ${version} but the newest version in CHANGELOG.md is ${newest.version}`);
  }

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
  
  const tags = new Set(run('git', ['tag', '--list', 'v*']).split('\n').filter(Boolean));

  // Process oldest to newest
  for (const entry of [...entries].reverse()) {
    const tag = tagOf(entry.version);
    
    if (released.has(tag)) {
      if (!released.get(tag)) continue; // Already has notes, nothing to do
      console.log(`${tag}: filling in the empty release notes`);
      if (dryRun) continue;
      try {
        run('gh', ['release', 'edit', tag, '--notes-file', '-'], entry.notes);
      } catch (error) {
        console.log(`::warning::could not fill in the notes of ${tag}`);
      }
      continue;
    }

    // We intentionally removed the `if (latest && compare(entry.version, latest) <= 0) continue;` check.
    // Skipping missing releases just because they are older than the latest release causes permanent gaps 
    // if a past release failed to publish or was accidentally deleted.

    const isNewest = entry === newest;
    const args = ['release', 'create', tag, '--title', tag, '--notes-file', '-', `--latest=${isNewest}`];
    let commit: string;
    
    if (tags.has(tag)) {
      commit = run('git', ['rev-list', '-n', '1', tag]);
      args.push('--verify-tag');
      console.log(`${tag}: publishing the release of the existing tag, with its SBOM`);
    } else {
      commit = bumpCommit(entry.version);
      args.push('--target', commit);
      console.log(`${tag}: tagging ${commit.slice(0, 7)} and publishing the release, with its SBOM`);
    }
    
    if (dryRun) continue;
    
    if (drafts.has(tag)) {
      console.log(`${tag}: deleting existing failed draft to start over`);
      run('gh', ['release', 'delete', tag, '--yes']);
    }
    
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-release-'));
    try {
      const sbomFile = writeSbom(commit, entry.version, dir);
      run('gh', [...args, sbomFile], entry.notes);
      console.log(`${tag}: successfully published`);
    } catch (error) {
      console.error(`::error::Failed to publish ${tag}`);
      throw error;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
};

if (import.meta.main) main();
