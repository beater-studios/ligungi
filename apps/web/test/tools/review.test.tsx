// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, fromRulebook, initialPosition, legalMoves, moveToString, parseMove, toFen, type Move, type Outcome, type Position } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisInput, AnalysisResult, Chances, KomugiEvaluation } from '../../src/komugi/analyst.ts';
import type { KomugiAssetsLookup } from '../../src/komugi/client.ts';
import type { ReviewPoints } from '../../src/komugi/review.ts';

vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

/** Komugi as the test plays it: each search waits for the test to answer it. */
const komugi = vi.hoisted(() => ({
  assets: null as unknown as KomugiAssetsLookup,
  asked: [] as { input: AnalysisInput; ceiling: number; update: (evaluation: KomugiEvaluation) => void; settle: (result: AnalysisResult) => void }[],
  stops: 0,
}));
vi.mock('../../src/komugi/client.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  komugiUnsupported: () => null,
  findKomugiAssets: () => Promise.resolve(komugi.assets),
}));
vi.mock('../../src/komugi/analyst.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  KomugiAnalyst: class {
    analyse = (input: AnalysisInput, ceiling: number, update: (evaluation: KomugiEvaluation) => void) =>
      new Promise<AnalysisResult>((settle) => komugi.asked.push({ input, ceiling, update, settle }));
    stop = () => {
      komugi.stops++;
      // As the real one does: the search under way ends as cancelled.
      komugi.asked.at(-1)?.settle('cancelled');
    };
    retry = () => undefined;
    dispose = () => undefined;
  },
}));

/** How many times the fair play rule went over the game's positions. */
const fairPlay = vi.hoisted(() => ({
  checks: 0,
  /** A position near a game in progress, which the test's rule keeps out. */
  near: null as string | null,
}));
vi.mock('../../src/game/fairPlay.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/game/fairPlay.ts')>();
  return {
    ...original,
    evaluationBlocked: (...args: Parameters<typeof original.evaluationBlocked>) => {
      fairPlay.checks++;
      if (fairPlay.near !== null && args[0].some((position) => toFen(position) === fairPlay.near)) return 'near';
      return original.evaluationBlocked(...args);
    },
  };
});

const { click, find, findAll, openSite, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE, gameView, me } = await import('../support/fixtures.ts');
const { prefs, updatePrefs } = await import('../../src/prefs/prefs.ts');
const {
  DRAFT_PLAYOUTS,
  REVIEW_PLAYOUTS,
  TEMPERATURE,
  afterBest,
  calibratedScore,
  endedEarly,
  markCounts,
  markOf,
  nextMarked,
  playoutsLeft,
  reviewable,
  reviewMarks,
  reviewScores,
  searched,
  toCompare,
  wonFor,
} = await import('../../src/komugi/review.ts');

beforeEach(async () => {
  Object.assign(komugi, { assets: { ortAssets: {}, cardUrl: '/komugi/card-1.json' }, asked: [], stops: 0 });
  fairPlay.checks = 0;
  fairPlay.near = null;
  localStorage.clear();
  await resetSite();
});

const marshal = (column: number, row: number): Move => ({ kind: 'drop', role: 'marshal', to: fromRulebook(column, row) });
const soldier = (column: number, row: number): Move => ({ kind: 'drop', role: 'soldier', to: fromRulebook(column, row) });

/** A short Advanced game: a draft of four pieces, then four moves of the play phase. */
const GAME = (() => {
  const moves: Move[] = [marshal(5, 9), marshal(5, 1), soldier(5, 7), soldier(5, 3), { kind: 'done' }, { kind: 'done' }];
  let position = moves.reduce<Position>(applyMove, initialPosition('advanced'));
  for (let ply = 0; ply < 4; ply++) {
    const move = legalMoves(position).find((one) => one.kind === 'move')!;
    moves.push(move);
    position = applyMove(position, move);
  }
  return moves;
})();
const POSITIONS = GAME.reduce<Position[]>((all, move) => [...all, applyMove(all.at(-1)!, move)], [initialPosition('advanced')]);
/** The index of the first position of the play phase. */
const PLAY = 6;

