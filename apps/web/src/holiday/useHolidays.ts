// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HolidaysView } from '@ligungi/protocol';
import { useEffect } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';

const REFRESH_MS = 60_000;

/** The request on its way, shared by the parts of a page that ask at the same time. */
let asking: { readonly key: string; readonly answer: Promise<HolidaysView> } | null = null;

const ask = (key: string): Promise<HolidaysView> => {
  if (asking?.key !== key) {
    const answer = api.get<HolidaysView>('/api/holidays').finally(() => {
      if (asking?.answer === answer) asking = null;
    });
    asking = { key, answer };
  }
  return asking.answer;
};

/**
 * The gifts and the puzzles of the holidays, with what the player has done; `null` until known, or without a connection.
 * `follow` asks again every minute, for what others may change meanwhile.
 */
export const useHolidays = (wanted: boolean, follow: (view: HolidaysView | null) => boolean = () => false): HolidaysView | null => {
  const { user, loaded } = useStore(session);
  const key = `holidays ${user?.id}`;
  const { data, reload } = useLoad(wanted && loaded ? key : null, () => ask(key));
  const following = wanted && follow(data);
  useEffect(() => {
    if (!following) return;
    const timer = setInterval(() => !document.hidden && reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [following]);
  return data;
};
