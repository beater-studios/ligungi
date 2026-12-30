// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  Game,
  formatGameRecord,
  initialPosition,
  legalMoves,
  moveToRulebook,
  moveToString,
  parseFen,
  parseGameRecord,
  positionProblems,
  recordResult,
  toFen,
  type GameRecord,
  type Move,
} from '../src/index.ts';

/** Plays the first legal move of each turn, the way a test game is usually built. */
const playSome = (mode: 'intro' | 'advanced', count: number): Game => {
  const game = new Game(initialPosition(mode));
  for (let i = 0; i < count && !game.outcome; i++) {
    const legal = game.legalMoves();
    game.play(legal.find((move) => move.kind === 'move') ?? legal[0]!);
  }
  return game;
};

/** The game as the export writes it: tags, then `n. rulebook {machine}` lines. */
const exported = (game: Game, mode: string): string => {
  const replay = new Game(initialPosition(game.position.mode));
  const lines = ['[Site "https://ligungi.org/abcd1234"]', `[Mode "${mode}"]`, '[White "Gon"]', '[Black "Killua"]', '[FirstPlayer "white"]', ''];
  game.moves.forEach((move, index) => {
    lines.push(`${index + 1}. ${moveToRulebook(replay.position, move)} {${moveToString(move)}}`);
    replay.play(move);
  });
  return [...lines, '', '1-0', ''].join('\n');
};

const strings = (moves: readonly Move[]) => moves.map(moveToString);

