// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  applyMove,
  fenFromTowers,
  findMarshal,
  handSize,
  hasLegalMove,
  legalSuccessors,
  opposite,
  parseFen,
  parseSquare,
  repetitionKey,
  squareName,
  topOf,
  type Color,
  type Mode,
  type Move,
  type Position,
} from '@ligungi/engine';

/**
 * What an exercise asks. `targets`: end moves on every starred square (moving, stacking, capturing or dropping
 * there). `escape`: get the Marshal out of attack. `betray`: turn the enemy pieces of a tower with the Tactician.
 * `mate`: mate in that many moves against the computer's best defense. `placeMarshal` and `finishDraft`: the draft.
 * `build`: own towers at least that tall on those squares. `trap`: end the draft (by placing the last piece in hand) with
 * the opponent, who moves first, left without a move. In every goal but `mate` the opponent does not move, so the player
 * keeps the turn.
 */
export type LessonGoal =
  | { readonly kind: 'targets'; readonly squares: readonly string[] }
  | { readonly kind: 'escape' }
  | { readonly kind: 'betray'; readonly square: string }
  | { readonly kind: 'mate'; readonly moves: number }
  | { readonly kind: 'placeMarshal' }
  | { readonly kind: 'finishDraft' }
  | { readonly kind: 'build'; readonly towers: Readonly<Record<string, number>> }
  | { readonly kind: 'trap' };

export interface LessonExercise {
  readonly id: string;
  readonly fen: string;
  readonly goal: LessonGoal;
  /** The fewest moves that reach the goal: done in that many, the exercise earns three stars. */
  readonly par: number;
}

export const LESSON_STAGE_IDS = [
  'pieces',
  'towers',
  'hand',
  'jumpers',
  'betrayal',
  'marshal',
  'mate',
  'draft',
  'strategy',
  'mistakes',
  'front',
  'problems',
] as const;
export type LessonStageId = (typeof LESSON_STAGE_IDS)[number];

export interface LessonStage {
  readonly id: LessonStageId;
  readonly exercises: readonly LessonExercise[];
}

export const LESSON_STARS_MAX = 3;

const targets = (...squares: string[]): LessonGoal => ({ kind: 'targets', squares });

