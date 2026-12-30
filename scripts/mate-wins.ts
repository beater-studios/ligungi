// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Every way to win a mate puzzle in its number of moves (`Puzzle.wins`), whatever the opponent answers. Unlike the search
 * of the bot, which keeps to moves that attack the Marshal to answer while a player waits, it tries every move: a side
 * without a legal move loses in Gungi (docs/rules.md, section 9), so a line without checks can force the win too. It can
 * take minutes, so scripts/puzzles.ts works it out once and the pages only look it up.
 */
import { applyMove, hasLegalMove, isMarshalAttacked, legalMoves, moveToString, opposite, repetitionKey } from '../packages/@ligungi/engine/src/index.ts';
import type { Move, Position } from '../packages/@ligungi/engine/src/index.ts';
import type { MateWin, MateWins } from '../packages/@ligungi/content/src/puzzles.ts';

export interface WinsFound {
  readonly wins: MateWins;
  /** First moves the time did not let prove or refute. */
  readonly open: readonly string[];
}

class OutOfTime extends Error {}

const CACHE_MAX = 1_000_000;

class WinSearch {
  readonly #deadline: number;
  readonly #known = new Map<string, boolean>();
  /** By moves left, the replies that refuted the latest tries: most bad moves fail to the same one. */
  readonly #refutations = new Map<number, string[]>();
  #steps = 0;

  constructor(deadline: number) {
    this.#deadline = deadline;
  }

  #tick(): void {
    if (++this.#steps % 64 === 0 && Date.now() > this.#deadline) throw new OutOfTime();
  }

  /** With the solver to move: whether some move wins within `left` moves. */
  wins(position: Position, left: number): boolean {
    const key = `${left} ${repetitionKey(position)}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const quiet: Position[] = [];
    const answer = (() => {
      for (const move of legalMoves(position)) {
        const next = applyMove(position, move);
        if (!isMarshalAttacked(next, next.turn)) quiet.push(next);
        else if (this.beats(next, left - 1)) return true;
      }
      return quiet.some((next) => this.beats(next, left - 1));
    })();
    if (this.#known.size >= CACHE_MAX) this.#known.clear();
    this.#known.set(key, answer);
    return answer;
  }

  /** With the opponent to move: whether every answer loses within `left` more moves of the solver (none left: no answer). */
  beats(position: Position, left: number): boolean {
    this.#tick();
    if (left === 0) return !hasLegalMove(position);
    const replies = legalMoves(position);
    const killers = this.#refutations.get(left) ?? [];
    const rank = (reply: Move) => {
      const at = killers.indexOf(moveToString(reply));
      return at === -1 ? killers.length : at;
    };
    const ordered = killers.length ? replies.map((reply) => ({ reply, at: rank(reply) })).sort((a, b) => a.at - b.at) : replies.map((reply) => ({ reply }));
    for (const { reply } of ordered) {
      if (this.wins(applyMove(position, reply), left)) continue;
      const text = moveToString(reply);
      this.#refutations.set(left, [text, ...killers.filter((other) => other !== text)].slice(0, 8));
      return false;
    }
    return true;
  }

  /** The answer that holds out longest; among equals, the first in move order, so the same position gets the same answer. */
  defense(position: Position, left: number): Move {
    const replies = legalMoves(position);
    if (left > 1) {
      const longest = replies.find((reply) => !this.wins(applyMove(position, reply), left - 1));
      if (longest) return longest;
      return this.defense(position, left - 1);
    }
    return replies[0]!;
  }
}

/**
 * The winning moves at `position` with `left` moves to do it, those that end the game on the spot left out: they are
 * recognized without a list. `line` is the stored solution from here, whose answers are kept. `only` looks at some of the
 * first moves, to share a hard position among threads.
 */
export const winningMoves = (position: Position, left: number, line: readonly string[], deadline: number, only?: ReadonlySet<string>): WinsFound => {
  const search = new WinSearch(deadline);
  const expand = (at: Position, moves: number, stored: readonly string[]): WinsFound => {
    const wins: Record<string, MateWin> = {};
    const open: string[] = [];
    const candidates = legalMoves(at)
      .map((move) => ({ text: moveToString(move), next: applyMove(at, move) }))
      .sort((a, b) => Number(isMarshalAttacked(b.next, opposite(at.turn))) - Number(isMarshalAttacked(a.next, opposite(at.turn))));
    for (const { text, next } of candidates) {
      if (only && at === position && !only.has(text)) continue;
      if (!hasLegalMove(next)) continue;
      const onLine = text === stored[0];
      try {
        if (!onLine && !search.beats(next, moves - 1)) continue;
        const reply = onLine ? legalMoves(next).find((move) => moveToString(move) === stored[1])! : search.defense(next, moves - 1);
        const deeper = moves > 2 ? expand(applyMove(next, reply), moves - 1, onLine ? stored.slice(2) : []) : null;
        wins[text] = { reply: moveToString(reply), ...(deeper ? { wins: deeper.wins } : {}) };
        if (deeper?.open.length) open.push(...deeper.open.map((later) => `${text} ${later}`));
      } catch (error) {
        if (!(error instanceof OutOfTime)) throw error;
        open.push(text);
      }
    }
    return { wins, open };
  };
  return expand(position, left, line);
};

/** Whether the side to move wins by force within `moves` moves, quiet ones included; `null` when the time runs out first. */
export const winsWithin = (position: Position, moves: number, deadline: number): boolean | null => {
  try {
    return new WinSearch(deadline).wins(position, moves);
  } catch (error) {
    if (!(error instanceof OutOfTime)) throw error;
    return null;
  }
};

/** Whether the only way to win is the stored line, which then needs no list. */
export const onlyLine = (wins: MateWins, line: readonly string[]): boolean => {
  const moves = Object.keys(wins);
  if (moves.length !== 1 || moves[0] !== line[0]) return false;
  const deeper = wins[line[0]!]!.wins;
  return !deeper || onlyLine(deeper, line.slice(2));
};
