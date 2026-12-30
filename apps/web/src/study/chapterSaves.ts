// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { StudyRoot } from '@ligungi/protocol';
import { api, refusedForGood } from '../core/api.ts';
import { session } from '../core/session.ts';
import { socket } from '../core/socket.ts';
import { createStore } from '../core/store.ts';

/** The editor saves on its own this long after the last change. */
const SAVE_DELAY_MS = 800;
const RETRY_MS = 2_000;
const RETRY_MAX_MS = 30_000;

export interface SaveState {
  readonly status: 'saved' | 'saving' | 'error';
  /** Why the server refused an edit, which sending it again would not change. */
  readonly refusal?: string;
}

/** How the author's edits stand, those of a chapter they already left included. */
export const saveState = createStore<SaveState>({ status: 'saved' });

/**
 * The chapters edited and not yet on the server, by address, oldest first. Kept for as long as the site is open and not
 * by the study's page: an edit that could not be sent waits here while the author reads something else, and an older one
 * never reaches the server after a newer one.
 */
const unsaved = new Map<string, StudyRoot>();
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let retryMs = RETRY_MS;

const saveIn = (ms: number): void => {
  clearTimeout(timer);
  timer = setTimeout(() => void saveNow(), ms);
};

/** Sends what waits, one chapter at a time. */
export const saveNow = async (): Promise<void> => {
  clearTimeout(timer);
  if (sending || unsaved.size === 0) return;
  sending = true;
  let refusal: string | undefined;
  for (let next = unsaved.entries().next(); !next.done; next = unsaved.entries().next()) {
    const [path, root] = next.value;
    try {
      await api.post(path, { root });
    } catch (error) {
      if (!refusedForGood(error)) {
        sending = false;
        if (unsaved.size === 0) return;
        saveState.set({ status: 'error' });
        saveIn(retryMs);
        retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
        return;
      }
      // Sending it again would change nothing; the next edit of the chapter does.
      refusal = error.message;
    }
    retryMs = RETRY_MS;
    if (unsaved.get(path) === root) unsaved.delete(path);
  }
  sending = false;
  saveState.set(refusal === undefined ? { status: 'saved' } : { status: 'error', refusal });
};

/** The edit of a chapter still on its way, newer than what the server has. */
export const unsavedRoot = (path: string): StudyRoot | undefined => unsaved.get(path);

/** Keeps an edit and saves it shortly after the last change. */
export const saveSoon = (path: string, root: StudyRoot): void => {
  unsaved.set(path, root);
  saveState.set({ status: 'saving' });
  saveIn(SAVE_DELAY_MS);
};

/** Forgets the edit of a chapter that no longer exists. */
export const forgetEdit = (path: string): void => {
  unsaved.delete(path);
};

/** The page is closing: what is not known to have arrived goes in requests the browser finishes on its own. */
const leave = (): void => {
  for (const [path, root] of unsaved) {
    void fetch(path, {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root }),
    }).catch(() => undefined);
  }
};

if (typeof window !== 'undefined') window.addEventListener('pagehide', leave);
socket.status.subscribe(() => {
  if (socket.status.get() === 'open' && unsaved.size > 0) void saveNow();
});
// Another account must not send the edits of the one before it; the same one signing in again still can.
let author = session.get().user?.id;
session.subscribe(() => {
  const user = session.get().user?.id;
  if (user === undefined || user === author) return;
  author = user;
  if (unsaved.size === 0) return;
  unsaved.clear();
  clearTimeout(timer);
  saveState.set({ status: 'saved' });
});
