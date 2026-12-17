// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HolidaysView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';

/** The gifts and the puzzles of the holidays, with what the player has done; `null` until known, or without a connection. */
export const useHolidays = (wanted: boolean): HolidaysView | null => {
  const { user, loaded } = useStore(session);
  const [view, setView] = useState<HolidaysView | null>(null);
  useEffect(() => {
    if (!wanted || !loaded) return;
    let live = true;
    api
      .get<HolidaysView>('/api/holidays')
      .then((answer) => live && setView(answer))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [wanted, loaded, user?.id]);
  return view;
};