/** Chances whose expected score, once the review softens it (`TEMPERATURE`), is `score` for White. */
const white = (score: number): Chances => {
  const raw = 1 / (1 + ((1 - score) / score) ** TEMPERATURE);
  return { white: raw, draw: 0, black: 1 - raw };
};
/** White's expected score in each position after the draft, as the test has Komugi say it. */
const SCORES = [0.5, 0.38, 0.4, 0.2, 0.27];
const judgedAt = (score: number) => ({ chances: white(score), playouts: REVIEW_PLAYOUTS });
/** A position where Komugi would play another move, which would keep its value. */
const point = (score: number) => ({ ...judgedAt(score), best: 'other', alternative: judgedAt(score) });
/** The marks of the test's game. */
const marksOf = (points: ReviewPoints, outcome: Outcome | null = null) => reviewMarks({ positions: POSITIONS, moves: GAME, points, outcome });
const POINTS = POSITIONS.map((_, index) => (index >= PLAY ? point(SCORES[index - PLAY]!) : { chances: white(0.5), playouts: DRAFT_PLAYOUTS }));

/** A legal move the game did not play from a position: what the test has Komugi choose. */
const OTHER = (index: number): Move =>
  legalMoves(POSITIONS[index]!).find((move) => move.kind !== 'done' && moveToString(move) !== moveToString(GAME[index] ?? move))!;