describe('game records', () => {
  it('reads back the export format', () => {
    const game = playSome('intro', 12);
    const record = parseGameRecord(exported(game, 'intro')) as GameRecord;
    expect(record).toMatchObject({ mode: 'intro', firstPlayer: 'white', freeDraft: false, tags: { White: 'Gon' } });
    expect(strings(record.moves)).toEqual(strings(game.moves));
  });

  it('still reads games where Black moved first, as the rulebook allows and older games of the site did', () => {
    const game = new Game(initialPosition('intro', 'black'));
    const first = game.legalMoves().find((move) => move.kind === 'move')!;
    game.play(first);
    const text = `[Mode "intro"]\n[FirstPlayer "black"]\n\n1. ${moveToString(first)}\n`;
    const record = parseGameRecord(text) as GameRecord;
    expect(record.firstPlayer).toBe('black');
    expect(strings(record.moves)).toEqual([moveToString(first)]);
  });

  it('reads moves in rulebook notation alone, several on a line, with the mode chosen on the page', () => {
    const game = playSome('intro', 6);
    const replay = new Game(initialPosition('intro'));
    const words = game.moves.map((move, index) => {
      const text = `${index + 1}. ${moveToRulebook(replay.position, move)}`;
      replay.play(move);
      return text;
    });
    const text = `${words.slice(0, 3).join(' ')}\n${words.slice(3).join('  ')}`;
    expect(strings((parseGameRecord(text, 'intro') as GameRecord).moves)).toEqual(strings(game.moves));
  });

  it('points at the line of a move the rules do not allow', () => {
    const game = playSome('intro', 2);
    const text = `${exported(game, 'intro').replace(/\n\n1-0\n$/, '')}\n3. a1a2\n`;
    expect(parseGameRecord(text)).toEqual({ kind: 'illegal', line: 9, text: 'a1a2' });
    expect(parseGameRecord('[Mode "chess"]\n1. e2e4')).toEqual({ kind: 'badMode', line: 1, text: 'chess' });
    expect(parseGameRecord('1. hello there', 'intro')).toEqual({ kind: 'unreadable', line: 1, text: 'hello there' });
    expect(parseGameRecord('   \n')).toEqual({ kind: 'empty', line: 1, text: '' });
    const started = performance.now();
    expect(parseGameRecord(`1. ${'{'.repeat(50_000)}`, 'intro')).toMatchObject({ kind: 'unreadable', line: 1 });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('refuses rulebook moves two pieces could make, which only machine notation tells apart', () => {
    const start = initialPosition('intro');
    const written = legalMoves(start).map((move) => moveToRulebook(start, move));
    const shared = written.find((text, index) => written.indexOf(text) !== index);
    expect(shared).toBeDefined();
    expect(parseGameRecord(`1. ${shared}`, 'intro')).toEqual({ kind: 'ambiguous', line: 1, text: shared });
  });
});

describe('writing game records', () => {
  /** Plays the first legal board move of each turn from `start`. */
  const playFrom = (start: ReturnType<typeof initialPosition>, count: number): Move[] => {
    const game = new Game(start);
    for (let i = 0; i < count && !game.outcome; i++) {
      const legal = game.legalMoves();
      game.play(legal.find((move) => move.kind === 'move') ?? legal[0]!);
    }
    return [...game.moves];
  };

  it('writes what it reads back, tags first and the result at the end, with no FEN for the mode start', () => {
    const start = initialPosition('advanced');
    const moves = playFrom(start, 12);
    const text = formatGameRecord({
      start,
      moves,
      result: '?',
      tags: [
        ['Mode', 'advanced'],
        ['White', 'Gon "the" hunter'],
      ],
    });
    expect(text.split('\n').slice(0, 3)).toEqual(['[Mode "advanced"]', `[White "Gon 'the' hunter"]`, '']);
    expect(text).not.toContain('[FEN');
    expect(text.trimEnd().endsWith('?')).toBe(true);
    const record = parseGameRecord(text) as GameRecord;
    expect(record.start).toBeUndefined();
    expect(record.moves.map(moveToString)).toEqual(moves.map(moveToString));
  });

  it('adds the start of a set-up game as a FEN tag, which the reader starts from', () => {
    const start = parseFen('4m4/9/9/9/4P4/9/9/9/4M4 w - beginner p w');
    expect(positionProblems(start)).toEqual([]);
    const moves = playFrom(start, 6);
    const text = formatGameRecord({ start, moves, result: '?', tags: [['Mode', 'beginner']] });
    expect(text).toContain(`[FEN "${toFen(start)}"]`);
    const record = parseGameRecord(text) as GameRecord;
    expect(record.start).toBe(toFen(start));
    expect(record.mode).toBe('beginner');
    expect(record.moves.map(moveToString)).toEqual(moves.map(moveToString));
  });

  it('refuses a FEN tag that is not a position a game can reach, pointing at its line', () => {
    expect(parseGameRecord('[Mode "beginner"]\n[FEN "not a position"]\n\n1. e1e2')).toEqual({ kind: 'badFen', line: 2, text: 'not a position' });
    // Two White Marshals: it reads as a FEN, but no game can get there.
    expect(parseGameRecord('[FEN "4m4/9/9/9/9/9/9/9/3MM4 w - beginner p w"]')).toMatchObject({ kind: 'badFen', line: 1 });
  });

  it('writes results as the reader expects them', () => {
    expect(recordResult({ winner: 'white', reason: 'mate' })).toBe('1-0');
    expect(recordResult({ winner: 'black', reason: 'resign' })).toBe('0-1');
    expect(recordResult({ winner: null, reason: 'agreement' })).toBe('½-½');
    expect(recordResult(null, true)).toBe('*');
    expect(recordResult(null)).toBe('?');
  });

  it('reads back a record that starts in the middle of a draft', () => {
    const start = parseFen('9/9/9/9/9/9/9/9/M8 b GL2J2S3N2R2Y2F4PC2AKTmgl2j2s3n2r2y2f4pc2akt advanced d w');
    const moves = playFrom(start, 5);
    const text = formatGameRecord({ start, moves, result: '?', tags: [['Mode', 'advanced']] });
    const record = parseGameRecord(text) as GameRecord;
    expect(record.start).toBe(toFen(start));
    expect(record.moves.map(moveToString)).toEqual(moves.map(moveToString));
  });
});
