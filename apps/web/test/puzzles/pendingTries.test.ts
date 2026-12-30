// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DailyPuzzleDays, PuzzleAttemptResult } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer, failure, status, unreachable } from '../support/server.ts';
import { ALICE, BOB } from '../support/fixtures.ts';

const server = new FakeServer();
globalThis.fetch = server.fetch;

const { flushTries, sendDailySolved, sendTry, waitingWins } = await import('../../src/puzzles/pendingTries.ts');

const KEY = 'ligungi.puzzleTriesPending';
const DAY_MS = 86_400_000;
const MOVES = ['g7h8'];
const TAKEN: PuzzleAttemptResult = {
  win: true,
  rating: { rating: 1512, provisional: false, games: 20 },
  change: 12,
  counted: true,
  timed: true,
  easy: false,
  invite: null,
};
const DAYS: DailyPuzzleDays = { recent: [], streak: 1, best: 1, attempt: null };

const today = () => new Date().toISOString().slice(0, 10);
const win = (puzzle: string, overrides: object = {}) => ({ user: ALICE.id, kind: 'try', puzzle, moves: MOVES, day: null, at: Date.now(), ...overrides });
const keep = (entries: readonly unknown[]) => localStorage.setItem(KEY, JSON.stringify(entries));
const kept = (): Array<{ puzzle: string }> => JSON.parse(localStorage.getItem(KEY) ?? '[]') as Array<{ puzzle: string }>;
const asked = () => server.calls.map((call) => call.path);

beforeEach(() => {
  server.clear();
  localStorage.clear();
});

