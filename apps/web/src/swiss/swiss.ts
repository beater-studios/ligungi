// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { tournamentClock, type SwissList, type SwissPairing, type SwissView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { arenaTime } from '../arena/arena.ts';
import { api } from '../core/api.ts';
import { socket } from '../core/socket.ts';
import { speedText, type Messages } from '../i18n/index.ts';

/** The Swiss starting at `startsAt`, in a line with its clock: "Next Swiss tournament: Sunday, 10 Jan, 15:00 · 15+10". */
export const swissNext = (t: Messages, startsAt: number): string =>
  `${t.swiss.homeNext(arenaTime(t, startsAt))} · ${speedText(t, { timeControl: tournamentClock('swiss', startsAt), daysPerMove: null })}`;

/** Points and tiebreaks may be halves, and Sonneborn-Berger quarters: "2.5" or "2,5", as the reader's language writes them. */
export const swissNumber = (t: Messages, value: number): string => new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(value);

/** How a board ended, as the `select` key of `swiss.boardResult`. */
export const boardResult = (pairing: SwissPairing): 'playing' | 'draw' | 'white' | 'black' | 'whiteForfeit' | 'blackForfeit' | 'bothForfeit' | 'bye' => {
  if (pairing.status === 'bye') return 'bye';
  if (pairing.status === 'playing') return 'playing';
  if (pairing.status === 'forfeit') return pairing.winner === null ? 'bothForfeit' : pairing.winner === 'black' ? 'blackForfeit' : 'whiteForfeit';
  return pairing.winner ?? 'draw';
};

/**
 * A Swiss tournament followed live: `id` names one, or, without it, the one running or the next. Also returns the latest
 * finished ones when following the current Swiss.
 */
export const useSwiss = (id: string | null) => {
  const [view, setView] = useState<SwissView | null>(null);
  const [recent, setRecent] = useState<SwissList['recent']>([]);
  const [missing, setMissing] = useState(false);
  const [current, setCurrent] = useState<string | null>(id);

  useEffect(() => {
    let live = true;
    setView(null);
    setMissing(false);
    if (id) {
      setCurrent(id);
      api
        .get<SwissView>(`/api/swiss/${id}`)
        .then((swiss) => live && setView(swiss))
        .catch(() => live && setMissing(true));
    } else {
      api
        .get<SwissList>('/api/swiss')
        .then((list) => {
          if (!live) return;
          setRecent(list.recent);
          setView(list.current);
          setCurrent(list.current?.id ?? null);
          if (!list.current) setMissing(true);
        })
        .catch(() => live && setMissing(true));
    }
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    if (!current) return;
    const unsubscribe = socket.subscribe(`swiss:${current}`);
    const off = socket.on((message) => {
      if (message.t === 'swiss' && message.swiss.id === current) setView(message.swiss);
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [current]);

  return { view, setView, recent, missing };
};
