// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, parseFen, parseMove, type Move, type Position } from '@ligungi/engine';
import { judgeMove, puzzleInfo, startPuzzle, type Puzzle, type PuzzleInfo, type PuzzleProgress } from '@ligungi/content';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { unreachable } from '../core/api.ts';
import { useLoad, type Load } from '../core/load.ts';
import { useLocalGame } from '../game/localGame.ts';
import { moveSound } from '../blind/speech.ts';

export interface PuzzleEntry {
  readonly puzzle: Puzzle;
  readonly info: PuzzleInfo;
  readonly start: Position;
}

export interface PuzzleEntries {
  readonly list: readonly PuzzleEntry[];
  readonly byId: ReadonlyMap<string, PuzzleEntry>;
}

let loading: Promise<PuzzleEntries> | null = null;

/** Every puzzle, read once per visit: the collection loads on demand, as it is too big for the first page load. */
const loadEntries = (): Promise<PuzzleEntries> =>
  (loading ??= import('@ligungi/content/puzzles')
    .then(({ PUZZLES }) => {
      const list = PUZZLES.map((puzzle) => ({ puzzle, info: puzzleInfo(puzzle), start: parseFen(puzzle.fen) }));
      return { list, byId: new Map(list.map((entry) => [entry.puzzle.id, entry])) };
    })
    .catch(() => {
      // Asked for again next time, instead of failing for the rest of the visit.
      loading = null;
      throw unreachable();
    }));

/** The puzzles, once loaded, or why they did not load. */
export const usePuzzleEntries = (): Load<PuzzleEntries> => useLoad('puzzles', loadEntries);

/** Answering: the opponent's reply is coming. */
export type SolveStage = 'solving' | 'answering' | 'wrong' | 'done';

export interface SolveEvents {
  /** A move on the solution (or another winning one); `finished` when it ends the puzzle. `moves`: the solver's so far, without the replies. */
  readonly onCorrect: (finished: boolean, moves: readonly string[]) => void;
  /** A wrong move, left on the board. */
  readonly onWrong: () => void;
}

const PLACEHOLDER = initialPosition('intro');

/**
 * Solving one puzzle at a time on a local board. Each move is judged as the server judges it (`judgeMove`): the stored
 * line, in mates any other move that still wins by force in the moves left, and in defenses any that stops the mate.
 * The opponent's replies come after `answerDelay` ms. What a right or wrong move means is up to the page.
 */
export const usePuzzleSolver = (events: SolveEvents, answerDelay = 450) => {
  const local = useLocalGame(PLACEHOLDER);
  const [entry, setEntry] = useState<PuzzleEntry | null>(null);
  const [stage, setStage] = useState<SolveStage>('solving');
  const progress = useRef<PuzzleProgress | null>(null);
  const solution = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Replies come later: they call the page's latest callbacks, not the ones of the render that started them.
  const latest = useRef(events);
  latest.current = events;

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /** Drops a pending reply. */
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  /** Starts a puzzle, or resumes it after `played`, the solver's right moves so far without the replies. */
  const begin = (next: PuzzleEntry, played: readonly string[] = []) => {
    cancel();
    progress.current = startPuzzle(next.puzzle);
    solution.current = [];
    const shown: Move[] = [];
    for (const text of played) {
      const judged = judgeMove(next.puzzle, progress.current, text);
      if (!judged?.next) break;
      progress.current = judged.next;
      solution.current.push(text);
      shown.push(parseMove(text)!, parseMove(judged.reply!)!);
    }
    setEntry(next);
    local.reset(next.start, shown);
    setStage('solving');
  };

  const stop = () => {
    cancel();
    setStage('done');
  };

  /** Takes the wrong move back and lets the solver try again. */
  const retry = () => {
    local.undo();
    setStage('solving');
  };

  const { replay } = local;
  const position = local.position;
  const yourTurn = entry !== null && stage === 'solving' && local.ply === null && position.turn === entry.info.color && !replay.game.outcome;
  const moves = useMemo(() => (yourTurn ? legalMoves(position) : []), [yourTurn, position]);

  const onMove = (move: Move) => {
    if (!entry || !progress.current) return;
    const text = moveToString(move);
    const judged = judgeMove(entry.puzzle, progress.current, text);
    if (!judged) return;
    moveSound('training', position, move, 'self');
    local.play(move);
    if (!judged.right) {
      setStage('wrong');
      latest.current.onWrong();
      return;
    }
    solution.current.push(text);
    progress.current = judged.next;
    const reply = judged.reply && parseMove(judged.reply);
    if (!reply) {
      setStage('done');
      latest.current.onCorrect(true, solution.current);
      return;
    }
    setStage('answering');
    latest.current.onCorrect(false, solution.current);
    const after = applyMove(position, move);
    timer.current = setTimeout(() => {
      moveSound('training', after, reply, 'opponent');
      local.play(reply);
      setStage('solving');
    }, answerDelay);
  };

  /** The solver's right moves so far on this puzzle, without the replies. */
  const played = (): readonly string[] => solution.current;

  return { local, entry, stage, yourTurn, moves, played, begin, stop, retry, onMove };
};
