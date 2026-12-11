// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Game } from './game.ts';
import { parseFen, toFen } from './fen.ts';
import { positionOptionsOf, initialPosition } from './position.ts';
import { moveToRulebook, moveToString, parseMove } from './notation.ts';
import { positionProblems } from './validate.ts';
import { AFTER_DRAFT, MODES, type AfterDraft, type Color, type Mode, type Move, type Outcome, type Position } from './types.ts';

/** A game read from text: what it needs to be replayed from the start. */
export interface GameRecord {
  readonly mode: Mode;
  readonly firstPlayer: Color;
  readonly freeDraft: boolean;
  readonly doneWithLast: boolean;
  readonly fullDraft: boolean;
  readonly afterDraft: AfterDraft;
  readonly partialBetrayal: boolean;
  /** The FEN of a start other than the mode's own (a set-up position), from the `FEN` tag. */
  readonly start?: string;
  readonly moves: readonly Move[];
  /** The `[Name "value"]` pairs found, as written. */
  readonly tags: Readonly<Record<string, string>>;
}

/** Why a text could not be read as a game, with the line (counted from 1) and the move text at fault. */
export interface RecordError {
  readonly kind: 'empty' | 'badMode' | 'badFen' | 'unreadable' | 'illegal' | 'ambiguous' | 'afterEnd';
  readonly line: number;
  readonly text: string;
}

const TAG = /^\[(\w+)\s+"(.*)"\]$/;
const RESULT = /^(1-0|0-1|½-½|1\/2-1\/2|\*|\?)$/;
const RULEBOOK = /^(\d-\d-\d\s|済み$)/;

/** A game to write as a record: where it started, its moves, the tag pairs that come first and its result. */
export interface RecordSource {
  readonly start: Position;
  readonly moves: readonly Move[];
  /** Written first, in this order; the record adds a `FEN` tag after them for a set-up start. */
  readonly tags: readonly (readonly [string, string])[];
  /** As `recordResult` writes it. */
  readonly result: string;
}

/** A result as records write it: `1-0`, `0-1`, `½-½`, `*` for an aborted game and `?` for one that has not ended. */
export const recordResult = (outcome: Outcome | null, aborted = false): string =>
  outcome ? (outcome.winner === 'white' ? '1-0' : outcome.winner === 'black' ? '0-1' : '½-½') : aborted ? '*' : '?';

/**
 * A game in the export format `parseGameRecord` reads back: tag pairs, then one move per line in rulebook notation with
 * the machine notation in braces, then the result. A start other than the mode's own gets a `FEN` tag, so the moves
 * replay from where the game began.
 */
export const formatGameRecord = ({ start, moves, tags, result }: RecordSource): string => {
  const tag = (name: string, value: string) => `[${name} "${value.replaceAll('"', "'")}"]`;
  const lines = tags.map(([name, value]) => tag(name, value));
  const own = initialPosition(start.mode, start.firstPlayer, positionOptionsOf(start));
  if (toFen(start) !== toFen(own)) lines.push(tag('FEN', toFen(start)));
  lines.push('');
  const game = new Game(start);
  moves.forEach((move, index) => {
    lines.push(`${index + 1}. ${moveToRulebook(game.position, move)} {${moveToString(move)}}`);
    game.play(move);
  });
  lines.push('', result, '');
  return lines.join('\n');
};

/**
 * Reads a game in the export format (`GET /api/games/:id/export`): optional tag pairs, then the moves, each optionally
 * numbered (`12.`); several moves share a line only when numbered, since a move in rulebook notation contains spaces. A move is taken from the machine notation in braces when present, otherwise
 * from the text itself, in machine or in rulebook notation. Rulebook notation names no starting square, so it is matched
 * against the legal moves of the position, and a move two pieces could make is reported as ambiguous. Every move is
 * checked by the rules. A `FEN` tag starts the game from that position, which must be one a game can reach; otherwise
 * it starts from the mode's own start, and `fallbackMode` is used when no `Mode` tag says otherwise.
 */
export const parseGameRecord = (text: string, fallbackMode: Mode = 'advanced'): GameRecord | RecordError => {
  const lines = text.split(/\r?\n/);
  const tags: Record<string, string> = {};
  let index = 0;
  for (; index < lines.length; index++) {
    const line = lines[index]!.trim();
    if (!line) continue;
    const tag = TAG.exec(line);
    if (!tag) break;
    tags[tag[1]!] = tag[2]!;
  }
  const modeLine = lines.findIndex((line) => /^\[Mode\s/.test(line.trim())) + 1;
  if (tags.Mode !== undefined && !(MODES as readonly string[]).includes(tags.Mode)) return { kind: 'badMode', line: modeLine, text: tags.Mode };
  let start: Position;
  if (tags.FEN !== undefined) {
    const fenLine = lines.findIndex((line) => /^\[FEN\s/.test(line.trim())) + 1;
    try {
      start = parseFen(tags.FEN);
    } catch {
      return { kind: 'badFen', line: fenLine, text: tags.FEN };
    }
    if (positionProblems(start).length > 0) return { kind: 'badFen', line: fenLine, text: tags.FEN };
  } else {
    const options = {
      freeDraft: tags.Draft === 'free',
      fullDraft: tags.Draft === 'full',
      doneWithLast: tags.Done === 'last',
      afterDraft: AFTER_DRAFT.find((after) => after === tags.AfterDraft) ?? 'first',
      partialBetrayal: tags.Betrayal === 'partial',
    };
    start = initialPosition((tags.Mode as Mode | undefined) ?? fallbackMode, tags.FirstPlayer === 'black' ? 'black' : 'white', options);
  }
  const { mode, firstPlayer, freeDraft, doneWithLast, fullDraft, afterDraft, partialBetrayal } = start;
  const game = new Game(start);

  for (; index < lines.length; index++) {
    const lineNumber = index + 1;
    // Several numbered moves may share a line; the numbers themselves are dropped.
    const entries = lines[index]!.split(/(?:^|\s)\d+\.(?=\s)/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    for (const entry of entries) {
      if (RESULT.test(entry)) continue;
      if (game.outcome) return { kind: 'afterEnd', line: lineNumber, text: entry };
      const legal = game.legalMoves();
      const machine = /\{([^{}]*)\}/.exec(entry)?.[1]?.trim();
      const written = machine ?? entry;
      const parsed = parseMove(written);
      let move: Move | undefined;
      if (parsed) {
        move = legal.find((candidate) => moveToString(candidate) === moveToString(parsed));
        if (!move) return { kind: 'illegal', line: lineNumber, text: written };
      } else if (machine !== undefined) {
        return { kind: 'unreadable', line: lineNumber, text: machine };
      } else {
        const rulebook = entry.replace(/\s+/g, ' ');
        const matches = legal.filter((candidate) => moveToRulebook(game.position, candidate) === rulebook);
        if (matches.length > 1) return { kind: 'ambiguous', line: lineNumber, text: entry };
        if (matches.length === 0) return { kind: RULEBOOK.test(rulebook) ? 'illegal' : 'unreadable', line: lineNumber, text: entry };
        move = matches[0];
      }
      game.play(move!);
    }
  }
  if (game.moves.length === 0 && Object.keys(tags).length === 0) return { kind: 'empty', line: 1, text: '' };
  return {
    mode,
    firstPlayer,
    freeDraft,
    doneWithLast,
    fullDraft,
    afterDraft,
    partialBetrayal,
    ...(tags.FEN === undefined ? {} : { start: toFen(start) }),
    moves: game.moves,
    tags,
  };
};
