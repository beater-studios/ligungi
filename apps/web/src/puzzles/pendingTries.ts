// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseMove } from '@ligungi/engine';
import type { PuzzleAttemptResult } from '@ligungi/protocol';
import { useEffect } from 'preact/hooks';
import { api, ApiError } from '../core/api.ts';
import { createStore, useStore } from '../core/store.ts';
import { localJson } from '../syncedProgress.ts';
import { utcToday } from './dailyDays.ts';

const stored = localJson('ligungi.puzzleTriesPending');
const MAX_ENTRIES = 200;
const MAX_AGE_MS = 30 * 86_400_000;
const MAX_MOVES = 32;
const PUZZLE_ID = /^[\w-]{1,64}$/;
const MAX_USER_ID = 64;
/** A request with no answer by then counts as not sent, so it does not hold back everything after it. */
const ANSWER_MS = 20_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Answers that say "not now" (signed out or signed in as someone else, held back, too many requests): the entry waits. Any other 4xx will not change by asking again. */
const LATER = new Set([401, 403, 408, 429]);

/** A result of a signed-in player on its way to the account, kept in the browser until the server takes or refuses it. */
export interface PendingTry {
  /** The account that made it: it is never sent as anyone else. */
  readonly user: string;
  /** A try at a puzzle, or the puzzle of the day solved on `day`. */
  readonly kind: 'try' | 'daily';
  readonly puzzle: string;
  /** The moves that solved the puzzle; `null` for a try that was lost. */
  readonly moves: readonly string[] | null;
  /** The UTC day of the puzzle of the day; `null` for a try. */
  readonly day: string | null;
  readonly at: number;
}

export type TryOutcome =
  /** The server took it. `answer` is what it said of a try, `null` for the puzzle of the day. */
  | { readonly status: 'sent'; readonly answer: PuzzleAttemptResult | null }
  /** The server will never take it: it is gone, and `error` says why. */
  | { readonly status: 'refused'; readonly error: ApiError }
  /** It could not be sent now, or something older still waits: it stays in the browser and goes later. */
  | { readonly status: 'kept' }
  /** A puzzle of the day of an earlier day, which the server no longer takes. */
  | { readonly status: 'dropped' };

/** Counts the changes to what waits, so the pages showing it render again. */
const changes = createStore(0);
const changed = (): void => changes.set((count) => count + 1);

const isMoves = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.length <= MAX_MOVES && value.every((move) => typeof move === 'string' && parseMove(move) !== undefined);

const toEntry = (value: unknown): PendingTry | null => {
  if (typeof value !== 'object' || value === null) return null;
  const { user, kind, puzzle, moves, day, at } = value as Record<string, unknown>;
  if (typeof user !== 'string' || user.length === 0 || user.length > MAX_USER_ID) return null;
  // The id goes into the address of the request, so it has to look like one.
  if (typeof puzzle !== 'string' || !PUZZLE_ID.test(puzzle)) return null;
  if (typeof at !== 'number' || !Number.isSafeInteger(at)) return null;
  if (kind === 'try' && day === null && (moves === null || isMoves(moves))) return { user, kind, puzzle, moves, day, at };
  if (kind === 'daily' && isMoves(moves) && typeof day === 'string' && DAY.test(day)) return { user, kind, puzzle, moves, day, at };
  return null;
};

/** What the browser would not store (blocked or full storage): it waits here for as long as the page is open. */
let unstored: readonly PendingTry[] = [];

const readStored = (): PendingTry[] => {
  const value = stored.read();
  return Array.isArray(value) ? value.flatMap((item) => toEntry(item) ?? []) : [];
};

const keyOf = ({ user, kind, puzzle, moves, day, at }: PendingTry): string => JSON.stringify([user, kind, puzzle, moves, day, at]);

/**
 * Leaves out what is too old and the oldest past the limit. A try left out takes the later ones at the same puzzle with
 * it: without the lost try before it, a win would be rated as the first.
 */
const trim = (entries: readonly PendingTry[]): PendingTry[] => {
  const now = Date.now();
  const gone = new Set<string>();
  return entries.filter((entry, index) => {
    const puzzle = JSON.stringify([entry.user, entry.kind, entry.puzzle]);
    if (index < entries.length - MAX_ENTRIES || Math.abs(now - entry.at) > MAX_AGE_MS) gone.add(puzzle);
    return !gone.has(puzzle);
  });
};

/** What waits, in the order it was made. */
const read = (): PendingTry[] => trim([...readStored(), ...unstored]);

const write = (list: readonly PendingTry[]): void => {
  const entries = trim(list);
  stored.write(entries.length ? entries : null);
  const saved = new Set(readStored().map(keyOf));
  unstored = entries.filter((entry) => !saved.has(keyOf(entry)));
  changed();
};

/** Takes out of the browser what `read` leaves out: the malformed, the too old and the ones past the limit. */
const prune = (): void => {
  const value = stored.read();
  const entries = read();
  if (value !== undefined && (!Array.isArray(value) || value.length + unstored.length !== entries.length)) write(entries);
};

// Another tab may have changed the list meanwhile, so every change starts from what is stored now.
const forget = (key: string): void => {
  const entries = read();
  const left = entries.filter((entry) => keyOf(entry) !== key);
  if (left.length !== entries.length) write(left);
};

