// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SWISS, tournamentClock, type SwissList, type SwissPairing, type SwissView } from '@ligungi/protocol';
import { arenaTime } from '../arena/arena.ts';
import { useTournament } from '../arena/useTournament.ts';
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

/** The Swiss is canceled at the first look at its schedule after the wait, every 2 seconds: later than this, the server was down. */
const ON_TIME_MS = 10_000;

/**
 * Whether a canceled Swiss had its players and only the site being down kept it from starting. The standings alone do
 * not say: they include who joined but could not play then.
 */
export const canceledByOutage = ({ standings, minPlayers, startsAt, finishedAt }: SwissView): boolean =>
  standings.length >= minPlayers && finishedAt !== null && finishedAt > startsAt + SWISS.startGraceMinutes * 60_000 + ON_TIME_MS;

/** A Swiss tournament followed live: `id` names one, or, without it, the one running or the next, with the latest finished ones. */
export const useSwiss = (id: string | null) =>
  useTournament<SwissView, SwissList['recent'][number]>('swiss', id, (message) => (message.t === 'swiss' ? message.swiss : null));
