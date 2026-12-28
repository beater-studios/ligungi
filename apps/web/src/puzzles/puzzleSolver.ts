// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, parseFen, parseMove, type Move, type Position } from '@ligungi/engine';
import { judgeMove, puzzleInfo, startPuzzle, type Puzzle, type PuzzleInfo, type PuzzleProgress } from '@ligungi/content';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocalGame } from '../game/localGame.ts';
import { moveSound } from '../blind/speech.ts';
import type { Messages } from '../i18n/index.ts';

/**
 * The task of a puzzle, with its mode first: the mode decides how high towers go and whether the Marshal stacks, so a
 * player must know it before the first move, not after.
 */
export const puzzleTask = (t: Messages, info: PuzzleInfo): string => t.puzzles.taskInMode(t.modes[info.mode], puzzleGoal(t, info));

/** The task without its mode, for the side card, whose heading already names the mode. */
export const puzzleGoal = (t: Messages, info: PuzzleInfo): string =>
  info.kind === 'mate' ? t.puzzles.taskMate(info.color, info.moves) : t.puzzles.taskMaterial(info.color);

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
  (loading ??= import('@ligungi/content/puzzles').then(({ PUZZLES }) => {
    const list = PUZZLES.map((puzzle) => ({ puzzle, info: puzzleInfo(puzzle), start: parseFen(puzzle.fen) }));
    return { list, byId: new Map(list.map((entry) => [entry.puzzle.id, entry])) };
  }));

/** The puzzles, once loaded. */
export const usePuzzleEntries = (): PuzzleEntries | null => {
  const [entries, setEntries] = useState<PuzzleEntries | null>(null);
  useEffect(() => {
    let alive = true;
    void loadEntries().then((loaded) => alive && setEntries(loaded));
    return () => {
      alive = false;
    };
  }, []);
  return entries;
};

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
 * line, and in mates any other move that still wins by force in the moves left. The opponent's replies come after
 * `answerDelay` ms. What a right or wrong move means is up to the page.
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

  const begin = (next: PuzzleEntry) => {
    cancel();
    progress.current = startPuzzle(next.puzzle);
    solution.current = [];
    setEntry(next);
    local.reset(next.start);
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

  return { local, entry, stage, yourTurn, moves, begin, stop, retry, onMove };
};
