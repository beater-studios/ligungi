// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, type Move } from '@ligungi/engine';
import type { GameView } from '@ligungi/protocol';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { socket } from '../../core/socket.ts';
import { refusedIn } from './useGameSocket.ts';

/** With no answer to a move by then, the connection is taken for dead. Longer at each try, for a connection that is only slow. */
const ANSWER_MS = 6_000;
/** A move still without an answer by then is shown as being sent. */
const LATE_MS = 2_000;

interface Outgoing {
  readonly game: string;
  readonly move: Move;
  readonly ply: number;
  /** The connection it went out on; `null` when there was none. */
  readonly connection: number | null;
  readonly tries: number;
}

/**
 * The player's move from the board to the server's answer, which is the game with the move in it. Until then the page
 * shows it played (`move`), and `late` once it takes long. A move the connection lost is sent again as soon as the game
 * comes back over a new one without it; a move the server refuses is given up, and the board goes back to the game.
 */
export const useOutgoingMove = (view: GameView | null) => {
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null);
  const [late, setLate] = useState(false);
  const waiting = outgoing && view?.id === outgoing.game && view.status === 'started' && view.moves.length === outgoing.ply ? outgoing : null;

  const dispatch = useCallback((game: string, move: Move, ply: number, tries: number): boolean => {
    const sent = socket.send({ t: 'move', game, move: moveToString(move), ply });
    setOutgoing({ game, move, ply, connection: sent ? socket.connection : null, tries });
    return sent;
  }, []);

  useEffect(() => {
    if (!outgoing) return;
    if (!waiting) setOutgoing(null);
    else if (outgoing.connection !== socket.connection) dispatch(outgoing.game, outgoing.move, outgoing.ply, outgoing.tries + 1);
  }, [view]);

  useEffect(() => socket.on((message) => setOutgoing((current) => (current && refusedIn(current.game, message) ? null : current))), []);

  useEffect(() => {
    if (!waiting || waiting.connection === null) return;
    const { connection, tries } = waiting;
    const timer = setTimeout(() => {
      if (socket.connection === connection) socket.reconnect();
    }, ANSWER_MS * tries);
    return () => clearTimeout(timer);
  }, [waiting]);

  const pending = waiting !== null;
  useEffect(() => {
    setLate(false);
    if (!pending) return;
    const timer = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  return {
    /** False when there is no connection to send it on: it goes once there is one. */
    send: (game: GameView, move: Move): boolean => dispatch(game.id, move, game.moves.length, 1),
    move: waiting?.move ?? null,
    late: pending && late,
  };
};
