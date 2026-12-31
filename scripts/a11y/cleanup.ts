// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// What a run of the browser checks has to undo, however it ends: temporary folders (about 100 MB per browser profile)
// and child processes. The normal way is `closeAll()`, which waits; SIGINT, SIGTERM and SIGHUP go through it too, and a
// process that ends without waiting (`process.exit`, an uncaught error) does the same at once, in its `exit` event.
// Only SIGKILL and a crash of the system escape, and `removeLeftovers()` covers them on the next run.

import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

const PREFIX = 'ligungi-a11y-';
/** The folder's name says which process made it, so another run can tell that it is still in use. */
const NAME = /^ligungi-a11y-(?:data-)?(?:(\d+)-)?[A-Za-z0-9]{6}$/;
const LEFTOVER_AGE = 60 * 60 * 1000;
const EXIT_TIMEOUT = 5000;
// A helper process of the browser may outlive it for a moment and write in the profile while it is being removed.
const REMOVE = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 } as const;

interface Resource {
  readonly close: () => Promise<void>;
  /** The same without waiting, for a process that is already ending. */
  readonly closeNow: () => void;
}

const open = new Set<Resource>();
let interrupted = false;
let watching = false;

const watch = () => {
  if (watching) return;
  watching = true;
  process.on('exit', () => {
    for (const { closeNow } of open) closeNow();
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => {
      // npm repeats the terminal's Ctrl+C to its child, so a second signal is not someone in a hurry.
      if (interrupted) return;
      interrupted = true;
      void Promise.all([...open].map(({ close }) => close())).finally(() => process.exit(128 + constants.signals[signal]));
    });
};

const track = (close: () => Promise<void>, closeNow: () => void): (() => Promise<void>) => {
  let closing: Promise<void> | undefined;
  const resource: Resource = {
    close: () => (closing ??= close().finally(() => open.delete(resource))),
    closeNow,
  };
  open.add(resource);
  return resource.close;
};

const warn = (dir: string, error: unknown) => console.warn(`Could not remove ${dir}: ${(error as Error).message}`);

const exited = (child: ChildProcess) => child.pid === undefined || child.exitCode !== null || child.signalCode !== null;

/** Ends the process and waits for it to exit, by force if it takes too long. */
const endProcess = (child: ChildProcess) =>
  new Promise<void>((resolve) => {
    if (exited(child)) return resolve();
    const timer = setTimeout(() => child.kill('SIGKILL'), EXIT_TIMEOUT);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill();
  });

export interface TempDir {
  readonly path: string;
  /** Ends the process that uses the folder, if any, and only then removes it. */
  readonly close: () => Promise<void>;
  readonly usedBy: (child: ChildProcess) => void;
}

/** A temporary folder that goes away with the run, after the process that writes in it. */
export const tempDir = (kind: 'profile' | 'data'): TempDir => {
  watch();
  const path = mkdtempSync(join(tmpdir(), `${PREFIX}${kind === 'data' ? 'data-' : ''}${process.pid}-`));
  let user: ChildProcess | undefined;
  const close = track(
    async () => {
      if (user) await endProcess(user);
      await rm(path, REMOVE).catch((error: unknown) => warn(path, error));
    },
    () => {
      if (user && !exited(user)) user.kill('SIGKILL');
      try {
        rmSync(path, REMOVE);
      } catch (error) {
        warn(path, error);
      }
    },
  );
  return { path, close, usedBy: (child) => (user = child) };
};

/** Closes everything still open. After a signal it never returns: the signal's handler ends the process. */
export const closeAll = async (): Promise<void> => {
  await Promise.all([...open].map(({ close }) => close()));
  if (interrupted) await new Promise<never>(() => undefined);
};

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Removes the folders of runs that were killed: over an hour old, and not of a process that is still running. */
export const removeLeftovers = async (): Promise<void> => {
  const now = Date.now();
  await Promise.all(
    (await readdir(tmpdir(), { withFileTypes: true })).map(async (entry) => {
      const match = entry.isDirectory() ? NAME.exec(entry.name) : null;
      if (!match || (match[1] && running(Number(match[1])))) return;
      const path = join(tmpdir(), entry.name);
      try {
        if (now - (await stat(path)).mtimeMs > LEFTOVER_AGE) await rm(path, REMOVE);
      } catch (error) {
        // Another run may be removing the same folder, and in a shared folder it may belong to someone else.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') warn(path, error);
      }
    }),
  );
};
