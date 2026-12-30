// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOARD_SIZE, squareAt } from './board.ts';
import { emptyBoard, emptyHand } from './position.ts';
import { ROLE_INFO, roleFromLetter } from './roles.ts';
import { COLORS, MODES, ROLES, type AfterDraft, type Color, type Mode, type Piece, type Position, type Role, type Tower } from './types.ts';

/** The letter that ends the phase for who moves first after the draft (see the format below). */
const AFTER_LETTER: Readonly<Record<AfterDraft, string>> = { first: '', second: 's', finishedFirst: 'f', finishedLast: 'l' };
const AFTER_FROM_LETTER: Readonly<Record<string, AfterDraft>> = { s: 'second', f: 'finishedFirst', l: 'finishedLast' };

/**
 * Position string: `<board> <turn> <hands> <mode> <phase> <first>`.
 *
 * - board: ranks from 9 (Black's back rank) to 1, separated by `/`, files a..i. Digits count empty
 *   squares, a letter is a single piece (uppercase White, lowercase Black) and a tower of two or
 *   more is written bottom to top inside parentheses, e.g. `(pA)`.
 * - turn: `w` or `b`.
 * - hands: counts before letters, White uppercase then Black lowercase, e.g. `2J2NP2j2np`, or `-`.
 * - mode: `intro`, `beginner`, `intermediate` or `advanced`.
 * - phase: `p` (play), or `d` (draft) followed by the colors that declared done, e.g. `dw`. A
 *   trailing `+` marks the free draft option, e.g. `d+` (see `Position.freeDraft`), and a trailing `!` the option of
 *   declaring done with the last placement, e.g. `d!` or `d+!` (see `Position.doneWithLast`). A `*` between the
 *   two marks the full draft (`d*`, see `Position.fullDraft`), and a last letter who moves first after the draft
 *   when it is not the first player: `s` the second player, `f` whoever finished first, `l` whoever finished last
 *   (see `Position.afterDraft`), e.g. `d*s` or `p+f`. A `^` before that letter marks partial betrayal (`p^`,
 *   `d+^s`, see `Position.partialBetrayal`).
 * - first: `w` or `b`, the first player of the game.
 */
export const INITIAL_DRAFT_FEN = '9/9/9/9/9/9/9/9/9 w MGL2J2S3N2R2Y2F4PC2AKTmgl2j2s3n2r2y2f4pc2akt advanced d w';

const pieceLetter = (piece: Piece): string => {
  const letter = ROLE_INFO[piece.role].letter;
  return piece.color === 'white' ? letter : letter.toLowerCase();
};

const towerText = (tower: Tower): string => {
  const letters = tower.map(pieceLetter).join('');
  return tower.length > 1 ? `(${letters})` : letters;
};

export const toFen = (position: Position): string => {
  const ranks: string[] = [];
  for (let rank = BOARD_SIZE - 1; rank >= 0; rank--) {
    let text = '';
    let empty = 0;
    for (let file = 0; file < BOARD_SIZE; file++) {
      const tower = position.board[squareAt(file, rank)]!;
      if (tower.length === 0) {
        empty++;
        continue;
      }
      if (empty) text += String(empty);
      empty = 0;
      text += towerText(tower);
    }
    if (empty) text += String(empty);
    ranks.push(text);
  }
  let hands = '';
  for (const color of COLORS) {
    for (const role of ROLES) {
      const count = position.hands[color][role];
      if (count === 0) continue;
      hands += (count > 1 ? String(count) : '') + pieceLetter({ role, color });
    }
  }
  const phase = position.phase === 'play' ? 'p' : `d${position.draftDone.white ? 'w' : ''}${position.draftDone.black ? 'b' : ''}`;
  const phaseText = `${phase}${position.freeDraft ? '+' : ''}${position.fullDraft ? '*' : ''}${position.doneWithLast ? '!' : ''}${position.partialBetrayal ? '^' : ''}${AFTER_LETTER[position.afterDraft]}`;
  const letter = (color: Color) => (color === 'white' ? 'w' : 'b');
  return [ranks.join('/'), letter(position.turn), hands || '-', position.mode, phaseText, letter(position.firstPlayer)].join(' ');
};

const parsePiece = (letter: string): Piece | undefined => {
  // Only ASCII letters: a few others, as the long s, become one in upper case.
  const role = /^[A-Za-z]$/.test(letter) ? roleFromLetter(letter) : undefined;
  if (!role) return undefined;
  return { role, color: letter === letter.toUpperCase() ? 'white' : 'black' };
};

export class FenError extends Error {}

/** The most of one piece a hand can be written with: two digits. */
const HAND_COUNT_MAX = 99;

