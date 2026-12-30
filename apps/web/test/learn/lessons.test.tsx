// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { longestDefense, solvesMate } from '@ligungi/bot';
import { LESSON_STAGES, type LessonExercise } from '@ligungi/content';
import { Game, applyMove, isMarshalAttacked, legalMoves, moveToString, opposite, parseFen, parseMove, toFen, type Position } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle, workers } = await import('../support/site.tsx');
const { ALICE } = await import('../support/fixtures.ts');

beforeEach(resetSite);

const exercise = (id: string): LessonExercise => {
  const found = LESSON_STAGES.flatMap((stage) => stage.exercises).find((candidate) => candidate.id === id);
  if (!found) throw new Error(`No exercise ${id}`);
  return found;
};

/** The move that mates at once in `position`. */
const mateIn1 = (position: Position): string => {
  const move = legalMoves(position).find((candidate) => {
    const game = new Game(position);
    game.play(candidate);
    return game.outcome?.winner === position.turn;
  });
  if (!move) throw new Error('No mate in 1');
  return moveToString(move);
};

/** The first move of a mate in 2, and the position after the defense the mate checker answers it with. */
const mateIn2 = (position: Position): { first: string; after: Position } => {
  const move = legalMoves(position).find((candidate) => {
    const next = applyMove(position, candidate);
    return isMarshalAttacked(next, opposite(position.turn)) && solvesMate(position, next, 2);
  })!;
  const next = applyMove(position, move);
  const defense = longestDefense(next, 1)!;
  return { first: moveToString(move), after: applyMove(next, defense) };
};

/** A legal move that does not attack the Marshal. */
const quietMove = (position: Position): string =>
  moveToString(legalMoves(position).find((move) => move.kind !== 'done' && !isMarshalAttacked(applyMove(position, move), opposite(position.turn)))!);

/** Waits `ms` of real time, for the page's pauses (the defense, taking back a wrong move). */
const wait = async (ms: number) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
  await settle();
};

/**
 * Lets the page work until `ready` holds. The mate checker answers in its own time, which a fixed number of rounds
 * does not always cover when the tests run slower (as under coverage).
 */
const until = async (ready: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > end) throw new Error('Timed out waiting for the page');
    await settle(1);
  }
};

/** The lesson's message, once the page shows one. */
const message = async (): Promise<string | null> => {
  await until(() => document.querySelector('.ligungi-lesson__message') !== null);
  return find('.ligungi-lesson__message').textContent;
};

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const saved = () => JSON.parse(localStorage.getItem('ligungi.lessons') ?? '{}') as Record<string, number>;

describe('the map of lessons', () => {
  it('shows every stage with the stars earned in this browser, and asks a visitor to sign in to keep them', async () => {
    localStorage.setItem('ligungi.lessons', JSON.stringify({ 'pieces-marshal': 3, 'pieces-general': 2, unknown: 3, 'pieces-major': 9 }));
    await openSite('/lessons');
    const stages = findAll('.ligungi-lesson-stage');
    expect(stages).toHaveLength(LESSON_STAGES.length);
    const pieces = LESSON_STAGES[0]!.exercises.length * 3;
    // Results the site does not know, or out of range, are left out.
    expect(stages[0]!.textContent).toContain(`5 of ${pieces} stars`);
    expect(stages[0]!.textContent).toContain('Continue');
    expect(stages[0]!.querySelector('.is-3')).not.toBeNull();
    expect(stages[1]!.textContent).toContain('Start');
    expect(find('.ligungi-lessons__login a').getAttribute('href')).toBe('/login');
  });

  it('opens a stage on its first exercise without three stars', async () => {
    localStorage.setItem('ligungi.lessons', JSON.stringify({ 'pieces-marshal': 3, 'pieces-general': 2 }));
    await openSite('/lessons/pieces');
    expect(window.location.pathname).toBe('/lessons/pieces/2');
    expect(find('.ligungi-lesson__stage').textContent).toContain(`Exercise 2 of ${LESSON_STAGES[0]!.exercises.length}`);
  });

  it('says so for an exercise that does not exist', async () => {
    await openSite('/lessons/pieces/99');
    expect(pageText()).toContain('Lesson not found.');
  });
});

