// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PAGE_SIGNALS, type PageSignalsExemption } from '@ligungi/protocol';
import { useCallback, useEffect, useRef } from 'preact/hooks';
import { socket } from '../../core/socket.ts';
import { prefs } from '../../prefs/prefs.ts';

/** What the page counted: how often the player left it, for how long in all, and the presses a script made. */
interface Totals {
  readonly leaves: number;
  readonly awayMs: number;
  readonly untrusted: number;
}

const NONE: Totals = { leaves: 0, awayMs: 0, untrusted: 0 };

interface Counters {
  readonly game: string | null;
  /** The totals of the turns this page played, and the presses. */
  totals: Totals;
  /** The turn under way, which counts only if this page plays its move. */
  leaves: number;
  awayMs: number;
  /** When the page went away during the current turn, while it still is. */
  awaySince: number | null;
  /** The totals last sent, so an unchanged report is not sent again, and when. */
  sent: string;
  sentAt: number;
  exempt: boolean;
}

const STORE_KEY = 'ligungi.pageSignals';

/** The totals this tab had for the game before it was loaded again. */
const kept = (game: string | null): Totals => {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? 'null') as (Partial<Totals> & { readonly game?: unknown }) | null;
    if (!game || value?.game !== game) return NONE;
    const count = (n: unknown): number => (typeof n === 'number' && n > 0 ? n : 0);
    return { leaves: count(value.leaves), awayMs: count(value.awayMs), untrusted: count(value.untrusted) };
  } catch {
    return NONE;
  }
};

const keep = ({ game, totals }: Counters): void => {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ game, ...totals }));
  } catch {
    // Without storage a page loaded again counts from zero, and the server keeps the larger totals it had.
  }
};

const fresh = (game: string | null): Counters => ({
  game,
  totals: kept(game),
  leaves: 0,
  awayMs: 0,
  awaySince: null,
  sent: '',
  sentAt: -Infinity,
  exempt: false,
});

export interface PageSignals {
  /** Right before the player's move goes: the totals, while it is still their turn for the server. */
  readonly beforeMove: () => void;
  /** The player typed a move: they are left out of the page's signals for the rest of the game. */
  readonly typed: () => void;
  /** The board ignored a press a script made. */
  readonly untrusted: () => void;
}

/**
 * The page's fair play signals in a rated live game, for the moderators: during the player's own turns, how often the
 * page lost the focus or was hidden (once per time away, by tab or window), for how long in all, and how many presses
 * on the board a script made. Sent as totals for the game right before each move, by the page that plays it: the same
 * game open in another tab, always hidden, would otherwise count all of its player's turns as time away. With the
 * screen reader mode on, or once a move was typed, nothing of it is sent: the page only says so, and the server leaves
 * the player out for that game. `ownTurn` is true during the player's turn in such a game.
 */
export const usePageSignals = (game: string | null, ownTurn: boolean): PageSignals => {
  const state = useRef<Counters>(fresh(game));
  if (state.current.game !== game) state.current = fresh(game);
  const turn = useRef(ownTurn);
  turn.current = ownTurn;

  const exempt = useCallback((reason: PageSignalsExemption) => {
    const counters = state.current;
    if (!counters.game || counters.exempt) return;
    counters.exempt = true;
    socket.send({ t: 'signals', game: counters.game, exempt: reason });
  }, []);

  /** Sends the totals when there is something new to say. */
  const report = useCallback((counters: Counters) => {
    if (!counters.game || !turn.current || counters.exempt) return;
    if (prefs.get().screenReader) return exempt('screenReader');
    const { totals } = counters;
    const key = JSON.stringify(totals);
    if (key === counters.sent || (!totals.leaves && !totals.awayMs && !totals.untrusted)) return;
    if (!socket.send({ t: 'signals', game: counters.game, ...totals })) return;
    counters.sent = key;
    counters.sentAt = performance.now();
  }, []);

  const beforeMove = useCallback(() => {
    const counters = state.current;
    if (!counters.game || !turn.current || counters.exempt) return;
    const now = Date.now();
    const away = counters.awayMs + (counters.awaySince === null ? 0 : now - counters.awaySince);
    counters.totals = {
      ...counters.totals,
      leaves: Math.min(counters.totals.leaves + counters.leaves, PAGE_SIGNALS.maxCount),
      awayMs: Math.round(counters.totals.awayMs + away),
    };
    counters.leaves = 0;
    counters.awayMs = 0;
    if (counters.awaySince !== null) counters.awaySince = now;
    keep(counters);
    report(counters);
  }, []);

  useEffect(() => {
    if (!ownTurn || !game) return;
    if (prefs.get().screenReader) {
      exempt('screenReader');
      return;
    }
    const counters = state.current;
    counters.leaves = 0;
    counters.awayMs = 0;
    let away = document.hidden || !document.hasFocus();
    // Away when the turn starts: the time counts, the leave was before the turn.
    if (away) counters.awaySince = Date.now();
    const leave = () => {
      if (away) return;
      away = true;
      counters.leaves++;
      counters.awaySince = Date.now();
    };
    const back = () => {
      if (document.hidden || !document.hasFocus()) return;
      away = false;
      if (counters.awaySince !== null) counters.awayMs += Date.now() - counters.awaySince;
      counters.awaySince = null;
    };
    const visibility = () => (document.hidden ? leave() : back());
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', visibility);
      counters.awaySince = null;
    };
  }, [ownTurn, game]);

  const typed = useCallback(() => {
    if (turn.current) exempt('typed');
  }, []);
  const untrusted = useCallback(() => {
    const counters = state.current;
    if (!turn.current || counters.exempt) return;
    counters.totals = { ...counters.totals, untrusted: Math.min(counters.totals.untrusted + 1, PAGE_SIGNALS.maxCount) };
    keep(counters);
    // The server takes one report a second: the presses in between go with the next one.
    if (performance.now() - counters.sentAt >= PAGE_SIGNALS.minMs) report(counters);
  }, []);

  return { beforeMove, typed, untrusted };
};
