// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Game, initialPosition, moveToString, parseFen, parseMove, parseSquare, phaseProblems, pieceLimits, positionProblems, toFen } from '../src/index.ts';
import { build } from './helpers.ts';

const sq = (name: string) => parseSquare(name)!;

describe('position problems (board editor)', () => {
  it('accepts the fixed starting positions and a sparse position', () => {
    expect(positionProblems(initialPosition('intro'))).toEqual([]);
    expect(positionProblems(initialPosition('beginner'))).toEqual([]);
    expect(positionProblems(build({ e5: 'P', e6: 'p' }))).toEqual([]);
  });

  it('knows how many pieces each mode has', () => {
    expect(pieceLimits('advanced')).toMatchObject({ marshal: 1, soldier: 4, lancer: 3, archer: 2 });
    // Intro: three soldiers on the board and one in hand; no archers at all.
    expect(pieceLimits('intro')).toMatchObject({ soldier: 4, lancer: 3, archer: 0, spy: 2 });
  });

  it('needs exactly one Marshal per side, on the board', () => {
    expect(positionProblems(build({ a1: 'P', b1: 'M', c1: 'M' }))).toContainEqual({ kind: 'marshalCount', color: 'white', count: 2 });
    expect(positionProblems(build({ i9: 'p' }, { hands: { black: { marshal: 1 } } }))).toEqual(
      expect.arrayContaining([
        { kind: 'marshalCount', color: 'black', count: 0 },
        { kind: 'marshalInHand', color: 'black' },
      ]),
    );
  });

  it('keeps piece counts, tower heights and the Marshal on top within the rules', () => {
    expect(positionProblems(build({ a2: 'P', b2: 'P', c2: 'P', d2: 'P', e2: 'P' }))).toContainEqual({
      kind: 'tooMany',
      color: 'white',
      role: 'soldier',
      count: 5,
      max: 4,
    });
    expect(positionProblems(build({ e5: 'PPF' }, { mode: 'intermediate' }))).toContainEqual({ kind: 'tooHigh', square: sq('e5'), height: 3, max: 2 });
    expect(positionProblems(build({ e5: 'PPF' }))).toEqual([]);
    expect(positionProblems(build({ a1: 'MP' }))).toContainEqual({ kind: 'marshalCovered', square: sq('a1') });
    expect(positionProblems(build({ a1: 'PM' }, { mode: 'intro' }))).toContainEqual({ kind: 'marshalStacked', square: sq('a1') });
    expect(positionProblems(build({ a1: 'PM' }))).toEqual([]);
  });

  it('refuses a position where the side that just moved left its Marshal attacked', () => {
    // White to move with a soldier next to the Black Marshal: Black's last move would have been illegal.
    expect(positionProblems(build({ i8: 'P' }, { turn: 'white' }))).toContainEqual({ kind: 'waitingInCheck', color: 'black' });
    expect(positionProblems(build({ i8: 'P' }, { turn: 'black' }))).toEqual([]);
  });

  it('accepts a Marshal attacked in the first position after the draft, which does not check it (rules 9)', () => {
    const game = new Game(initialPosition('advanced'));
    for (const text of ['M*a1', 'M*e9', 'G*e1', 'done']) game.play(parseMove(text)!);
    const { position } = game;
    expect(position).toMatchObject({ phase: 'play', turn: 'white' });
    expect(game.legalMoves().map(moveToString)).toContain('e1e9x');
    expect(positionProblems(position)).toEqual([]);
    // Once a piece has left its territory, or was taken, moves were made: the last one cannot have left it attacked.
    const refused = [{ kind: 'waitingInCheck', color: 'black' }];
    expect(positionProblems(parseFen(toFen(position).replace('4m4/9/9/9/9/9/9/9/M3G4', '4m4/9/9/9/9/4G4/9/9/M8')))).toEqual(refused);
    expect(positionProblems({ ...position, hands: { ...position.hands, black: { ...position.hands.black, spy: 0 } } })).toEqual(refused);
    // The modes that start from a fixed setup have no draft to come from.
    expect(positionProblems(build({ e1: 'M', e9: 'm', e2: 'G' }, { mode: 'intro' }))).toContainEqual(refused[0]);
  });
});

