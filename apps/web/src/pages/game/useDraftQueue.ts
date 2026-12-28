// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, type Move } from '@ligungi/engine';
import { queueLeft, type GameView } from '@ligungi/protocol';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { socket } from '../../core/socket.ts';
import type { Replay } from '../../game/replay.ts';

/** The server answers a change of the queue at once; past this the page goes back to what the server last said. */
const ANSWER_MS = 6_000;

interface Sent {
  readonly game: string;
  readonly moves: readonly string[];
  readonly ply: number;
  /** The connection it went out on; `null` when there was none. */
  readonly connection: number | null;
}

/**
 * The viewer's draft queue, which the server keeps and plays: a premove of the draft is a queue of one. A change shows at
 * once, before the server's answer, so pieces can be lined up as fast as they are clicked, and is sent again if the
 * connection was lost under it.
 */
export const useDraftQueue = (view: GameView | null, replay: Replay | null) => {
  const [sent, setSent] = useState<Sent | null>(null);
  const kept = view?.draftQueue;

  const changed = useMemo(() => {
    if (!sent || !view || !replay || !view.you || sent.game !== view.id || view.status !== 'started' || sent.ply > view.moves.length) return null;
    const played = view.moves.slice(sent.ply).filter((_, i) => replay.positions[sent.ply + i]?.turn === view.you);
    const left = queueLeft(sent.moves, played);
    return left.join() === view.draftQueue.join() ? null : left;
  }, [sent, view, replay]);

  const dispatch = useCallback((game: string, moves: readonly string[], ply: number): boolean => {
    const ok = socket.send({ t: 'queue', game, moves, ply });
    setSent({ game, moves, ply, connection: ok ? socket.connection : null });
    return ok;
  }, []);

  useEffect(() => {
    if (!sent) return;
    if (!changed) setSent(null);
    else if (sent.connection !== socket.connection) dispatch(sent.game, sent.moves, sent.ply);
  }, [view]);

  useEffect(() => socket.on((message) => message.t === 'error' && setSent(null)), []);

  useEffect(() => {
    if (!sent || sent.connection === null) return;
    const timer = setTimeout(() => setSent(null), ANSWER_MS);
    return () => clearTimeout(timer);
  }, [sent]);

  return {
    /** The queued moves in machine notation, the change on its way to the server included. */
    moves: changed ?? kept ?? NOTHING,
    /** False when there is no connection to send it on: it goes once there is one. */
    send: (game: GameView, moves: readonly Move[]): boolean => dispatch(game.id, moves.map(moveToString), game.moves.length),
  };
};

const NOTHING: readonly string[] = [];
