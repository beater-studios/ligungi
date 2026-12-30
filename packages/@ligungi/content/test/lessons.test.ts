// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mateDistance, solvesMate } from '@ligungi/bot';
import { applyMove, isMarshalAttacked, legalMoves, moveToString, parseFen, parseMove, positionProblems, toFen } from '@ligungi/engine';
import {
  LESSON_EXERCISES,
  LESSON_STAGES,
  lessonDone,
  lessonStars,
  lessonStuck,
  lessonTrapMissed,
  playLesson,
  startLesson,
  type LessonExercise,
} from '../src/index.ts';
import { describe, expect, it } from 'vitest';

/** Fewest moves that reach a non-mate goal, by breadth-first search over the player's moves (the opponent stays still). */
const shortest = (exercise: LessonExercise, limit: number): number | null => {
  const start = startLesson(exercise);
  const player = start.position.turn;
  let frontier = [start];
  const seen = new Set<string>();
  for (let depth = 0; depth <= limit; depth++) {
    if (frontier.some((state) => lessonDone(exercise, state, player))) return depth;
    const next = [];
    for (const state of frontier) {
      for (const move of legalMoves(state.position)) {
        const after = playLesson(exercise, state, move);
        const key = `${toFen(after.position)}|${[...after.collected].sort().join()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(after);
      }
    }
    frontier = next;
  }
  return null;
};

describe('lessons', () => {
  it('has unique exercises in every stage', () => {
    expect(new Set(LESSON_EXERCISES.map((exercise) => exercise.id)).size).toBe(LESSON_EXERCISES.length);
    for (const stage of LESSON_STAGES) expect(stage.exercises.length).toBeGreaterThan(0);
  });

  it('gives each exercise a goal reachable in exactly its par', () => {
    for (const exercise of LESSON_EXERCISES) {
      const position = parseFen(exercise.fen);
      if (exercise.goal.kind === 'mate') {
        expect(positionProblems(position), exercise.id).toEqual([]);
        expect(mateDistance(position, exercise.goal.moves), exercise.id).toBe(exercise.goal.moves);
        expect(exercise.par, exercise.id).toBe(exercise.goal.moves);
      } else {
        expect(shortest(exercise, exercise.par + 1), exercise.id).toBe(exercise.par);
      }
    }
    // Solves every exercise by search, which takes several seconds on a slower machine (as in CI, under coverage).
  }, 60_000);

  it('blocks the Archer on the side of the tall tower in the exercise about its arrow', () => {
    const start = parseFen(LESSON_EXERCISES.find((exercise) => exercise.id === 'jumpers-arrow')!.fen);
    expect(legalMoves(start).map(moveToString).sort()).toEqual(['e1e3', 'e1f3']);
  });

  // Mate exercises follow the tsume convention, but a move that leaves the defender no move at all wins at once, so the
  // exercise takes it too: mate-corner has two such moves that attack nothing.
  it('accepts in a mate exercise any move that leaves the defender no move, attacking the Marshal or not', () => {
    const exercise = LESSON_EXERCISES.find((candidate) => candidate.id === 'mate-corner')!;
    const start = parseFen(exercise.fen);
    for (const text of ['e6f5', 'h6h7']) {
      const next = applyMove(
        start,
        legalMoves(start).find((move) => moveToString(move) === text)!,
      );
      expect(isMarshalAttacked(next, next.turn), text).toBe(false);
      expect(legalMoves(next), text).toEqual([]);
      expect(solvesMate(start, next, 1), text).toBe(true);
    }
  });

  // An escape exercise is done after any move, which is only right if every move offered gets the Marshal out of attack.
  it('offers only moves that get the Marshal out of attack in escape exercises', () => {
    const escapes = LESSON_EXERCISES.filter((exercise) => exercise.goal.kind === 'escape');
    expect(escapes.length).toBeGreaterThan(0);
    for (const exercise of escapes) {
      const start = parseFen(exercise.fen);
      expect(isMarshalAttacked(start, start.turn), exercise.id).toBe(true);
      for (const move of legalMoves(start)) {
        expect(isMarshalAttacked({ ...applyMove(start, move), turn: start.turn }, start.turn), `${exercise.id} ${moveToString(move)}`).toBe(false);
      }
    }
  });

  // A trap ends with the draft, which ends when the second player's hand runs out: every piece in hand has to be placed
  // and the opponent has to have declared done already.
  it('sets up trap exercises as the second player placing the last pieces of the draft', () => {
    const traps = LESSON_EXERCISES.filter((exercise) => exercise.goal.kind === 'trap');
    expect(traps.length).toBeGreaterThan(0);
    for (const exercise of traps) {
      const start = parseFen(exercise.fen);
      expect(start.phase, exercise.id).toBe('draft');
      expect(start.turn, exercise.id).toBe(start.firstPlayer === 'white' ? 'black' : 'white');
      expect(start.draftDone[start.firstPlayer], exercise.id).toBe(true);
      expect(
        Object.values(start.hands[start.turn]).reduce((sum, count) => sum + count, 0),
        exercise.id,
      ).toBe(exercise.par);
      expect(lessonTrapMissed(exercise, startLesson(exercise)), exercise.id).toBeNull();
    }
  });

  it('misses a trap when the draft ends with the opponent still able to move', () => {
    const exercise = LESSON_EXERCISES.find((candidate) => candidate.id === 'front-behind')!;
    const play = (moves: string[]) => moves.reduce((state, text) => playLesson(exercise, state, parseMove(text)!), startLesson(exercise));
    const plain = play(['G*e7', 'L*a7']);
    expect(lessonTrapMissed(exercise, plain)).toBe(true);
    expect(lessonDone(exercise, plain, 'black')).toBe(false);
    const stacked = play(['G*e8', 'L*a7']);
    expect(lessonTrapMissed(exercise, stacked)).toBe(false);
    expect(lessonDone(exercise, stacked, 'black')).toBe(true);
  });

  it('scores stars by moves over par, and by mistakes in mates', () => {
    const targets = LESSON_EXERCISES.find((exercise) => exercise.id === 'pieces-general')!;
    expect([3, 4, 5, 6].map((moves) => lessonStars(targets, moves, 0))).toEqual([3, 2, 2, 1]);
    const mate = LESSON_EXERCISES.find((exercise) => exercise.goal.kind === 'mate')!;
    expect([0, 1, 2, 5].map((mistakes) => lessonStars(mate, 1, mistakes))).toEqual([3, 2, 1, 1]);
  });

  describe('an exercise out of reach', () => {
    const play = (id: string, moves: string[]) => {
      const exercise = LESSON_EXERCISES.find((candidate) => candidate.id === id)!;
      const state = moves.reduce((current, text) => playLesson(exercise, current, parseMove(text)!), startLesson(exercise));
      return lessonStuck(exercise, state);
    };

    it('is told once the only piece that could do it is gone', () => {
      // The Soldier in hand has to land on e3; the ones on the board only go up and down their columns.
      expect(play('hand-drop', ['P*d3'])).toBe(true);
      expect(play('hand-drop', ['a3a4'])).toBe(false);
      // In the draft nothing moves: three towers need the three Soldiers in hand.
      expect(play('strategy-towering', ['P*d3'])).toBe(false);
      expect(play('strategy-towering', ['P*d3', 'P*a1'])).toBe(true);
      // One piece too many was in hand for these two towers.
      expect(play('strategy-step', ['P*a1'])).toBe(false);
      expect(play('strategy-step', ['P*a1', 'P*b1'])).toBe(true);
      // The betrayal swaps the enemy Soldier for the one in hand.
      expect(play('betrayal-move', ['P*a1'])).toBe(true);
      expect(play('betrayal-move', ['d2e3x'])).toBe(true);
      expect(play('betrayal-move', ['d2e3='])).toBe(false);
    });

    it('is never told at the start, nor once done, nor for the goals that end on their own', () => {
      for (const exercise of LESSON_EXERCISES) expect(lessonStuck(exercise, startLesson(exercise)), exercise.id).toBe(false);
      expect(play('hand-drop', ['P*e3'])).toBe(false);
      expect(play('betrayal-move', ['d2e3=^1'])).toBe(false);
    });
  });
});