export const parseFen = (fen: string): Position => {
  const [boardText, turnText, handText, modeText, phaseText, firstText, ...rest] = fen.trim().split(/\s+/);
  if (!boardText || !turnText || !handText || !modeText || !phaseText || !firstText || rest.length > 0) {
    throw new FenError('Expected 6 fields');
  }
  if (firstText !== 'w' && firstText !== 'b') throw new FenError('Bad first player');
  const rankTexts = boardText.split('/');
  if (rankTexts.length !== BOARD_SIZE) throw new FenError('Expected 9 ranks');
  const board = emptyBoard();
  rankTexts.forEach((text, index) => {
    const rank = BOARD_SIZE - 1 - index;
    let file = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text[i]!;
      if (/[1-9]/.test(char)) {
        file += Number(char);
        continue;
      }
      let letters = char;
      if (char === '(') {
        const end = text.indexOf(')', i);
        // Parentheses hold a tower: two pieces or more, and closed.
        if (end < i + 3) throw new FenError(`Bad rank ${text}`);
        letters = text.slice(i + 1, end);
        i = end;
      }
      const tower = [...letters].map((letter) => {
        const piece = parsePiece(letter);
        if (!piece) throw new FenError(`Unknown piece ${letter}`);
        return piece;
      });
      if (file >= BOARD_SIZE) throw new FenError(`Bad rank ${text}`);
      board[squareAt(file, rank)] = tower;
      file++;
    }
    if (file !== BOARD_SIZE) throw new FenError(`Bad rank ${text}`);
  });

  if (turnText !== 'w' && turnText !== 'b') throw new FenError('Bad turn');
  const hands: Record<Color, Record<Role, number>> = { white: emptyHand(), black: emptyHand() };
  if (handText !== '-') {
    // Counts are bounded so a long run of digits cannot make the match quadratic.
    if (!/^(?:\d{0,2}[A-Za-z])+$/.test(handText)) throw new FenError('Bad hand');
    for (const [, count, letter] of handText.matchAll(/(\d{0,2})([A-Za-z])/g)) {
      const piece = parsePiece(letter!);
      if (!piece) throw new FenError(`Unknown piece ${letter}`);
      const total = hands[piece.color][piece.role] + (count ? Number(count) : 1);
      if (total > HAND_COUNT_MAX) throw new FenError('Bad hand');
      hands[piece.color][piece.role] = total;
    }
  }
  if (!(MODES as readonly string[]).includes(modeText)) throw new FenError('Bad mode');
  const flags = /^(p|dw?b?)(\+?)(\*?)(!?)(\^?)([sfl]?)$/.exec(phaseText);
  if (!flags) throw new FenError('Bad phase');
  const play = phaseText.startsWith('p');

  return {
    mode: modeText as Mode,
    phase: play ? 'play' : 'draft',
    board,
    hands,
    turn: turnText === 'w' ? 'white' : 'black',
    firstPlayer: firstText === 'w' ? 'white' : 'black',
    freeDraft: flags[2] === '+',
    doneWithLast: flags[4] === '!',
    fullDraft: flags[3] === '*',
    partialBetrayal: flags[5] === '^',
    afterDraft: AFTER_FROM_LETTER[flags[6]!] ?? 'first',
    draftDone: play ? { white: true, black: true } : { white: phaseText.includes('w'), black: phaseText.includes('b') },
  };
};

/** Board, hands and side to move: the identity used for repetition. */
export const repetitionKey = (position: Position): string => toFen(position).split(' ').slice(0, 3).join(' ');

/**
 * A position written by hand: pieces by square in machine notation, a tower written bottom to top (`{ e3: 'Ps' }` is a
 * White Soldier under a Black Samurai), White to move and the full game's rules unless said otherwise.
 */
export const fenFromTowers = (
  pieces: Readonly<Record<string, string>>,
  { hands = '-', mode = 'advanced', phase = 'p', first = 'w' }: { hands?: string; mode?: Mode; phase?: string; first?: 'w' | 'b' } = {},
): string => {
  const ranks: string[] = [];
  for (let rank = 9; rank >= 1; rank--) {
    let text = '';
    let empty = 0;
    for (const file of 'abcdefghi') {
      const tower = pieces[`${file}${rank}`];
      if (!tower) {
        empty++;
        continue;
      }
      if (empty) text += String(empty);
      empty = 0;
      text += tower.length > 1 ? `(${tower})` : tower;
    }
    ranks.push(empty ? text + String(empty) : text);
  }
  return `${ranks.join('/')} w ${hands} ${mode} ${phase} ${first}`;
};
