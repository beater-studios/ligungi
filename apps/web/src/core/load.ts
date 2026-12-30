// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { refusedForGood } from './api.ts';
import { socket } from './socket.ts';

interface State<T> {
  readonly key: string | null;
  readonly data: T | null;
  readonly error: Error | null;
}

export interface Load<T> {
  /** `null` while it is on its way, and when it failed. */
  readonly data: T | null;
  /** Why the last request failed, so a failure is never shown as an empty list or as loading for ever. */
  readonly error: Error | null;
  /** Asks again, keeping what is on the screen meanwhile. */
  readonly reload: () => void;
  /**
   * Puts newer data in place (a message of the socket, the answer to an action), made from what is there (`null` when
   * nothing is): a request still on its way no longer counts. Ignored once the page went on to another key.
   */
  readonly set: (next: (current: T | null) => T | null) => void;
}

/**
 * Asks the server with `load`, again whenever `key` changes (`null` asks nothing). Only the answer to the latest request
 * counts, so one that comes late never replaces what the page went on to show. What failed for want of a connection is
 * asked again when it returns.
 */
export const useLoad = <T>(key: string | null, load: () => Promise<T>): Load<T> => {
  const [state, setState] = useState<State<T>>({ key: null, data: null, error: null });
  const [asked, setAsked] = useState(0);
  const latest = useRef(0);
  const reload = useCallback(() => setAsked((n) => n + 1), []);

  useEffect(() => {
    const request = ++latest.current;
    if (key === null) return;
    setState((current) => ({ key, data: current.key === key ? current.data : null, error: null }));
    load().then(
      (data) => request === latest.current && setState({ key, data, error: null }),
      (error: Error) => request === latest.current && setState((current) => ({ ...current, error })),
    );
    return () => {
      latest.current++;
    };
  }, [key, asked]);

  // Never what was loaded for another key, not even in the render before the effect above runs.
  const current = state.key === key;
  const data = current ? state.data : null;
  const error = current ? state.error : null;

  useEffect(() => {
    if (!error || refusedForGood(error)) return;
    return socket.status.subscribe(() => {
      if (socket.status.get() === 'open') reload();
    });
  }, [error]);

  const shown = useRef(key);
  shown.current = key;
  const set = useCallback(
    (next: (current: T | null) => T | null) => {
      if (shown.current !== key) return;
      latest.current++;
      setState((before) => ({ key, data: next(before.key === key ? before.data : null), error: null }));
    },
    [key],
  );
  return { data, error, reload, set };
};
