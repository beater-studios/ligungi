// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback } from 'preact/hooks';
import { api } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { localJson, useAccountSync } from '../syncedProgress.ts';
import { flushTries, lastRefusal, useUnsentTries, waitingWins } from './pendingTries.ts';

const store = localJson('ligungi.puzzlesSolved');
/** Where the mate problems kept what was solved, before they became puzzles. */
const oldStore = localJson('ligungi.matesSolved');

const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);

/** Puzzles solved without an account, kept in the browser. */
export const readLocalSolved = (): string[] => [...new Set([...ids(oldStore.read()), ...ids(store.read())])];

const writeLocal = (solved: readonly string[]): void => {
  oldStore.write(null);
  store.write(solved.length ? solved : null);
};

/**
 * The puzzles the player solved: on the account when signed in, in the browser otherwise. Those solved without an
 * account stay in the browser: the account counts only puzzles solved with it, which its rating and ranking stand on.
 * `known` drops ids that no longer exist. What a signed-in player's tries could not send goes to the account on loading
 * (`pendingTries.ts`), and a win still waiting counts as solved; `unsent` lists what waits. The account's list is read
 * again when the server refuses a try, so a win it did not take stops counting.
 */
export const useSolvedPuzzles = (known: ReadonlySet<string> | null) => {
  const account = useStore(session).user?.id ?? null;
  const unsent = useUnsentTries(account);
  const refusals = useStore(lastRefusal)?.count ?? 0;
  const waiting = () => (account ? waitingWins(account).filter((id) => known?.has(id)) : []);
  const {
    view: solved,
    setView: setSolved,
    signedIn,
  } = useAccountSync<string[], ReadonlySet<string>>(
    {
      ready: known !== null,
      readLocal: () => readLocalSolved().filter((id) => known?.has(id)),
      isEmpty: (local) => local.length === 0,
      guestView: (local) => new Set([...local, ...waiting()]),
      load: () => {
        // Read before sending: a win may reach the account after its list was read, and before the list gets here.
        const before = waiting();
        if (account) void flushTries(account);
        return api.get<string[]>('/api/puzzles/solved').then((saved) => new Set([...saved, ...before, ...waiting()]));
      },
      clearLocal: () => writeLocal([]),
    },
    [known, refusals],
  );

  /** Marks a puzzle solved here; with an account the server already recorded it with the try. */
  const markSolved = useCallback(
    (id: string) => {
      setSolved((current) => new Set(current).add(id));
      if (!signedIn) writeLocal([...new Set([...readLocalSolved(), id])]);
    },
    [signedIn],
  );

  return { solved, markSolved, unsent };
};