describe("Komugi's review of a game", () => {
  it('marks the moves of the play phase by what they cost their player, and never the draft', () => {
    // A large swing inside the draft is not judged.
    const points = POINTS.map((one, index) => (index === 2 ? { ...point(0.05), playouts: DRAFT_PLAYOUTS } : one));
    const marks = marksOf(points);
    expect([...marks]).toEqual([
      [PLAY, 'mistake'],
      [PLAY + 2, 'blunder'],
      [PLAY + 3, 'inaccuracy'],
    ]);
    expect(markCounts(POSITIONS, marks)).toEqual({
      white: { inaccuracy: 0, mistake: 1, blunder: 1 },
      black: { inaccuracy: 1, mistake: 0, blunder: 0 },
    });
    expect(nextMarked(POSITIONS, marks, 'white', 'mistake', PLAY)).toBe(PLAY);
    expect(nextMarked(POSITIONS, marks, 'black', 'blunder', 0)).toBeNull();
  });

  it('judges a move by the positions before and after it, so a move and the reply to it rest on the same search', () => {
    // White's move gives up 8 points; Black's reply keeps them, and costs Black nothing.
    const noisy = POINTS.map((one, index) => (index === PLAY + 1 || index === PLAY + 2 ? point(0.42) : one));
    const marks = marksOf(noisy);
    expect(marks.get(PLAY)).toBe('inaccuracy');
    expect(marks.get(PLAY + 1)).toBeUndefined();
    // A move that gains is not marked.
    expect(marksOf(POINTS.map((one, index) => (index === PLAY + 1 ? point(0.9) : one))).get(PLAY)).toBeUndefined();
  });

  it("judges a costly move against the position after Komugi's, and finds nothing in the move Komugi would play", () => {
    const at = (index: number, change: object) => POINTS.map((one, ply) => (ply === index ? { ...one, ...change } : one));
    const game = (points: ReviewPoints) => ({ positions: POSITIONS, moves: GAME, points, outcome: null });
    // Three moves look costly: they are compared, once, and have no mark until then.
    const looked = POINTS.map((one) => ({ ...one, alternative: undefined })).map(({ alternative: _, ...one }) => one);
    expect(toCompare(game(looked))).toEqual([PLAY, PLAY + 2, PLAY + 3]);
    expect(marksOf(looked).size).toBe(0);
    expect(toCompare(game(POINTS))).toEqual([]);
    // Komugi's move would leave 0.45, not the 0.5 its search hoped for: from 0.38, an inaccuracy instead of a mistake.
    expect(marksOf(at(PLAY, { alternative: judgedAt(0.45) })).get(PLAY)).toBe('inaccuracy');
    expect(marksOf(at(PLAY, { alternative: judgedAt(0.4) })).get(PLAY)).toBeUndefined();
    expect(marksOf(at(PLAY, { alternative: judgedAt(0.6) })).get(PLAY)).toBe('blunder');
    const played = at(PLAY, { best: moveToString(GAME[PLAY]!) });
    expect(marksOf(played).get(PLAY)).toBeUndefined();
    expect(toCompare(game(played))).toEqual([]);
  });

  it('leaves out a small drop in a game nearly decided, but not a win thrown away', () => {
    const raw = (score: number) => ({ chances: { white: score, draw: 0, black: 1 - score }, playouts: REVIEW_PLAYOUTS });
    const from = (before: number, after: number) =>
      marksOf(POINTS.map((one, index) => (index === PLAY ? { ...raw(before), best: 'other', alternative: raw(before) } : index > PLAY ? raw(after) : one)));
    // The temperature turns 3 points into 5.
    expect(calibratedScore(0.97) - calibratedScore(0.94)).toBeGreaterThan(0.05);
    expect(from(0.97, 0.94).get(PLAY)).toBeUndefined();
    expect(from(0.97, 0.6).get(PLAY)).toBe('blunder');
    // Exactly 5 points count, though 0.95 - 0.9 comes out a little less.
    expect(from(0.95, 0.9).get(PLAY)).toBe('inaccuracy');
    expect(from(0.95, 0.901).get(PLAY)).toBeUndefined();
    expect(markOf(0.95 - 0.9)).toBe('inaccuracy');
    // For Black too.
    const black = POINTS.map((one, index) =>
      index === PLAY + 1 ? { ...raw(0.05), best: 'other', alternative: raw(0.05) } : index === PLAY + 2 ? raw(1 - 0.9) : one,
    );
    expect(marksOf(black).get(PLAY + 1)).toBe('inaccuracy');
  });

  it('marks nothing from a first guess that could not be settled', () => {
    const guess = { chances: white(0.05), playouts: 0 };
    // As the position before a move, after one, and past a forced reply.
    const unsettled = marksOf(POINTS.map((one, index) => (index === PLAY + 1 ? guess : one)));
    expect(unsettled.has(PLAY)).toBe(false);
    expect(unsettled.has(PLAY + 1)).toBe(false);
    expect(unsettled.has(PLAY + 2)).toBe(true);
    const past = marksOf(POINTS.map((one, index) => (index === PLAY + 1 ? { ...guess, settled: 'forced' as const } : index === PLAY + 2 ? guess : one)));
    expect(past.has(PLAY)).toBe(false);
    // And when it is what Komugi's move leads to.
    expect(marksOf(POINTS.map((one, index) => (index === PLAY ? { ...one, alternative: guess } : one))).has(PLAY)).toBe(false);
  });

  it('counts what is left: the positions to look at, the moves to compare, and the comparisons to expect', () => {
    const none = POSITIONS.map(() => null);
    const game = (points: ReviewPoints) => ({ positions: POSITIONS, moves: GAME, points, outcome: null });
    const play = [PLAY, PLAY + 1, PLAY + 2, PLAY + 3, PLAY + 4];
    // Nothing known yet: half of the four moves are expected to look costly.
    expect(playoutsLeft(game(none), [PLAY - 1, ...play], [])).toBe(DRAFT_PLAYOUTS + 5 * REVIEW_PLAYOUTS + 2 * REVIEW_PLAYOUTS);
    // Two calm moves known: fewer are expected among the other two.
    const calm = POINTS.map(({ chances, playouts }) => ({ chances, playouts }));
    expect(playoutsLeft(game(calm), play.slice(3), [])).toBeCloseTo((2 + 2 * (2 / 6)) * REVIEW_PLAYOUTS);
    // All looked at: only the ones waiting, and at the end nothing.
    expect(playoutsLeft(game(calm), [], [PLAY])).toBe(REVIEW_PLAYOUTS);
    expect(playoutsLeft(game(POINTS), [], [])).toBe(0);
  });

  it("follows Komugi's move past the replies that leave no choice", () => {
    const best = moveToString(OTHER(PLAY));
    const after = afterBest(POSITIONS[0]!, GAME, PLAY, best);
    expect(after.moves.slice(0, PLAY + 1).map(moveToString)).toEqual([...GAME.slice(0, PLAY).map(moveToString), best]);
    expect(after.outcome !== undefined || after.legalMoves().length > 1).toBe(true);
  });

  it("softens Komugi's expected score by its temperature, and leaves a sure result sure", () => {
    expect(calibratedScore(0.5, 2)).toBeCloseTo(0.5);
    expect(calibratedScore(0.8, 2)).toBeCloseTo(2 / 3);
    expect(calibratedScore(0.2, 2)).toBeCloseTo(1 / 3);
    expect(calibratedScore(1, 2)).toBe(1);
    expect(calibratedScore(0, 2)).toBe(0);
    expect(calibratedScore(0.8, 1)).toBe(0.8);
    expect(reviewScores([point(0.7)], null)[0]).toBeCloseTo(0.7);
  });

  it('settles a position Komugi played at once with a single move: it is worth the position after it', () => {
    // Komugi's first guess at a forced position, without searching: far from what the game says.
    const guess = { chances: white(0.95), playouts: 0 };
    expect(endedEarly(guess, REVIEW_PLAYOUTS)).toBe(true);
    expect(endedEarly({ ...guess, playouts: REVIEW_PLAYOUTS - 1 }, REVIEW_PLAYOUTS)).toBe(false);

    const forced = POINTS.map((one, index) => (index === PLAY + 1 ? { ...guess, settled: 'forced' as const } : index === PLAY + 2 ? point(0.32) : one));
    expect(searched(forced[PLAY + 1], REVIEW_PLAYOUTS)).toBe(true);
    expect(reviewScores(forced, null)[PLAY + 1]).toBeCloseTo(0.32);
    // White's move into it costs what the position after the forced reply says, and the forced reply itself costs nothing.
    expect([...marksOf(forced)]).toEqual([
      [PLAY, 'blunder'],
      [PLAY + 2, 'mistake'],
      [PLAY + 3, 'inaccuracy'],
    ]);
  });

  it('settles a position where the side to move has a mate the site proves: won, and the move that allowed it a blunder', () => {
    const side = POSITIONS[PLAY + 1]!.turn;
    const mate = POINTS.map((one, index) => (index === PLAY + 1 ? { chances: wonFor(side), playouts: 0, settled: 'mate' as const } : one));
    expect(searched(mate[PLAY + 1], REVIEW_PLAYOUTS)).toBe(true);
    const marks = marksOf(mate);
    // White's move let Black mate.
    expect(marks.get(PLAY)).toBe('blunder');
    // And Black did not: from a won position, any other move is a blunder.
    expect(marks.get(PLAY + 1)).toBe('blunder');
  });

  it('takes the result of a finished game as its last position', () => {
    const calm = POINTS.map((one, index) => (index >= PLAY ? point(0.5) : one));
    // Black lost the game with the last move: from an even position, a blunder.
    expect(marksOf(calm, { winner: 'white', reason: 'resign' }).get(PLAY + 3)).toBe('blunder');
    expect(reviewable(POSITIONS, true).at(-1)).toBe(false);
  });
});