describe('an exercise', () => {
  it('counts the moves to the stars, gives three at par and keeps them in the browser', async () => {
    await openSite('/lessons/pieces/1');
    expect(find('.ligungi-lesson__goal').textContent).toBe('3 stars in 3 moves · 0 moves');
    await click(button('Hint'));
    expect(document.querySelector('.ligungi-lesson__hint')?.textContent).not.toBe('');
    expect(button('Hint')).toBeUndefined();

    for (const move of ['e2e3', 'e3f4', 'f4e5']) await playOnBoard(move);
    expect(find('.ligungi-lesson__message').textContent).toBe('Well done!');
    expect(find('.ligungi-lesson__panel .ligungi-stars').getAttribute('aria-label')).toBe('3 of 3 stars');
    expect(board.movable).toBeNull();
    expect(saved()).toEqual({ 'pieces-marshal': 3 });
    expect(find('.ligungi-lesson__actions a').getAttribute('href')).toBe('/lessons/pieces/2');
  });

  it('gives fewer stars over par, starts over on request, and keeps the best result', async () => {
    localStorage.setItem('ligungi.lessons', JSON.stringify({ 'pieces-marshal': 3 }));
    await openSite('/lessons/pieces/1');
    await playOnBoard('e2e3');
    await playOnBoard('e3e4');
    expect(find('.ligungi-lesson__goal').textContent).toContain('2 moves');
    await click(button('Start over'));
    expect(find('.ligungi-lesson__goal').textContent).toContain('0 moves');

    for (const move of ['e2e3', 'e3e4', 'e4f4', 'f4e5']) await playOnBoard(move);
    expect(find('.ligungi-lesson__panel .ligungi-stars').getAttribute('aria-label')).toBe('2 of 3 stars');
    expect(saved()).toEqual({ 'pieces-marshal': 3 });
  });

  it('keeps the progress on the account when signed in, moving there what the browser had', async () => {
    localStorage.setItem('ligungi.lessons', JSON.stringify({ 'pieces-general': 1 }));
    server
      .get('/api/lessons/progress', { 'pieces-general': 2 })
      .post('/api/lessons/progress', (call) => ({ ...(call.body as { results: Record<string, number> }).results, 'pieces-general': 2 }));
    await openSite('/lessons/pieces/1', { account: ALICE });
    expect(server.callsTo('/api/lessons/progress', 'POST')[0]?.body).toEqual({ results: { 'pieces-general': 1 } });
    expect(localStorage.getItem('ligungi.lessons')).toBeNull();
    expect(document.querySelector('.ligungi-lessons__login')).toBeNull();

    for (const move of ['e2e3', 'e3f4', 'f4e5']) await playOnBoard(move);
    expect(server.callsTo('/api/lessons/progress', 'POST').at(-1)?.body).toEqual({ results: { 'pieces-marshal': 3 } });
    expect(localStorage.getItem('ligungi.lessons')).toBeNull();
  });

  it('in a mate, takes back a move that does not attack the Marshal, and costs a star for it', async () => {
    const start = parseFen(exercise('mate-general').fen);
    await openSite('/lessons/mate/1');
    expect(find('.ligungi-lesson__goal').textContent).toContain('3 stars without a wrong move');
    await playOnBoard(quietMove(start));
    expect(await message()).toContain('every move must attack the Marshal');
    expect(board.movable).toBeNull();
    await wait(950);
    // The wrong move is taken back, and does not count as a move.
    await until(() => board.movable === 'white');
    expect(find('.ligungi-lesson__goal').textContent).toContain('0 moves');

    await playOnBoard(mateIn1(start));
    expect(await message()).toBe('Well done!');
    expect(saved()).toEqual({ 'mate-general': 2 });
  });

  it("in a mate, forgets the checker's answer to a move made before starting over", async () => {
    const start = parseFen(exercise('mate-general').fen);
    await openSite('/lessons/mate/1');
    const onMove = board.onMove!;
    // The move goes out, and the player starts over before the mate checker answers it.
    await act(() => onMove(parseMove(quietMove(start))!));
    await click(button('Start over'));
    await settle(10);
    expect(document.querySelector('.ligungi-lesson__message')).toBeNull();
    await playOnBoard(mateIn1(start));
    await until(() => 'mate-general' in saved());
    expect(saved()).toEqual({ 'mate-general': 3 });
  });

  it('in a mate, takes back without a penalty a move nobody could check, and starts the checker only there', async () => {
    await openSite('/lessons/pieces/1');
    expect(workers.started).toEqual([]);
    const start = parseFen(exercise('mate-general').fen);
    await openSite('/lessons/mate/1');
    expect(workers.started).toHaveLength(1);
    workers.failing = true;
    await playOnBoard(mateIn1(start));
    expect(await message()).toBe('The move could not be checked. Try it again.');
    await until(() => board.movable === 'white');
    expect(board.fen).toBe(toFen(start));

    workers.failing = false;
    await playOnBoard(mateIn1(start));
    await until(() => 'mate-general' in saved());
    expect(saved()).toEqual({ 'mate-general': 3 });
  });

  it('in a longer mate, plays the defense and goes on to the next stage at the end', async () => {
    const start = parseFen(exercise('mate-two-archer').fen);
    const { first, after } = mateIn2(start);
    await openSite('/lessons/mate/5');
    await playOnBoard(first);
    expect(await message()).toBe('Right! Your opponent defends...');
    await wait(500);
    await until(() => document.querySelector('.ligungi-lesson__message') === null && board.movable === 'white');

    await playOnBoard(mateIn1(after));
    expect(await message()).toBe('Well done!');
    expect(saved()).toEqual({ 'mate-two-archer': 3 });
    const next = find('.ligungi-lesson__actions a');
    expect(next.textContent).toBe('Next stage');
    expect(next.getAttribute('href')).toBe(`/lessons/${LESSON_STAGES[LESSON_STAGES.findIndex((stage) => stage.id === 'mate') + 1]!.id}/1`);
  });

  it('in a trap, stops the board when the draft ends with the opponent able to move, and wins when it cannot', async () => {
    const index = LESSON_STAGES.find((stage) => stage.id === 'front')!.exercises.findIndex((candidate) => candidate.id === 'front-behind');
    await openSite(`/lessons/front/${index + 1}`);
    expect(board.movable).toBe('black');
    expect(button('Done (済み)')).toBeUndefined();
    for (const move of ['G*e7', 'L*a7']) await playOnBoard(move);
    expect(find('.ligungi-lesson__message').textContent).toBe('The draft is over and your opponent can still move. Restart and try again.');
    expect(board.movable).toBeNull();
    expect(saved()).toEqual({});

    await click(button('Start over'));
    expect(board.movable).toBe('black');
    for (const move of ['G*e8', 'L*a7']) await playOnBoard(move);
    expect(find('.ligungi-lesson__message').textContent).toBe('Well done!');
    expect(saved()).toEqual({ 'front-behind': 3 });
  });

  it('says when the goal is out of reach, and stops the board until the player starts over', async () => {
    await openSite('/lessons/hand/1');
    await playOnBoard('P*d3');
    expect(find('.ligungi-lesson__message').textContent).toBe('The goal is out of reach from here. Restart and try again.');
    expect(board.movable).toBeNull();
    expect(saved()).toEqual({});

    await click(button('Start over'));
    expect(document.querySelector('.ligungi-lesson__message')).toBeNull();
    await playOnBoard('P*e3');
    expect(saved()).toEqual({ 'hand-drop': 3 });
  });

  it('offers "done" only in the exercise about ending the draft', async () => {
    const index = LESSON_STAGES.find((stage) => stage.id === 'draft')!.exercises.findIndex((candidate) => candidate.goal.kind === 'finishDraft');
    await openSite(`/lessons/draft/${index + 1}`);
    await click(button('Done (済み)'));
    expect(find('.ligungi-lesson__message').textContent).toBe('Well done!');

    await openSite('/lessons/pieces/1');
    expect(button('Done (済み)')).toBeUndefined();
  });
});