export const LESSON_STAGES: readonly LessonStage[] = [
  {
    id: 'pieces',
    exercises: [
      { id: 'pieces-marshal', fen: fenFromTowers({ e2: 'M' }), goal: targets('e3', 'f4', 'e5'), par: 3 },
      { id: 'pieces-general', fen: fenFromTowers({ e2: 'G' }), goal: targets('e8', 'a8', 'b7'), par: 3 },
      { id: 'pieces-lieutenant', fen: fenFromTowers({ e2: 'L' }), goal: targets('a6', 'b6', 'd8'), par: 3 },
      { id: 'pieces-major', fen: fenFromTowers({ e2: 'J' }), goal: targets('f3', 'g3', 'g4'), par: 3 },
      { id: 'pieces-samurai', fen: fenFromTowers({ e2: 'S' }), goal: targets('d3', 'd4', 'e5'), par: 3 },
      { id: 'pieces-lancer', fen: fenFromTowers({ e2: 'N' }), goal: targets('e4', 'f5', 'f7'), par: 3 },
      { id: 'pieces-knight', fen: fenFromTowers({ e2: 'R' }), goal: targets('e4', 'f4', 'f6'), par: 3 },
      { id: 'pieces-ninja', fen: fenFromTowers({ e2: 'Y' }), goal: targets('g4', 'e6', 'c4'), par: 3 },
      { id: 'pieces-fortress', fen: fenFromTowers({ e2: 'F' }), goal: targets('e3', 'f3', 'e2'), par: 3 },
      { id: 'pieces-soldier', fen: fenFromTowers({ e2: 'P', e5: 'p' }), goal: targets('e5'), par: 3 },
      { id: 'pieces-tactician', fen: fenFromTowers({ e2: 'T' }), goal: targets('f3', 'g4', 'g3'), par: 3 },
    ],
  },
  {
    id: 'towers',
    exercises: [
      { id: 'towers-stack', fen: fenFromTowers({ e2: 'S', e3: 'P' }), goal: targets('e3'), par: 1 },
      { id: 'towers-reach', fen: fenFromTowers({ e2: 'PS' }), goal: targets('e4'), par: 1 },
      { id: 'towers-reach-three', fen: fenFromTowers({ e2: 'PPS' }), goal: targets('e5'), par: 1 },
      { id: 'towers-taller', fen: fenFromTowers({ d2: 'S', d3: 'P', e4: 'pp' }), goal: targets('e4'), par: 2 },
    ],
  },
  {
    id: 'hand',
    exercises: [
      { id: 'hand-drop', fen: fenFromTowers({ a3: 'P' }, { hands: 'P' }), goal: targets('e3'), par: 1 },
      { id: 'hand-zone', fen: fenFromTowers({ a2: 'P' }, { hands: 'N' }), goal: targets('e4'), par: 2 },
      { id: 'hand-stack', fen: fenFromTowers({ e3: 'P' }, { hands: 'S' }), goal: targets('e3'), par: 1 },
      { id: 'hand-attack', fen: fenFromTowers({ a4: 'P', f5: 'p' }, { hands: 'S' }), goal: targets('f5'), par: 2 },
    ],
  },
  {
    id: 'jumpers',
    exercises: [
      { id: 'jumpers-cannon', fen: fenFromTowers({ e1: 'C', e2: 'P', e3: 'p' }), goal: targets('e4'), par: 1 },
      { id: 'jumpers-musketeer', fen: fenFromTowers({ e1: 'K', e2: 'p' }), goal: targets('e3', 'd2'), par: 2 },
      { id: 'jumpers-archer', fen: fenFromTowers({ e1: 'A', d2: 'p', e2: 'p', f2: 'p' }), goal: targets('d3', 'e5'), par: 2 },
      { id: 'jumpers-tall', fen: fenFromTowers({ e1: 'C', d1: 'P', d2: 'pp' }), goal: targets('d5'), par: 2 },
      { id: 'jumpers-arrow', fen: fenFromTowers({ e1: 'A', e2: 'p', d2: 'pp', d4: 'p' }), goal: targets('d5'), par: 2 },
    ],
  },
  {
    id: 'betrayal',
    exercises: [
      { id: 'betrayal-move', fen: fenFromTowers({ d2: 'T', e3: 'p' }, { hands: 'P' }), goal: { kind: 'betray', square: 'e3' }, par: 1 },
      { id: 'betrayal-drop', fen: fenFromTowers({ e3: 'pP' }, { hands: 'TP' }), goal: { kind: 'betray', square: 'e3' }, par: 1 },
      { id: 'betrayal-tower', fen: fenFromTowers({ d2: 'PT', e3: 'ps' }, { hands: 'PS' }), goal: { kind: 'betray', square: 'e3' }, par: 1 },
    ],
  },
  {
    id: 'marshal',
    exercises: [
      { id: 'marshal-escape', fen: fenFromTowers({ e2: 'M', e6: 'g' }), goal: { kind: 'escape' }, par: 1 },
      { id: 'marshal-capture', fen: fenFromTowers({ e2: 'M', d3: 'S', e4: 'n' }), goal: targets('e4'), par: 1 },
      { id: 'marshal-block', fen: fenFromTowers({ e1: 'M', e7: 'g', a3: 'P' }, { hands: 'F' }), goal: targets('e3'), par: 1 },
    ],
  },
  {
    id: 'mate',
    exercises: [
      { id: 'mate-general', fen: '4m4/9/1G2L4/9/9/9/9/9/4M4 w - advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'mate-archer', fen: '5m3/9/9/5A1G1/9/9/9/9/4M4 w - advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'mate-corner', fen: '8m/9/9/4L2G1/9/9/9/9/4M4 w - advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'mate-two-cannon', fen: '4m4/G6C1/9/4N4/9/9/9/9/4M4 w - advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      { id: 'mate-two-archer', fen: '9/4m4/9/9/1GN1A4/9/9/9/4M4 w - advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
    ],
  },
  {
    id: 'draft',
    exercises: [
      { id: 'draft-marshal', fen: '9/9/9/9/9/9/9/9/9 w MGL2J2S3N2R2Y2F4PC2AKTmgl2j2s3n2r2y2f4pc2akt advanced d w', goal: { kind: 'placeMarshal' }, par: 1 },
      { id: 'draft-place', fen: fenFromTowers({ e1: 'M' }, { hands: 'GL2J2S3N2R2Y2F4PC2AKT', phase: 'd' }), goal: targets('d2', 'f2'), par: 2 },
      { id: 'draft-done', fen: fenFromTowers({ e1: 'M', e9: 'm' }, { hands: 'G2S', phase: 'db', first: 'b' }), goal: { kind: 'finishDraft' }, par: 1 },
    ],
  },
  {
    // Draft strategy (docs/rules.md sections 4 and 5): a piece only captures or stacks on a tower no taller than its own
    // tier, and drops reach the rank of the most advanced own piece.
    id: 'strategy',
    exercises: [
      {
        id: 'strategy-towering',
        fen: fenFromTowers({ e1: 'M', d3: 'P', e3: 'P', f3: 'P' }, { hands: '3P', phase: 'd' }),
        goal: { kind: 'build', towers: { d3: 2, e3: 2, f3: 2 } },
        par: 3,
      },
      {
        id: 'strategy-step',
        fen: fenFromTowers({ e1: 'M', e2: 'PS' }, { hands: '3PG', phase: 'd' }),
        goal: { kind: 'build', towers: { e2: 3, e3: 2 } },
        par: 3,
      },
      { id: 'strategy-marshal-steps', fen: fenFromTowers({ f1: 'M', e1: 'P', d1: 'PP' }), goal: { kind: 'build', towers: { d1: 3 } }, par: 2 },
      { id: 'strategy-cannon-track', fen: fenFromTowers({ e1: 'PC', d1: 'P', f1: 'P', h1: 'M', e3: 'ppp', d5: 'p' }), goal: targets('d5'), par: 2 },
      { id: 'strategy-runner', fen: fenFromTowers({ e1: 'M', a3: 'PPR' }), goal: targets('a9'), par: 2 },
      { id: 'strategy-deep-drop', fen: fenFromTowers({ e1: 'M', b3: 'PPN' }, { hands: 'S' }), goal: targets('f6'), par: 2 },
      { id: 'strategy-stop', fen: fenFromTowers({ e1: 'M', a4: 'P', a6: 'pp' }, { hands: 'P' }), goal: targets('a6'), par: 2 },
    ],
  },
  {
    // Mistakes seen in games played on ligungi, with ideas from players' studies (credited in the stage's intro); the
    // mates are positions of those games.
    id: 'mistakes',
    exercises: [
      { id: 'mistakes-tall-tower', fen: fenFromTowers({ e1: 'M', e3: 'PPN', e7: 'pps', e9: 'm' }), goal: targets('e7'), par: 1 },
      {
        id: 'mistakes-block-stack',
        fen: fenFromTowers({ e1: 'M', e4: 'P', e5: 'n', e9: 'm' }, { hands: 'P' }),
        goal: { kind: 'build', towers: { e4: 2 } },
        par: 1,
      },
      { id: 'mistakes-forward-marshal', fen: '9/6l2/9/1(tR)7/9/4(PPM)4/1F3P3/9/3m5 w - advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      {
        id: 'mistakes-drop-mate',
        fen: '2(rsn)t(pjm)p3/9/3(fc)p(fs)3/9/2p1r4/7l1/3n(kSg)4/4F1M2/4P4 b a advanced p w',
        goal: { kind: 'mate', moves: 1 },
        par: 1,
      },
    ],
  },
  {
    // From PurplePoison's study on placing the Marshal on the front rank (credited in the stage's intro): the first
    // exercise is the study's own net, the others are variations its author asked for.
    id: 'front',
    exercises: [
      {
        id: 'front-study',
        fen: '1(ssa)(rpa)m1j1j1/1(nn)(yy)n2r2/1(ffk)p(ppc)2t2/9/9/9/2M3S2/9/9 b GL2JS3N2R2Y2F4PC2AKTgl advanced dw w',
        goal: { kind: 'trap' },
        par: 2,
      },
      { id: 'front-center', fen: '7m1/4g4/l2(pp)1(ff)3/9/9/9/4M4/2S6/9 b GL2JS3N2R2Y2F4PC2AKTck advanced dw w', goal: { kind: 'trap' }, par: 2 },
      { id: 'front-edge', fen: '3m5/9/7(pp)1/9/9/9/8M/6S2/9 b GL2JS3N2R2Y2F4PC2AKTcg advanced dw w', goal: { kind: 'trap' }, par: 2 },
      { id: 'front-behind', fen: '7m1/4p4/3(ppc)1(ffk)3/9/9/9/4M4/4P4/9 b GL2J2S3N2R2Y2F3PC2AKTgl advanced dw w', goal: { kind: 'trap' }, par: 2 },
      { id: 'front-first-move', fen: '9/4g4/l1m(ppc)1(ffk)3/9/9/9/4M4/2(PPC)6/9 w GL2J2S3N2R2Y2F2P2AKT advanced p w', goal: targets('c7'), par: 1 },
    ],
  },
  {
    // Tenppo's "15 mate problems" study, used with the author's permission (credited in the stage's intro).
    id: 'problems',
    exercises: [
      { id: 'problems-1', fen: '4m4/4g4/9/9/9/9/9/4G4/4M4 w - advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'problems-2', fen: '8m/9/7N1/9/9/8p/9/7M1/9 w Y advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'problems-3', fen: '9/9/9/8m/7(PR)1/6M2/9/9/9 w N advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'problems-4', fen: '5(pm)f2/3P5/M5(pJ)2/2G6/9/9/9/9/9 w Y advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'problems-5', fen: '8(fLm)/6S2/2M4F1/5(pS)3/9/9/9/9/9 w Y advanced p w', goal: { kind: 'mate', moves: 1 }, par: 1 },
      { id: 'problems-6', fen: '4m3M/9/4(lg)4/9/9/8(PL)/9/9/9 w J advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      { id: 'problems-7', fen: '9/5g2m/7P1/9/6M2/9/9/9/9 w JA advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      { id: 'problems-8', fen: '9/5g2m/7A1/9/6M2/9/9/9/9 w J advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      { id: 'problems-9', fen: '9/3f(tm)4/9/1g3(PJG)3/3L5/6M2/9/9/9 w S advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      { id: 'problems-10', fen: '9/8(fRm)/9/9/5(Py)(PCL)2/9/6M2/9/9 w - advanced p w', goal: { kind: 'mate', moves: 2 }, par: 2 },
      { id: 'problems-11', fen: '6j1m/9/1G6f/3M5/9/9/9/9/9 w Y advanced p w', goal: { kind: 'mate', moves: 3 }, par: 3 },
      { id: 'problems-12', fen: '7m1/9/7S1/7P1/9/9/6G2/5M3/8p w j advanced p w', goal: { kind: 'mate', moves: 3 }, par: 3 },
      { id: 'problems-13', fen: '2(fl)1(fm)1G2/9/4(PY)4/9/5M3/9/9/9/9 w J advanced p w', goal: { kind: 'mate', moves: 3 }, par: 3 },
      { id: 'problems-14', fen: '9/MG2(fm)4/9/4Y4/4(PSJ)4/9/9/9/9 w - advanced p w', goal: { kind: 'mate', moves: 3 }, par: 3 },
      { id: 'problems-15', fen: '9/M6f(Sfm)/6(PJ)2/6l2/9/8(PR)/8y/9/9 w A advanced p w', goal: { kind: 'mate', moves: 3 }, par: 3 },
    ],
  },
];

export const LESSON_EXERCISES: readonly LessonExercise[] = LESSON_STAGES.flatMap((stage) => stage.exercises);

/** A lesson being played: the position, the starred squares reached so far and the moves made. */
export interface LessonState {
  readonly position: Position;
  readonly collected: readonly string[];
  readonly moves: number;
}

export const startLesson = (exercise: LessonExercise): LessonState => ({ position: parseFen(exercise.fen), collected: [], moves: 0 });

/**
 * The player's move. Outside mate exercises the opponent does not answer, so the turn comes straight back; in mate
 * exercises the page plays the defense. `next` is the position after the move, when the caller already has it.
 */
export const playLesson = (exercise: LessonExercise, state: LessonState, move: Move, next: Position = applyMove(state.position, move)): LessonState => {
  const player = state.position.turn;
  const position = exercise.goal.kind === 'mate' || next.turn === player ? next : { ...next, turn: player };
  const goal = exercise.goal;
  const square = move.kind === 'done' ? null : squareName(move.to);
  const collected =
    goal.kind === 'targets' && square && goal.squares.includes(square) && !state.collected.includes(square) ? [...state.collected, square] : state.collected;
  return { position, collected, moves: state.moves + 1 };
};

/** Whether a non-mate exercise reached its goal; mate exercises end when the defender has no move. */
export const lessonDone = (exercise: LessonExercise, state: LessonState, player: Color): boolean => {
  const goal = exercise.goal;
  switch (goal.kind) {
    case 'targets':
      return goal.squares.every((square) => state.collected.includes(square));
    case 'escape':
      return state.moves > 0;
    case 'betray': {
      const tower = state.position.board[parseSquare(goal.square)!]!;
      const top = topOf(tower);
      return top?.role === 'tactician' && top.color === player && tower.every((piece) => piece.color === player) && tower.length > 1;
    }
    case 'placeMarshal':
      return findMarshal(state.position, player) !== undefined;
    case 'finishDraft':
      return state.position.phase === 'play';
    case 'build':
      return lessonTargets(exercise, state).length === 0;
    case 'trap':
      return lessonTrapMissed(exercise, state) === false;
    case 'mate':
      return false;
  }
};

/**
 * Whether a trap exercise ended its draft with the opponent still able to move: the try is over and has to restart.
 * Null while the draft goes on or for other goals.
 */
export const lessonTrapMissed = (exercise: LessonExercise, state: LessonState): boolean | null => {
  if (exercise.goal.kind !== 'trap' || state.position.phase !== 'play') return null;
  const opponent = opposite(parseFen(exercise.fen).turn);
  return hasLegalMove({ ...state.position, turn: opponent });
};

/**
 * The squares still to reach, marked with a star: the starred squares not yet reached, or the squares whose own tower
 * is not yet as tall as asked. Empty for the other goals.
 */
export const lessonTargets = (exercise: LessonExercise, state: LessonState): string[] => {
  const goal = exercise.goal;
  if (goal.kind === 'targets') return goal.squares.filter((square) => !state.collected.includes(square));
  if (goal.kind !== 'build') return [];
  const player = parseFen(exercise.fen).turn;
  return Object.entries(goal.towers)
    .filter(([square, height]) => {
      const tower = state.position.board[parseSquare(square)!]!;
      return tower.length < height || topOf(tower)?.color !== player;
    })
    .map(([square]) => square);
};

/** Positions `lessonStuck` looks through before giving up: enough for a couple of pieces left on their own. */
const STUCK_SEARCH_MAX = 100;

/**
 * Whether no move of the player can reach the goal any more, as with the only piece in hand dropped on the wrong square:
 * the exercise has to restart. Only for the goals where the opponent never plays and there is no other way to fail; when
 * the search gives up, the exercise is taken as still possible.
 */
export const lessonStuck = (exercise: LessonExercise, state: LessonState): boolean => {
  const goal = exercise.goal;
  if (goal.kind !== 'targets' && goal.kind !== 'build' && goal.kind !== 'betray') return false;
  const player = state.position.turn;
  if (lessonDone(exercise, state, player)) return false;
  const { board, hands, phase } = state.position;
  if (goal.kind === 'betray') {
    // The enemy pieces never move and the hand never grows: each one there needs its match in hand from the start.
    const enemies = board[parseSquare(goal.square)!]!.filter((piece) => piece.color !== player);
    return enemies.length === 0 || enemies.some(({ role }) => enemies.filter((piece) => piece.role === role).length > hands[player][role]);
  }
  if (goal.kind === 'build' && phase === 'draft') {
    // Nothing moves in the draft: every level still missing takes a piece from the hand.
    const missing = Object.entries(goal.towers).map(([square, height]) => Math.max(0, height - board[parseSquare(square)!]!.length));
    return missing.reduce((sum, levels) => sum + levels, 0) > handSize(hands[player]);
  }
  const keyOf = (reached: LessonState) => `${repetitionKey(reached.position)} ${[...reached.collected].sort().join()}`;
  const seen = new Set([keyOf(state)]);
  // Closest to the goal first, by the squares left to reach, then by the moves it took.
  const open: LessonState[][] = [];
  const add = (reached: LessonState) => (open[lessonTargets(exercise, reached).length] ??= []).push(reached);
  add(state);
  for (let searched = 0; searched < STUCK_SEARCH_MAX; searched++) {
    const from = open.find((states) => states?.length)?.shift();
    if (!from) return true;
    for (const { move, next } of legalSuccessors(from.position)) {
      // The page offers "done" only in the exercise about it.
      if (move.kind === 'done') continue;
      const after = playLesson(exercise, from, move, next);
      if (lessonDone(exercise, after, player)) return false;
      const key = keyOf(after);
      if (seen.has(key)) continue;
      seen.add(key);
      add(after);
    }
  }
  return false;
};

/**
 * Stars for a finished exercise: three at par, two up to two moves over it, one beyond. In mate exercises, where the
 * moves are fixed, every wrong try costs a star.
 */
export const lessonStars = (exercise: LessonExercise, moves: number, mistakes: number): number => {
  if (exercise.goal.kind === 'mate') return Math.max(1, LESSON_STARS_MAX - mistakes);
  const extra = moves - exercise.par;
  return extra <= 0 ? 3 : extra <= 2 ? 2 : 1;
};