describe('position problems in each phase (study start positions)', () => {
  const draft = (towers: Record<string, string>) => ({
    ...build(towers, { hands: { white: { spy: 1 }, black: { spy: 1 } } }),
    phase: 'draft' as const,
    draftDone: { white: false, black: false },
  });

  it('lets the draft have its Marshals in hand or not placed yet, and attacked', () => {
    const start = initialPosition('advanced');
    expect(positionProblems(start).map((problem) => problem.kind)).toContain('marshalInHand');
    expect(phaseProblems(start)).toEqual([]);
    // A Marshal attacked during the draft means nothing: nothing can be captured until play starts. A General in White's
    // territory reaches the Black Marshal down the empty file.
    const attacked = draft({ i3: 'G' });
    expect(positionProblems({ ...attacked, phase: 'play' })).toContainEqual({ kind: 'waitingInCheck', color: 'black' });
    expect(phaseProblems(attacked)).toEqual([]);
  });

  it('still refuses in the draft what no draft can reach', () => {
    expect(phaseProblems(draft({ a1: 'M', b1: 'M' }))).toContainEqual({ kind: 'marshalCount', color: 'white', count: 2 });
    expect(phaseProblems(draft({ a1: 'MP' }))).toContainEqual({ kind: 'marshalCovered', square: sq('a1') });
    expect(phaseProblems(draft({ a2: 'P', b2: 'P', c2: 'P', d2: 'P', e2: 'P' }))).toContainEqual({
      kind: 'tooMany',
      color: 'white',
      role: 'soldier',
      count: 5,
      max: 4,
    });
  });

  it('checks a play position exactly as the board editor does', () => {
    const play = build({ i8: 'P' }, { turn: 'white' });
    expect(phaseProblems(play)).toEqual(positionProblems(play));
  });

  it('refuses declarations of done that no draft can reach (rules 7.1)', () => {
    // White declared done, yet it is White's turn while Black still drafts: a player who declared never places again.
    const doneToMove = parseFen('4m4/9/9/9/9/9/9/9/4M4 w Pp advanced dw w');
    expect(phaseProblems(doneToMove)).toEqual([{ kind: 'doneToMove', color: 'white' }]);
    expect(positionProblems(doneToMove)).toContainEqual({ kind: 'doneToMove', color: 'white' });
    // The second player's done ends the rulebook draft at once; the free draft ends once both have declared.
    expect(phaseProblems(parseFen('4m4/9/9/9/9/9/9/9/4M4 w Pp advanced db w'))).toEqual([{ kind: 'draftOver' }]);
    expect(phaseProblems(parseFen('4m4/9/9/9/9/9/9/9/4M4 b Pp advanced dwb+ w'))).toEqual([{ kind: 'draftOver' }]);
    // A player declares only after placing the Marshal.
    expect(phaseProblems(parseFen('4m4/9/9/9/9/9/9/9/9 b MPp advanced dw w'))).toEqual([{ kind: 'doneWithMarshalInHand', color: 'white' }]);
  });

  it("refuses a draft with a piece outside its side's starting territory (rules 7.1)", () => {
    // White's Soldier on row 5: the draft places only in the first three rows of each side, and nothing moves.
    expect(phaseProblems(parseFen('4m4/9/9/9/P8/9/9/9/4M4 w Pp advanced d w'))).toEqual([{ kind: 'outsideDraftZone', square: sq('a5') }]);
    // A Black piece in White's rows, under a White one, is outside Black's territory too.
    expect(phaseProblems(parseFen('4m4/9/9/9/9/9/(pP)8/9/4M4 w Pp advanced d w'))).toContainEqual({ kind: 'outsideDraftZone', square: sq('a3') });
    // The same Soldier on row 3 is where a draft can put it.
    expect(phaseProblems(parseFen('4m4/9/9/9/9/9/P8/9/4M4 w Pp advanced d w'))).toEqual([]);
    // In play the pieces have moved, so anywhere is fine.
    expect(phaseProblems(parseFen('4m4/9/9/9/P8/9/9/9/4M4 w Pp advanced p w'))).toEqual([]);
  });

  it('accepts every declaration of done a real draft makes', () => {
    for (const freeDraft of [false, true]) {
      const game = new Game(initialPosition('advanced', 'white', { freeDraft }));
      // White declares first, Black keeps placing, then declares; in the free draft White's done does not end it either.
      for (const text of ['M*e1', 'M*e9', 'done', 'P*e7', 'P*d7', 'done']) {
        game.play(parseMove(text)!);
        if (game.position.phase === 'draft') expect(phaseProblems(game.position), text).toEqual([]);
      }
      expect(game.position.phase).toBe('play');
    }
  });

  it('refuses a draft without its Marshals, already placed out, or in a mode without one (rules 7.1)', () => {
    const kinds = (fen: string) => phaseProblems(parseFen(fen)).map((problem) => problem.kind);
    // No Marshal on the board nor in hand.
    expect(kinds('9/9/9/9/9/9/9/9/9 w GLgl advanced d w')).toEqual(['marshalCount', 'marshalCount']);
    // A full draft with nothing left to place, still waiting for a placement.
    expect(kinds('4m4/9/9/9/9/9/9/9/4M4 w - advanced d* w')).toEqual(['draftOver']);
    expect(kinds('9/9/9/9/9/9/9/9/9 w - advanced d* w')).toContain('draftOver');
    // The simpler modes start from their setup.
    expect(kinds('9/9/9/9/9/9/9/9/9 w - intro d w')).toContain('draftOver');
    // The Marshal is the first piece of each side.
    expect(kinds('4m4/9/9/9/9/9/P8/9/9 w Mp advanced d w')).toEqual(['marshalInHand']);
    // A side with an empty hand is done: it is not its turn while the other one still places.
    expect(kinds('4m4/9/9/9/9/9/9/9/4M4 w p advanced d w')).toEqual(['doneToMove']);
    expect(kinds('4m4/9/9/9/9/9/9/9/4M4 b p advanced d w')).toEqual([]);
  });
});