const address = `/analysis?mode=advanced&first=white&moves=${GAME.map(moveToString).join(',')}`;
const wait = async (ms = 260) => {
  await act(() => new Promise((resolve) => setTimeout(resolve, ms)));
  await settle();
};
/** The searches of the review, by their size: the evaluation of the position shown asks for more. */
const reviewing = (search: { readonly ceiling: number } | undefined) => search?.ceiling === REVIEW_PLAYOUTS || search?.ceiling === DRAFT_PLAYOUTS;
/**
 * Answers the search under way with White's score as the value of the move Komugi chooses, its last word. The mean of
 * the search says otherwise, and the review must not listen to it.
 */
const answer = async (score: number, best?: Move) => {
  const search = komugi.asked.at(-1)!;
  await act(() => search.update({ chances: white(0.9), value: white(score), playouts: search.ceiling, line: best ? [best] : [], best: [] }));
  await act(() => search.settle('done'));
  await settle();
};
/**
 * Answers each search of the review as it comes: the positions of the game (`seen`), then the ones after the moves
 * Komugi would have played (`compared`, by the index they were played from), which keep the value it hoped for.
 */
const pass = async (score: (index: number) => number): Promise<{ seen: number[]; compared: number[] }> => {
  const seen: number[] = [];
  const compared: number[] = [];
  for (let at = komugi.asked.length - 1; reviewing(komugi.asked[at]); at++) {
    const { position, moves } = komugi.asked[at]!.input;
    const index = moves.length;
    if (POSITIONS[index] && toFen(position) === toFen(POSITIONS[index])) {
      seen.push(index);
      await answer(score(index), OTHER(index));
    } else {
      const from = moves.findIndex((move, ply) => moveToString(move) !== moveToString(GAME[ply]!));
      expect(moveToString(moves[from]!)).toBe(moveToString(OTHER(from)));
      compared.push(from);
      await answer(score(from));
    }
  }
  return { seen, compared };
};
const open = async (moderator: boolean) => {
  server.get('/api/me', me(ALICE, { moderator }));
  updatePrefs({ evaluation: true });
  await openSite(address, { account: ALICE, moderator });
  await wait();
};
const reviewButton = () =>
  findAll<HTMLButtonElement>('.ligungi-review button').find((one) => /Review the game|Continue the review/.test(one.textContent ?? ''));