const isAttemptResult = (value: object): value is PuzzleAttemptResult => {
  const { win, rating, change, counted, timed, invite } = value as Record<string, unknown>;
  return (
    typeof win === 'boolean' &&
    typeof change === 'number' &&
    typeof counted === 'boolean' &&
    typeof timed === 'boolean' &&
    (invite === null || typeof invite === 'number') &&
    typeof rating === 'object' &&
    rating !== null &&
    typeof (rating as Record<string, unknown>).rating === 'number'
  );
};

const isDailyDays = (value: object): boolean => Array.isArray((value as Record<string, unknown>).recent);

const ask = async (entry: PendingTry): Promise<TryOutcome> => {
  try {
    // `account` lets the server turn down an entry when another tab signed in as someone else.
    const account = entry.user;
    const answer =
      entry.kind === 'daily'
        ? await api.post<unknown>('/api/puzzles/daily/solved', { account, id: entry.puzzle, moves: entry.moves })
        : await api.post<unknown>(`/api/puzzles/${entry.puzzle}/attempt`, entry.moves ? { account, win: true, moves: entry.moves } : { account, win: false });
    // A page in the way (a hotspot's sign-in) can answer 200 with something that is not the server's.
    if (typeof answer !== 'object' || answer === null) return { status: 'kept' };
    if (entry.kind === 'daily') return isDailyDays(answer) ? { status: 'sent', answer: null } : { status: 'kept' };
    return isAttemptResult(answer) ? { status: 'sent', answer } : { status: 'kept' };
  } catch (error) {
    // Every refusal of the server carries a code: an error without one comes from something in the way.
    const refused = error instanceof ApiError && error.code !== null && error.status >= 400 && error.status < 500 && !LATER.has(error.status);
    return refused ? { status: 'refused', error } : { status: 'kept' };
  }
};

const deliver = async (entry: PendingTry): Promise<TryOutcome> => {
  if (entry.kind === 'daily' && entry.day !== utcToday()) return { status: 'dropped' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<TryOutcome>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'kept' }), ANSWER_MS);
  });
  return Promise.race([ask(entry), late]).finally(() => clearTimeout(timer));
};

/** The last entry the server refused for good, whenever it was made; `count` tells one refusal from the next. */
export const lastRefusal = createStore<{ readonly count: number; readonly entry: PendingTry; readonly error: ApiError } | null>(null);

/** Whoever asked for an entry to be sent and still waits to hear how it went, by `keyOf`. */
const callers = new Map<string, (outcome: TryOutcome) => void>();

/**
 * Sends what waits for `user`, oldest first, and stops at the first entry that cannot go now, so a lost try always
 * reaches the server before the win that came after it.
 */
const flush = async (user: string): Promise<void> => {
  for (const entry of read().filter((waiting) => waiting.user === user)) {
    const outcome = await deliver(entry);
    if (outcome.status === 'kept') break;
    const key = keyOf(entry);
    forget(key);
    if (outcome.status === 'refused') lastRefusal.set((last) => ({ count: (last?.count ?? 0) + 1, entry, error: outcome.error }));
    callers.get(key)?.(outcome);
    callers.delete(key);
  }
};

/** One queue for the whole page: a flush starts only after the one before it ended. */
let queue: Promise<void> = Promise.resolve();

const enqueue = (task: () => Promise<void>): Promise<void> => {
  queue = queue.then(task).catch(() => {});
  return queue;
};

/** Sends to the account of `user` whatever waits for it in this browser. Entries of other accounts are left alone. */
export const flushTries = (user: string): Promise<void> => enqueue(() => flush(user));

const send = (draft: Omit<PendingTry, 'at'>): Promise<TryOutcome> => {
  let entry: PendingTry = { ...draft, at: Date.now() };
  while (callers.has(keyOf(entry))) entry = { ...entry, at: entry.at + 1 };
  const key = keyOf(entry);
  return new Promise((resolve) => {
    callers.set(key, resolve);
    write([...read(), entry]);
    void enqueue(() => flush(entry.user)).then(() => {
      if (callers.get(key) !== resolve) return;
      callers.delete(key);
      resolve({ status: 'kept' });
      changed();
    });
  });
};

/**
 * A try at a puzzle by a signed-in player, won with `moves` or lost (`null`). It is kept in the browser first and sent
 * after everything older of the same account, so it is not lost when the connection fails or the page is closed.
 */
export const sendTry = (user: string, puzzle: string, moves: readonly string[] | null): Promise<TryOutcome> =>
  send({ user, kind: 'try', puzzle, moves: moves && [...moves], day: null });

/** The puzzle of the day of `day` (UTC) solved by a signed-in player, sent like a try. */
export const sendDailySolved = (user: string, puzzle: string, moves: readonly string[], day: string): Promise<TryOutcome> =>
  send({ user, kind: 'daily', puzzle, moves: [...moves], day });

/** The puzzles `user` solved whose win still waits in this browser. */
export const waitingWins = (user: string): string[] =>
  read()
    .filter((entry) => entry.user === user && entry.kind === 'try' && entry.moves !== null)
    .map((entry) => entry.puzzle);

/**
 * What could not be sent for `user` and waits for the next chance, which leaves out an entry on its way for the first
 * time. It is sent again when the browser says the connection is back and when the player comes back to the page.
 */
export const useUnsentTries = (user: string | null): readonly PendingTry[] => {
  useStore(changes);
  useEffect(prune, []);
  useEffect(() => {
    if (!user) return;
    const retry = () => void flushTries(user);
    const shown = () => document.visibilityState === 'visible' && retry();
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', shown);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [user]);
  return user ? read().filter((entry) => entry.user === user && !callers.has(keyOf(entry))) : [];
};
