// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, fromRulebook, initialPosition, legalMoves, moveToString, toFen, type Move, type Position } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisInput, AnalysisResult, Chances, KomugiEvaluation } from '../../src/komugi/analyst.ts';
import type { KomugiAssetsLookup } from '../../src/komugi/client.ts';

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
const fairPlay = vi.hoisted(() => ({ checks: 0 }));
vi.mock('../../src/game/fairPlay.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/game/fairPlay.ts')>();
  return {
    ...original,
    evaluationBlocked: (...args: Parameters<typeof original.evaluationBlocked>) => {
      fairPlay.checks++;
      return original.evaluationBlocked(...args);
    },
  };
});

const { click, find, findAll, openSite, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE, me } = await import('../support/fixtures.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');
const {
  CLOSE_PLAYOUTS,
  MIN_VISITS,
  QUICK_PLAYOUTS,
  closeRounds,
  endedEarly,
  markCounts,
  nextMarked,
  reviewable,
  reviewMarks,
  reviewScores,
  searched,
  suspects,
  wonFor,
} = await import('../../src/komugi/review.ts');

beforeEach(async () => {
  Object.assign(komugi, { assets: { ortAssets: {}, cardUrl: '/komugi/card-1.json' }, asked: [], stops: 0 });
  fairPlay.checks = 0;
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

const white = (score: number): Chances => ({ white: score, draw: 0, black: 1 - score });
/** White's expected score in each position after the draft, as the test has Komugi say it. */
const SCORES = [0.5, 0.38, 0.4, 0.2, 0.27];
const point = (score: number) => ({ chances: white(score), playouts: CLOSE_PLAYOUTS });
const POINTS = POSITIONS.map((_, index) => (index >= PLAY ? point(SCORES[index - PLAY]!) : { chances: white(0.5), playouts: CLOSE_PLAYOUTS }));

describe("Komugi's review of a game", () => {
  it('marks the moves of the play phase by what they cost their player, and never the draft', () => {
    // A large swing inside the draft is not judged.
    const points = POINTS.map((one, index) => (index === 2 ? point(0.05) : one));
    const marks = reviewMarks(POSITIONS, points, null);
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

  it('looks again only around the moves that seem to cost enough', () => {
    expect(suspects(POSITIONS, POINTS, null)).toEqual([PLAY, PLAY + 1, PLAY + 2, PLAY + 3, PLAY + 4]);
    const calm = POINTS.map((one, index) => (index >= PLAY ? point(0.5) : one));
    expect(suspects(POSITIONS, calm, null)).toEqual([]);
  });

  it('judges a move inside the search of the position it was played from, which an exchange does not fool', () => {
    // A capture: the position right after it looks lost for Black, until the recapture; the search before the capture
    // saw the recapture coming and gives the move about the value of the position.
    const exchange = POINTS.map((one, index) => (index === PLAY ? point(0.5) : index === PLAY + 1 ? point(0.95) : one));
    expect(reviewMarks(POSITIONS, exchange, null).get(PLAY)).toBeUndefined();
    const judged = exchange.map((one, index) => (index === PLAY ? { ...one, played: { chances: white(0.48), visits: 300 } } : one));
    expect(reviewMarks(POSITIONS, judged, null).get(PLAY)).toBeUndefined();
    // White's move here was bad in its own search: a blunder, whatever the next search says.
    const bad = POINTS.map((one, index) => (index === PLAY ? { ...one, played: { chances: white(0.3), visits: 50 } } : one));
    expect(reviewMarks(POSITIONS, bad, null).get(PLAY)).toBe('blunder');
    // A move the search barely looked at is judged by the search of the position after it.
    const barely = POINTS.map((one, index) => (index === PLAY ? { ...one, played: { chances: white(0.49), visits: MIN_VISITS - 1 } } : one));
    expect(reviewMarks(POSITIONS, barely, null).get(PLAY)).toBe('mistake');
  });

  it('marks only what the second pass looked at closely', () => {
    const quick = POINTS.map((one, index) => (index === PLAY + 3 ? { ...one, playouts: QUICK_PLAYOUTS } : one));
    // The blunder at PLAY + 2 and the inaccuracy at PLAY + 3 rest on a position only searched quickly.
    expect([...reviewMarks(POSITIONS, quick, null)]).toEqual([[PLAY, 'mistake']]);
  });

  it('looks closer again at the moves a closer look makes suspect', async () => {
    // Only the first move looks costly after the first pass.
    const points = POSITIONS.map((_, index) => ({ chances: white(index === PLAY + 1 || index === PLAY + 2 ? 0.45 : 0.5), playouts: QUICK_PLAYOUTS }));
    const rounds: number[][] = [];
    const finished = await closeRounds(POSITIONS, points, null, async (todo) => {
      rounds.push([...todo]);
      for (const index of todo) points[index] = { chances: white(index === PLAY + 1 ? 0.3 : 0.5), playouts: CLOSE_PLAYOUTS };
      return true;
    });
    expect(finished).toBe(true);
    // The closer look at PLAY + 1 makes Black's reply from it look costly too: its other side gets its closer look then.
    expect(rounds).toEqual([[PLAY, PLAY + 1], [PLAY + 2]]);
  });

  it('settles a position Komugi played at once with a single move: it is worth the position after it', () => {
    // Komugi's first guess at a forced position, without searching: far from what the game says.
    const guess = { chances: white(0.95), playouts: 0 };
    expect(endedEarly(guess, CLOSE_PLAYOUTS)).toBe(true);
    expect(endedEarly({ ...guess, playouts: CLOSE_PLAYOUTS - 1 }, CLOSE_PLAYOUTS)).toBe(false);
    // Left as it is, the move into it cannot be judged.
    const unsettled = POINTS.map((one, index) => (index === PLAY + 1 ? guess : one));
    expect(reviewMarks(POSITIONS, unsettled, null).get(PLAY)).toBeUndefined();

    const forced = POINTS.map((one, index) => (index === PLAY + 1 ? { ...guess, settled: 'forced' as const } : index === PLAY + 2 ? point(0.32) : one));
    expect(searched(forced[PLAY + 1], CLOSE_PLAYOUTS)).toBe(true);
    expect(reviewScores(forced, null)[PLAY + 1]).toBe(0.32);
    // White's move into it costs what the position after the forced reply says, and the forced reply itself costs nothing.
    expect([...reviewMarks(POSITIONS, forced, null)]).toEqual([
      [PLAY, 'blunder'],
      [PLAY + 2, 'mistake'],
      [PLAY + 3, 'inaccuracy'],
    ]);
    // The move into it rests on the position after the forced reply too.
    const quickAfter = forced.map((one, index) => (index === PLAY + 2 ? { ...one, playouts: QUICK_PLAYOUTS } : one));
    expect(reviewMarks(POSITIONS, quickAfter, null).get(PLAY)).toBeUndefined();
  });

  it('settles a position where the side to move has a mate the site proves: won, and the move that allowed it a blunder', () => {
    const side = POSITIONS[PLAY + 1]!.turn;
    const mate = POINTS.map((one, index) => (index === PLAY + 1 ? { chances: wonFor(side), playouts: 0, settled: 'mate' as const } : one));
    expect(searched(mate[PLAY + 1], CLOSE_PLAYOUTS)).toBe(true);
    const marks = reviewMarks(POSITIONS, mate, null);
    // White's move let Black mate.
    expect(marks.get(PLAY)).toBe('blunder');
    // And Black did not: from a won position, any other move is a blunder.
    expect(marks.get(PLAY + 1)).toBe('blunder');
  });

  it('takes the result of a finished game as its last position', () => {
    const calm = POINTS.map((one, index) => (index >= PLAY ? point(0.5) : one));
    // Black lost the game with the last move: from an even position, a blunder.
    expect(reviewMarks(POSITIONS, calm, { winner: 'white', reason: 'resign' }).get(PLAY + 3)).toBe('blunder');
    expect(reviewable(POSITIONS, true).at(-1)).toBe(false);
  });
});

const address = `/analysis?mode=advanced&first=white&moves=${GAME.map(moveToString).join(',')}`;
const wait = async (ms = 260) => {
  await act(() => new Promise((resolve) => setTimeout(resolve, ms)));
  await settle();
};
/** Answers the search under way with White's score, as its last word. */
const answer = async (score: number) => {
  const search = komugi.asked.at(-1)!;
  await act(() => search.update({ chances: white(score), playouts: search.ceiling, line: [], best: [] }));
  await act(() => search.settle('done'));
  await settle();
};
/** Answers each search of one pass as it comes, and says which positions it asked for. */
const pass = async (ceiling: number, score: (index: number) => number): Promise<number[]> => {
  const seen: number[] = [];
  for (let at = komugi.asked.length - 1; komugi.asked[at]?.ceiling === ceiling; at++) {
    const index = komugi.asked[at]!.input.moves.length;
    expect(toFen(komugi.asked[at]!.input.position)).toBe(toFen(POSITIONS[index]!));
    seen.push(index);
    await answer(score(index));
  }
  return seen;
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

  it('judges every position, looks closer at the costly moves, and marks them in the move list', async () => {
    await open(true);
    // The position shown is being evaluated; starting the review takes Komugi from it.
    await click(reviewButton());
    await wait(0);
    expect(find('.ligungi-eval').textContent).toContain('reviewing the whole game');

    const score = (index: number) => (index >= PLAY ? SCORES[index - PLAY]! : 0.5);
    const firstPass = await pass(QUICK_PLAYOUTS, score);
    // The draft's positions Komugi can play from, then every position of the play phase.
    expect(firstPass.filter((index) => index >= PLAY)).toEqual([PLAY, PLAY + 1, PLAY + 2, PLAY + 3, PLAY + 4]);
    expect(await pass(CLOSE_PLAYOUTS, score)).toEqual([PLAY, PLAY + 1, PLAY + 2, PLAY + 3, PLAY + 4]);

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
    expect(komugi.asked.slice(searches).every((search) => search.ceiling !== QUICK_PLAYOUTS && search.ceiling !== CLOSE_PLAYOUTS)).toBe(true);
  });

  it('checks the fair play rule again only when the game or the games in progress change, not at every step', async () => {
    await open(true);
    const checks = fairPlay.checks;
    await click(reviewButton());
    await wait(0);
    await pass(QUICK_PLAYOUTS, () => 0.5);
    expect(fairPlay.checks).toBe(checks);
  });

  it("settles a position Komugi plays at once with the site's own mate search, and marks the move that allowed the mate", async () => {
    // A real game: with its 55th move White lets Black mate at once, which Black does.
    const moves =
      'M*e1 M*b9 P*d3 P*b7 P*e3 P*c7 P*f3 F*d8 N*e2 P*b7 N*d3 F*a9 N*e3 T*a9 R*d1 P*c9 R*f1 R*a7 Y*f3 A*b7 S*e2 done J*e2 a7a5 Y*f3 N*a5 f3b7x A*a9 b7d5 a5a2 e1d1= a2a1 P*f1 K*d8 d1f1= S*i5 G*d1 R*a5 d1a1x Y*i5 a1d1= S*i5 S*f3 Y*g6 d3d5= d8d5x f3d5x N*g6 d3d4 i5i4 d4d5= a9d5= f1f3= d5d1x f3f4 J*f5'.split(
        ' ',
      );
    const mating = moves.length - 1;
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
      if (!search || answered.has(search) || (search.ceiling !== QUICK_PLAYOUTS && search.ceiling !== CLOSE_PLAYOUTS)) {
        await wait(20);
        continue;
      }
      answered.add(search);
      const playouts = search.input.moves.length === mating ? 0 : search.ceiling;
      await act(() => search.update({ chances: white(0.5), playouts, line: [], best: [] }));
      await act(() => search.settle('done'));
      await settle();
    }
    // The position before the mate is searched closely; the mate itself, proven, is not searched again.
    const close = komugi.asked.filter((search) => search.ceiling === CLOSE_PLAYOUTS).map((search) => search.input.moves.length);
    expect(close).toEqual([mating - 1]);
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
    expect(next.ceiling).toBe(QUICK_PLAYOUTS);
    expect(judged).not.toContain(next.input.moves.length);
  });
});
