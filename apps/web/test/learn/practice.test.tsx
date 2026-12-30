// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PRACTICE_LEVEL, PRACTICE_POSITIONS, PRACTICE_SECTIONS } from '@ligungi/content';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, computer, find, findAll, openSite, pageText, resetSite, server, settle, workers } = await import('../support/site.tsx');
const { ALICE } = await import('../support/fixtures.ts');

beforeEach(resetSite);

/**
 * A short win, found with the engine: the Lancer attacks the Marshal, the computer's Marshal steps to d9 (its first
 * legal move, which the test makes it play), and the General mates.
 */
const ID = 'endgame-general-samurais';
const LINE = { first: 'e5e7', reply: 'e9d9', mate: 'a7c7' };
const NEXT = PRACTICE_POSITIONS[PRACTICE_POSITIONS.findIndex((position) => position.id === ID) + 1]!;

/** Waits out the computer's shortest thinking time. */
const think = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
  await settle();
};

const feedback = () => find('.ligungi-drill__feedback').textContent;
const saved = () => JSON.parse(localStorage.getItem('ligungi.practice') ?? '{}') as Record<string, number>;

describe('the practice positions', () => {
  it('lists every position by section, with the ones done in this browser', async () => {
    localStorage.setItem('ligungi.practice', JSON.stringify({ [ID]: 6, unknown: 2 }));
    await openSite('/practice');
    expect(findAll('.ligungi-practice__section')).toHaveLength(PRACTICE_SECTIONS.length);
    expect(findAll('.ligungi-practice__position')).toHaveLength(PRACTICE_POSITIONS.length);
    const done = findAll('.ligungi-practice__done');
    expect(done.map((tag) => tag.textContent)).toEqual(['Done in 6 moves']);
    expect(done[0]!.closest('a')?.getAttribute('href')).toBe(`/practice/${ID}`);
    expect(find('.ligungi-lessons__login a').getAttribute('href')).toBe('/login');
  });

  it('says so for a position that does not exist', async () => {
    await openSite('/practice/no-such-position');
    expect(pageText()).toContain('Position not found.');
  });
});

describe('a practice position', () => {
  it('plays against the computer at its strongest, and records the goal reached with the moves it took', async () => {
    computer.answer = () => LINE.reply;
    await openSite(`/practice/${ID}`);
    expect(find('.ligungi-drill .ligungi-game-info__status').textContent).toBe('Mate within 8 moves');
    expect(feedback()).toBe('Your move.');

    await playOnBoard(LINE.first);
    expect(feedback()).toBe('The computer is thinking...');
    expect(board.movable).toBeNull();
    expect(computer.requests).toHaveLength(1);
    expect(computer.requests[0]!.level).toBe(PRACTICE_LEVEL);
    await think();
    expect(feedback()).toBe('Your move.');
    expect(pageText()).toContain('Move 1 of 8');

    await playOnBoard(LINE.mate);
    expect(feedback()).toBe('Goal reached in 2 moves!');
    expect(saved()).toEqual({ [ID]: 2 });
    const next = find('.follow-up a');
    expect(next.textContent).toBe('Next position');
    expect(next.getAttribute('href')).toBe(`/practice/${NEXT.id}`);
  });

  it('starts over without the reply the computer was still thinking about', async () => {
    computer.answer = () => LINE.reply;
    await openSite(`/practice/${ID}`);
    await playOnBoard(LINE.first);
    await click(findAll('.follow-up button').find((button) => button.textContent === 'Start over'));
    await think();
    expect(feedback()).toBe('Your move.');
    expect(pageText()).toContain('Move 0 of 8');
    expect(board.movable).not.toBeNull();
  });

  it('says that the computer could not play, and asks it again', async () => {
    computer.answer = () => LINE.reply;
    await openSite(`/practice/${ID}`);
    workers.failing = true;
    await playOnBoard(LINE.first);
    await settle();
    expect(feedback()).toBe('The computer could not play its move.');
    workers.failing = false;
    await click(findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === 'Try again'));
    await think();
    expect(feedback()).toBe('Your move.');
    expect(pageText()).toContain('Move 1 of 8');
  });

  it('ends the search of a move it no longer waits for', async () => {
    await openSite(`/practice/${ID}`);
    await playOnBoard(LINE.first);
    expect(workers.started).toHaveLength(1);
    await click(findAll<HTMLButtonElement>('.follow-up button').find((element) => element.textContent?.trim() === 'Start over'));
    computer.answer = () => LINE.reply;
    await playOnBoard(LINE.first);
    // Another worker: the first one was still busy with the position given up.
    expect(workers.started).toHaveLength(2);
    await think();
    expect(feedback()).toBe('Your move.');
  });

  it('keeps the result on the account when signed in', async () => {
    computer.answer = () => LINE.reply;
    server.get('/api/practice/progress', {}).post('/api/practice/progress', { ok: true });
    await openSite(`/practice/${ID}`, { account: ALICE });
    expect(document.querySelector('.ligungi-lessons__login')).toBeNull();
    await playOnBoard(LINE.first);
    await think();
    await playOnBoard(LINE.mate);
    expect(server.callsTo('/api/practice/progress', 'POST').at(-1)?.body).toEqual({ results: { [ID]: 2 } });
    expect(localStorage.getItem('ligungi.practice')).toBeNull();
  });
});