describe('The review on the analysis board', () => {
  it('is only for moderators while its marks are checked', async () => {
    await open(false);
    expect(document.querySelector('.ligungi-review')).toBeNull();
  });

  it('starts from the link of a game, and leaves the evaluation as it was for whoever does not have it', async () => {
    const moves = GAME.map(moveToString);
    server.get('/api/games/:id', gameView({ mode: 'advanced', status: 'ended', outcome: { winner: 'white', reason: 'resign' }, moves }));
    for (const moderator of [false, true]) {
      server.get('/api/me', me(ALICE, { moderator }));
      await openSite('/analysis?game=abcd1234&review=1', { account: ALICE, moderator });
      await wait();
      expect(findAll('.tview2 move')).toHaveLength(moves.length);
      expect(prefs.get().evaluation).toBe(moderator);
      await openSite('/about');
    }
  });

  it('is offered only for the games Komugi plays', async () => {
    const beginner = initialPosition('beginner');
    expect(beginner.phase).toBe('play');
    const move = legalMoves(beginner).find((one) => one.kind === 'move')!;
    server.get('/api/me', me(ALICE, { moderator: true }));
    updatePrefs({ evaluation: true });
    await openSite(`/analysis?mode=beginner&first=white&moves=${moveToString(move)}`, { account: ALICE, moderator: true });
    await wait();
    expect(document.querySelector('.ligungi-review')).toBeNull();
  });

  it('judges every position once, compares the costly moves with the ones Komugi chooses, and marks them in the move list', async () => {
    await open(true);
    // The position shown is being evaluated; starting the review takes Komugi from it.
    await click(reviewButton());
    await wait(0);
    expect(find('.ligungi-eval').textContent).toContain('reviewing the whole game');

    const first = komugi.asked.length - 1;
    const score = (index: number) => (index >= PLAY ? SCORES[index - PLAY]! : 0.5);
    const { seen, compared } = await pass(score);
    // The draft's positions Komugi can play from, with a smaller search, then every position of the play phase.
    expect(seen.filter((index) => index >= PLAY)).toEqual([PLAY, PLAY + 1, PLAY + 2, PLAY + 3, PLAY + 4]);
    expect(compared).toEqual([PLAY, PLAY + 2, PLAY + 3]);
    expect(komugi.asked.slice(first).map((search) => search.ceiling)).toEqual([
      ...seen.filter((index) => index < PLAY).map(() => DRAFT_PLAYOUTS),
      ...[...seen.filter((index) => index >= PLAY), ...compared].map(() => REVIEW_PLAYOUTS),
    ]);
    expect(find('.ligungi-review__note').textContent).toContain('not a verdict');

    const summary = find('.ligungi-review__summary').textContent;
    expect(summary).toContain('1 mistake');
    expect(summary).toContain('1 blunder');
    expect(summary).toContain('1 inaccuracy');
    const marked = findAll('.tview2 move').filter((move) => move.querySelector('glyph'));
    expect(marked.map((move) => move.getAttribute('aria-label')?.split(', ').at(-1))).toEqual(['Mistake', 'Blunder', 'Inaccuracy']);
    expect(document.querySelector('.ligungi-review__chart')).not.toBeNull();

    // Kept in the browser: the same game opened again shows it at once, without searching.
    const searches = komugi.asked.length;
    const kept = localStorage.getItem('ligungi.komugiReviews');
    await resetSite();
    localStorage.setItem('ligungi.komugiReviews', kept!);
    await open(true);
    expect(find('.ligungi-review__summary').textContent).toContain('1 blunder');
    expect(komugi.asked.slice(searches).some(reviewing)).toBe(false);
  });

  it('marks each costly move as soon as it is compared, and says how long is left', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      await open(true);
      await click(reviewButton());
      await wait(0);
      const progress = () => find('.ligungi-review__progress p').textContent;
      // Half a minute per search of the play phase, and as much per simulation in the draft.
      const step = async (score: number, best?: Move) => {
        now += (komugi.asked.at(-1)!.ceiling / REVIEW_PLAYOUTS) * 30_000;
        await answer(score, best);
      };
      expect(progress()).toMatch(/^Looking at the positions: 0 of \d+$/);
      while (komugi.asked.at(-1)!.input.moves.length <= PLAY) {
        const index = komugi.asked.at(-1)!.input.moves.length;
        expect(document.querySelector('.ligungi-review__summary')).toBeNull();
        await step(0.5, OTHER(index));
      }
      // Four positions to look at, and about half of the four moves to compare: six searches.
      expect(progress()).toMatch(/ · about 3 minutes left$/);
      // White's first move is costly: Komugi's own is judged next, before the rest of the game.
      await step(SCORES[1]!, OTHER(PLAY + 1));
      expect(moveToString(komugi.asked.at(-1)!.input.moves[PLAY]!)).toBe(moveToString(OTHER(PLAY)));
      await step(0.5);
      expect(find('.ligungi-review__summary').textContent).toContain('1 mistake');
      expect(find('.ligungi-review__note').textContent).toContain('Marks so far');
      expect(findAll('.tview2 move').filter((move) => move.querySelector('glyph'))).toHaveLength(1);
      expect(komugi.asked.at(-1)!.input.moves).toHaveLength(PLAY + 2);
    } finally {
      clock.mockRestore();
    }
  });

  it("leaves out a line of Komugi's that comes near a game in progress, and judges the rest", async () => {
    fairPlay.near = toFen(applyMove(POSITIONS[PLAY]!, OTHER(PLAY)));
    await open(true);
    await click(reviewButton());
    await wait(0);
    const { seen, compared } = await pass((index) => (index >= PLAY ? SCORES[index - PLAY]! : 0.5));
    expect(seen.filter((index) => index >= PLAY)).toEqual([PLAY, PLAY + 1, PLAY + 2, PLAY + 3, PLAY + 4]);
    expect(compared).toEqual([PLAY + 2, PLAY + 3]);
    expect(komugi.asked.some((search) => toFen(search.input.position) === fairPlay.near)).toBe(false);
    const summary = find('.ligungi-review__summary').textContent;
    expect(summary).toContain('1 blunder');
    expect(summary).not.toContain('1 mistake');
    // Not kept as finished: once that game is over, the review can go on and compare the move left out.
    expect(JSON.parse(localStorage.getItem('ligungi.komugiReviews')!)[0].done).toBe(false);
  });

  it('starts over a review kept by an older version, which valued positions otherwise', async () => {
    await open(true);
    await click(reviewButton());
    await wait(0);
    await pass(() => 0.5);
    const kept = JSON.parse(localStorage.getItem('ligungi.komugiReviews')!) as { v: number }[];
    await resetSite();
    localStorage.setItem('ligungi.komugiReviews', JSON.stringify(kept.map((one) => ({ ...one, v: 4 }))));
    await open(true);
    expect(document.querySelector('.ligungi-review__summary')).toBeNull();
    expect(reviewButton()?.textContent).toBe('Review the game with Komugi');
  });

  it('checks the fair play rule again only when the game or the games in progress change, not at every step', async () => {
    await open(true);
    const checks = fairPlay.checks;
    await click(reviewButton());
    await wait(0);
    await pass(() => 0.5);
    expect(fairPlay.checks).toBe(checks);
  });

  it("settles a position Komugi plays at once with the site's own mate search, and marks the move that allowed the mate", async () => {
    // A real game: with its 55th move White lets Black mate at once, which Black does.
    const moves =
      'M*e1 M*b9 P*d3 P*b7 P*e3 P*c7 P*f3 F*d8 N*e2 P*b7 N*d3 F*a9 N*e3 T*a9 R*d1 P*c9 R*f1 R*a7 Y*f3 A*b7 S*e2 done J*e2 a7a5 Y*f3 N*a5 f3b7x A*a9 b7d5 a5a2 e1d1= a2a1 P*f1 K*d8 d1f1= S*i5 G*d1 R*a5 d1a1x Y*i5 a1d1= S*i5 S*f3 Y*g6 d3d5= d8d5x f3d5x N*g6 d3d4 i5i4 d4d5= a9d5= f1f3= d5d1x f3f4 J*f5'.split(
        ' ',
      );
    const mating = moves.length - 1;
    const played = moves.map((text) => parseMove(text)!);
    const positions = played.reduce<Position[]>((all, move) => [...all, applyMove(all.at(-1)!, move)], [initialPosition('advanced')]);
    const toMate = (search: (typeof komugi.asked)[number]) => toFen(search.input.position) === toFen(positions[mating]!);
    server.get('/api/me', me(ALICE, { moderator: true }));
    updatePrefs({ evaluation: true });
    await openSite(`/analysis?mode=advanced&first=white&moves=${moves.map(encodeURIComponent).join(',')}`, { account: ALICE, moderator: true });
    await wait();
    await click(reviewButton());
    await wait(0);
    // Every search says the game is even; with Black to mate, Komugi answers at once, without searching.
    const answered = new Set<unknown>();
    for (let tries = 0; tries < 400 && !document.querySelector('.ligungi-review__summary'); tries++) {
      const search = komugi.asked.at(-1);
      if (!search || answered.has(search) || !reviewing(search)) {
        await wait(20);
        continue;
      }
      answered.add(search);
      const playouts = toMate(search) ? 0 : search.ceiling;
      const other = legalMoves(search.input.position).find((move) => move.kind !== 'done' && moveToString(move) !== moves[search.input.moves.length]);
      await act(() => search.update({ chances: white(0.5), value: white(0.5), playouts, line: other ? [other] : [], best: [] }));
      await act(() => search.settle('done'));
      await settle();
    }
    // The mate, proven, is not searched again.
    expect(komugi.asked.filter((search) => reviewing(search) && toMate(search))).toHaveLength(1);
    const marked = findAll('.tview2 move').filter((move) => move.querySelector('glyph'));
    expect(marked.map((move) => move.getAttribute('aria-label')?.split(', ').at(-1))).toEqual(['Blunder']);
    expect(findAll('.tview2 move').indexOf(marked[0]!)).toBe(mating - 1);
  });

  it('stops when asked, and goes on later from where it stopped', async () => {
    await open(true);
    await click(reviewButton());
    await wait(0);
    const judged: number[] = [];
    for (let i = 0; i < 2; i++) {
      judged.push(komugi.asked.at(-1)!.input.moves.length);
      await answer(0.5);
    }
    const stop = findAll<HTMLButtonElement>('.ligungi-review button').find((one) => one.textContent === 'Stop')!;
    await click(stop);
    expect(reviewButton()?.textContent).toBe('Continue the review');

    await click(reviewButton());
    await wait(0);
    const next = komugi.asked.at(-1)!;
    expect(reviewing(next)).toBe(true);
    expect(judged).not.toContain(next.input.moves.length);
  });
});
