// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PAGE_SIGNALS, type PageSignalsExemption } from '@ligungi/protocol';
import { useCallback, useEffect, useRef } from 'preact/hooks';
import { socket } from '../../core/socket.ts';
import { prefs } from '../../prefs/prefs.ts';

interface Counters {
  game: string | null;
  leaves: number;
  awayMs: number;
  untrusted: number;
  /** When the page went away during the current turn, while it still is. */
  awaySince: number | null;
  /** The totals last sent, so an unchanged report is not sent again. */
  sent: string;
  exempt: boolean;
}

const fresh = (game: string | null): Counters => ({ game, leaves: 0, awayMs: 0, untrusted: 0, awaySince: null, sent: '', exempt: false });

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
 * on the board a script made. Sent as totals for the game every `PAGE_SIGNALS.everyMs` while they change and right
 * before each move. With the screen reader mode on, or once a move was typed, nothing of it is sent: the page only says
 * so, and the server leaves the player out for that game. `ownTurn` is true during the player's turn in such a game.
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

  const flush = useCallback(() => {
    const counters = state.current;
    if (!counters.game || !turn.current || counters.exempt) return;
    if (prefs.get().screenReader) return exempt('screenReader');
    const awayMs = Math.round(counters.awayMs + (counters.awaySince === null ? 0 : Date.now() - counters.awaySince));
    const totals = { leaves: counters.leaves, awayMs, untrusted: counters.untrusted };
    const key = JSON.stringify(totals);
    if (key === counters.sent || (counters.sent === '' && !totals.leaves && !totals.awayMs && !totals.untrusted)) return;
    counters.sent = key;
    socket.send({ t: 'signals', game: counters.game, ...totals });
  }, []);

  useEffect(() => {
    if (!ownTurn || !game) return;
    if (prefs.get().screenReader) {
      exempt('screenReader');
      return;
    }
    const counters = state.current;
    let away = document.hidden || !document.hasFocus();
    // Away when the turn starts: the time counts, the leave was before the turn.
    if (away) counters.awaySince = Date.now();
    const leave = () => {
      if (away) return;
      away = true;
      counters.leaves = Math.min(counters.leaves + 1, PAGE_SIGNALS.maxCount);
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
    const timer = setInterval(flush, PAGE_SIGNALS.everyMs);
    return () => {
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', visibility);
      clearInterval(timer);
      if (counters.awaySince !== null) counters.awayMs += Date.now() - counters.awaySince;
      counters.awaySince = null;
    };
  }, [ownTurn, game]);

  const typed = useCallback(() => {
    if (turn.current) exempt('typed');
  }, []);
  const untrusted = useCallback(() => {
    const counters = state.current;
    if (turn.current && !counters.exempt) counters.untrusted = Math.min(counters.untrusted + 1, PAGE_SIGNALS.maxCount);
  }, []);

  return { beforeMove: flush, typed, untrusted };
};