describe('the tries waiting to reach the account', () => {
  it('sends a try at once and answers with what the server said', async () => {
    server.post('/api/puzzles/:id/attempt', TAKEN);
    expect(await sendTry(ALICE.id, 'aaaa0001', MOVES)).toEqual({ status: 'sent', answer: TAKEN });
    expect(server.calls.map((call) => call.body)).toEqual([{ account: ALICE.id, win: true, moves: MOVES }]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('keeps what cannot go now, with everything after it, in the order it was made', async () => {
    for (const answer of [
      unreachable,
      failure(401, 'loginRequired'),
      failure(403, 'emailUnverified'),
      failure(408, 'timeout'),
      failure(429, 'tooManyAttempts'),
      failure(503, 'unavailable'),
      // What a hotspot or a proxy in the way answers.
      status(400),
      status(404),
      'a sign-in page',
      { portal: 'sign in' },
      [],
    ]) {
      server.clear();
      localStorage.clear();
      server.post('/api/puzzles/:id/attempt', answer);
      expect(await sendTry(ALICE.id, 'aaaa0001', null)).toEqual({ status: 'kept' });
      expect(await sendTry(ALICE.id, 'aaaa0001', MOVES)).toEqual({ status: 'kept' });
      expect(await sendTry(ALICE.id, 'aaaa0002', MOVES)).toEqual({ status: 'kept' });
      // Only the oldest is asked again: the others wait for it.
      expect(server.calls.map((call) => [call.path, call.body])).toEqual(Array(3).fill(['/api/puzzles/aaaa0001/attempt', { account: ALICE.id, win: false }]));
      expect(kept()).toMatchObject([
        { user: ALICE.id, kind: 'try', puzzle: 'aaaa0001', moves: null, day: null },
        { user: ALICE.id, kind: 'try', puzzle: 'aaaa0001', moves: MOVES, day: null },
        { user: ALICE.id, kind: 'try', puzzle: 'aaaa0002', moves: MOVES, day: null },
      ]);
      expect(waitingWins(ALICE.id)).toEqual(['aaaa0001', 'aaaa0002']);
    }

    server.clear();
    server.post('/api/puzzles/:id/attempt', TAKEN);
    await flushTries(ALICE.id);
    expect(server.calls.map((call) => [call.path, call.body])).toEqual([
      ['/api/puzzles/aaaa0001/attempt', { account: ALICE.id, win: false }],
      ['/api/puzzles/aaaa0001/attempt', { account: ALICE.id, win: true, moves: MOVES }],
      ['/api/puzzles/aaaa0002/attempt', { account: ALICE.id, win: true, moves: MOVES }],
    ]);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(waitingWins(ALICE.id)).toEqual([]);
  });

  it('drops an entry the server refuses for good, tells why, and goes on with the next', async () => {
    keep([win('aaaa0001'), win('aaaa0002'), win('aaaa0003')]);
    server
      .post('/api/puzzles/:id/attempt', TAKEN)
      .post('/api/puzzles/aaaa0001/attempt', failure(400, 'invalidPuzzle'))
      .post('/api/puzzles/aaaa0002/attempt', failure(409, 'puzzleNotTried'))
      .post('/api/puzzles/aaaa0003/attempt', failure(422, 'invalidPuzzle'));
    expect(await sendTry(ALICE.id, 'aaaa0004', MOVES)).toEqual({ status: 'sent', answer: TAKEN });
    expect(asked()).toEqual(['aaaa0001', 'aaaa0002', 'aaaa0003', 'aaaa0004'].map((id) => `/api/puzzles/${id}/attempt`));
    expect(localStorage.getItem(KEY)).toBeNull();

    // The fake server answers 404 where no route is set, as the real one for a puzzle that left the collection.
    server.clear();
    expect(await sendTry(ALICE.id, 'aaaa0005', MOVES)).toMatchObject({ status: 'refused', error: { status: 404 } });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('never sends the entries of another account, and leaves them where they are', async () => {
    keep([win('aaaa0001', { user: BOB.id }), win('aaaa0002'), win('aaaa0003', { user: BOB.id })]);
    server.post('/api/puzzles/:id/attempt', TAKEN);
    expect(waitingWins(ALICE.id)).toEqual(['aaaa0002']);
    await flushTries(ALICE.id);
    expect(asked()).toEqual(['/api/puzzles/aaaa0002/attempt']);
    expect(kept().map((entry) => entry.puzzle)).toEqual(['aaaa0001', 'aaaa0003']);

    // A try of the account in use goes out past them.
    expect(await sendTry(ALICE.id, 'aaaa0004', null)).toMatchObject({ status: 'sent' });
    expect(kept().map((entry) => entry.puzzle)).toEqual(['aaaa0001', 'aaaa0003']);
    expect(waitingWins(BOB.id)).toEqual(['aaaa0001', 'aaaa0003']);
  });

  it('sends the puzzle of the day solved today, and drops one of an earlier day without asking', async () => {
    const yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
    keep([win('aaaa0001', { kind: 'daily', day: yesterday, at: Date.now() - DAY_MS })]);
    server.post('/api/puzzles/daily/solved', DAYS);
    await flushTries(ALICE.id);
    expect(server.calls).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();

    expect(await sendDailySolved(ALICE.id, 'aaaa0002', MOVES, yesterday)).toEqual({ status: 'dropped' });
    expect(server.calls).toEqual([]);
    expect(await sendDailySolved(ALICE.id, 'aaaa0002', MOVES, today())).toEqual({ status: 'sent', answer: null });
    expect(server.calls.map((call) => [call.path, call.body])).toEqual([['/api/puzzles/daily/solved', { account: ALICE.id, id: 'aaaa0002', moves: MOVES }]]);
    expect(localStorage.getItem(KEY)).toBeNull();
    // A day solved is not a puzzle solved: the try says that.
    keep([win('aaaa0003', { kind: 'daily', day: today() })]);
    expect(waitingWins(ALICE.id)).toEqual([]);
  });

  it('drops what it reads back that is malformed or too old', async () => {
    const good = win('aaaa0009');
    keep([
      null,
      'text',
      [],
      { ...good, user: '' },
      { ...good, user: 7 },
      { ...good, kind: 'run' },
      { ...good, puzzle: '../account' },
      { ...good, puzzle: undefined },
      { ...good, moves: [] },
      { ...good, moves: ['g7h8', 3] },
      { ...good, moves: ['not a move'] },
      { ...good, moves: Array(40).fill('g7h8') },
      { ...good, day: today() },
      { ...good, kind: 'daily', day: 'today' },
      { ...good, kind: 'daily', moves: null, day: today() },
      { ...good, at: '5' },
      { ...good, at: 1.5 },
      { ...good, at: Date.now() - 31 * DAY_MS, puzzle: 'aaaa0007' },
      { ...good, at: Date.now() + 31 * DAY_MS, puzzle: 'aaaa0006' },
      { ...good, at: Date.now() - 29 * DAY_MS, puzzle: 'aaaa0008', extra: 'left out' },
      good,
    ]);
    expect(waitingWins(ALICE.id)).toEqual(['aaaa0008', 'aaaa0009']);
    server.post('/api/puzzles/aaaa0008/attempt', TAKEN).post('/api/puzzles/aaaa0009/attempt', unreachable);
    await flushTries(ALICE.id);
    expect(asked()).toEqual(['/api/puzzles/aaaa0008/attempt', '/api/puzzles/aaaa0009/attempt']);
    // What is written back holds only what was understood.
    expect(kept()).toEqual([good]);

    localStorage.setItem(KEY, '{not json');
    expect(waitingWins(ALICE.id)).toEqual([]);
    keep([{ ...good, at: Date.now() - 29 * DAY_MS, puzzle: 'aaaa0008', extra: 'left out' }]);
    expect(await sendTry(BOB.id, 'aaaa0001', null)).toEqual({ status: 'refused', error: expect.objectContaining({ status: 404 }) });
    expect(kept()).toEqual([expect.not.objectContaining({ extra: 'left out' })]);
  });

  it('keeps at most 200 entries, the newest', async () => {
    const at = Date.now() - 1000;
    keep(Array.from({ length: 205 }, (_, index) => win(`p${index}`, { at: at + index })));
    expect(waitingWins(ALICE.id)).toHaveLength(200);
    expect(waitingWins(ALICE.id)[0]).toBe('p5');
    server.post('/api/puzzles/:id/attempt', unreachable);
    expect(await sendTry(ALICE.id, 'aaaa0001', MOVES)).toEqual({ status: 'kept' });
    expect(kept()).toHaveLength(200);
    expect([kept()[0]?.puzzle, kept().at(-1)?.puzzle]).toEqual(['p6', 'aaaa0001']);
  });

  it('leaves out the win of a puzzle whose lost try is too old or past the limit', async () => {
    const now = Date.now();
    keep([win('aaaa0001', { moves: null, at: now - 31 * DAY_MS }), win('aaaa0001', { at: now - 29 * DAY_MS }), win('aaaa0002')]);
    expect(waitingWins(ALICE.id)).toEqual(['aaaa0002']);
    keep([win('aaaa0001', { moves: null }), win('aaaa0001'), ...Array.from({ length: 199 }, (_, index) => win(`p${index}`))]);
    expect(waitingWins(ALICE.id)).toHaveLength(199);
    expect(waitingWins(ALICE.id)).not.toContain('aaaa0001');
  });

  it('stops waiting for a request that is never answered', async () => {
    vi.useFakeTimers();
    try {
      server.post('/api/puzzles/:id/attempt', () => new Promise(() => undefined));
      const sent = sendTry(ALICE.id, 'aaaa0001', MOVES);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await sent).toEqual({ status: 'kept' });
      expect(kept()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not put back what another tab took out while a request was on its way', async () => {
    const other = win('aaaa0003', { at: Date.now() + 5 });
    keep([win('aaaa0001'), win('aaaa0002', { at: Date.now() + 1 })]);
    server.post('/api/puzzles/:id/attempt', (_, { id = '' }) => {
      // The other tab sent both meanwhile and kept a try of its own.
      if (id === 'aaaa0001') keep([other]);
      return TAKEN;
    });
    await flushTries(ALICE.id);
    expect(kept()).toEqual([other]);
  });

  it('sends a try, keeps it while the page is open and sends it again in order when the browser cannot store anything', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    try {
      server.post('/api/puzzles/:id/attempt', unreachable);
      expect(await sendTry(ALICE.id, 'aaaa0001', null)).toEqual({ status: 'kept' });
      expect(await sendTry(ALICE.id, 'aaaa0001', MOVES)).toEqual({ status: 'kept' });
      expect(waitingWins(ALICE.id)).toEqual(['aaaa0001']);

      server.clear();
      server.post('/api/puzzles/:id/attempt', TAKEN);
      expect(await sendTry(ALICE.id, 'aaaa0002', MOVES)).toEqual({ status: 'sent', answer: TAKEN });
      expect(server.calls.map((call) => [call.path, call.body])).toEqual([
        ['/api/puzzles/aaaa0001/attempt', { account: ALICE.id, win: false }],
        ['/api/puzzles/aaaa0001/attempt', { account: ALICE.id, win: true, moves: MOVES }],
        ['/api/puzzles/aaaa0002/attempt', { account: ALICE.id, win: true, moves: MOVES }],
      ]);
      expect(waitingWins(ALICE.id)).toEqual([]);
    } finally {
      setItem.mockRestore();
    }
  });
});
