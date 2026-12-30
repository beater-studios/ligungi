// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { moveToString, type Move, type Position } from '@ligungi/engine';
import { useCallback, useMemo, useState } from 'preact/hooks';
import { replayFrom } from './replay.ts';

/** A game kept in the browser: history, navigation and branching from an earlier ply. */
export const useLocalGame = (initial: Position) => {
  const [state, setState] = useState<{ start: Position; moves: readonly Move[] }>({ start: initial, moves: [] });
  const [ply, setPly] = useState<number | null>(null);
  const replay = useMemo(() => replayFrom(state.start, state.moves), [state]);

  const play = useCallback(
    (move: Move) => {
      setState((current) => {
        const cut = ply === null ? current.moves : current.moves.slice(0, ply);
        return { start: current.start, moves: [...cut, move] };
      });
      setPly(null);
    },
    [ply],
  );

  /** Plays a line from the position shown: steps through the moves the game already has, then branches off. */
  const playLine = useCallback(
    (line: readonly Move[]) => {
      // The moves replayed, not the ones given: an address may end in moves that cannot be played.
      const { moves } = replay;
      const from = ply ?? moves.length;
      const known = line.findIndex((move, index) => {
        const next = moves[from + index];
        return !next || moveToString(next) !== moveToString(move);
      });
      if (known < 0) return setPly(from + line.length === moves.length ? null : from + line.length);
      setState({ start: state.start, moves: [...moves.slice(0, from), ...line] });
      setPly(null);
    },
    [ply, state.start, replay],
  );

  const undo = useCallback((count = 1) => {
    setState((current) => ({ start: current.start, moves: current.moves.slice(0, Math.max(0, current.moves.length - count)) }));
    setPly(null);
  }, []);

  const reset = useCallback((start: Position, moves: readonly Move[] = []) => {
    // Only the moves that can be played: what comes after one that cannot would never be reached, and block what is played next.
    setState({ start, moves: replayFrom(start, moves).moves });
    setPly(null);
  }, []);

  const position = ply === null ? replay.game.position : replay.positions[ply]!;
  const lastMove = ply === null ? (replay.moves[replay.moves.length - 1] ?? null) : ply > 0 ? replay.moves[ply - 1]! : null;

  return { replay, ply, setPly, play, playLine, undo, reset, position, lastMove, start: state.start };
};
