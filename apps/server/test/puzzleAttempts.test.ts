// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { judgeMove, puzzleInfo, startPuzzle, type Puzzle } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import { applyMove, hasLegalMove, legalMoves, moveToString } from '@ligungi/engine';
import { DAY_MS, type Me, type ModPuzzles, type PuzzleAttemptResult, type PuzzleDashboard, type PuzzleView } from '@ligungi/protocol';
import { describe, expect, it, onTestFinished } from 'vitest';
import { sweepLeftovers } from '../src/leftovers.ts';
import { Client, makeModerator, openPuzzle, signup, solutionOf, solvePuzzle, useServer } from './helpers.ts';

const { start: startServer, client } = useServer();
const HOUR_MS = 60 * 60_000;
const MATE_IN_2 = PUZZLES.find((puzzle) => puzzle.kind === 'mate' && puzzle.line.length === 3)!;

describe('a try at a puzzle', () => {
  const setup = async () => {
    const clock = { now: Date.UTC(2026, 11, 1) };
    const server = await startServer({ now: () => clock.now });
    const player = client();
    await signup(player, 'Meruem');
    const attempt = (id: string, body: unknown) => player.request<PuzzleAttemptResult & { code?: string }>('POST', `/api/puzzles/${id}/attempt`, body);
    return { clock, server, player, attempt };
  };

  it('is won only with the moves that solve it, and a refused one is not recorded', async () => {
    const { clock, player, attempt } = await setup();
    await openPuzzle(player, MATE_IN_2);
    clock.now += 10_000;
    for (const body of [{ win: true }, { win: true, moves: [] }, { win: true, moves: [1] }, { win: true, moves: [solutionOf(MATE_IN_2)[0]] }])
      expect((await attempt(MATE_IN_2.id, body)).data.code).toBe('invalidPuzzle');
    expect((await attempt(MATE_IN_2.id, { win: true, moves: solutionOf(MATE_IN_2) })).data).toMatchObject({ win: true, counted: true, timed: true });
  });

  it('is won with another way to force the win, and answers at once however hard the mate', async () => {
    const { clock, player, attempt } = await setup();
    const puzzle = PUZZLES.find((candidate) => candidate.id === 'a3a122ae')!;
    await openPuzzle(player, puzzle);
    clock.now += 10_000;
    expect((await attempt(puzzle.id, { win: true, moves: ['h7g7='] })).data.code).toBe('invalidPuzzle');
    const judged = judgeMove(puzzle, startPuzzle(puzzle), 'h7g7=')!;
    const last = legalMoves(judged.next!.position).find((move) => !hasLegalMove(applyMove(judged.next!.position, move)))!;
    expect((await attempt(puzzle.id, { win: true, moves: ['h7g7=', moveToString(last)] })).data).toMatchObject({ win: true, counted: true });
  });

  it('is refused, and not recorded, when it was made with another account than the one signed in', async () => {
    const { player, attempt } = await setup();
    const other = client();
    await signup(other, 'Wing');
    const accountOf = async (who: typeof player) => (await who.request<Me>('GET', '/api/me')).data.user!.id;
    const [mine, theirs] = [await accountOf(player), await accountOf(other)];
    await openPuzzle(player, MATE_IN_2);
    expect((await attempt(MATE_IN_2.id, { account: theirs, win: false })).data.code).toBe('loginRequired');
    const daily = { account: theirs, id: MATE_IN_2.id, moves: solutionOf(MATE_IN_2) };
    expect((await player.request('POST', '/api/puzzles/daily/solved', daily)).status).toBe(401);
    expect((await attempt(MATE_IN_2.id, { account: mine, win: false })).data).toMatchObject({ win: false, counted: true });
  });

  it('is kept without rating when solved faster than anyone could, or never opened', async () => {
    const { clock, player, attempt } = await setup();
    const [quick, unopened, reopened] = PUZZLES.filter((puzzle) => puzzle !== MATE_IN_2);
    await openPuzzle(player, quick!);
    clock.now += 300;
    const untimed = { win: true, counted: false, timed: false, change: 0, invite: null, rating: { games: 0 } };
    expect((await attempt(quick!.id, { win: true, moves: solutionOf(quick!) })).data).toMatchObject(untimed);
    expect((await attempt(unopened!.id, { win: true, moves: solutionOf(unopened!) })).data).toMatchObject(untimed);
    expect((await player.request<string[]>('GET', '/api/puzzles/solved')).data.sort()).toEqual([quick!.id, unopened!.id].sort());
    // Opening it again does not start the time over.
    await openPuzzle(player, reopened!);
    clock.now += 10_000;
    await openPuzzle(player, reopened!);
    expect((await attempt(reopened!.id, { win: true, moves: solutionOf(reopened!) })).data).toMatchObject({ counted: true, timed: true });
  });

  it('keeps a puzzle lost at the first try as solved once solved later, without touching the rating', async () => {
    const { clock, player, attempt } = await setup();
    await openPuzzle(player, MATE_IN_2);
    clock.now += 10_000;
    const lost = (await attempt(MATE_IN_2.id, { win: false })).data;
    expect(lost).toMatchObject({ win: false, counted: true });
    expect((await player.request<string[]>('GET', '/api/puzzles/solved')).data).toEqual([]);
    expect((await attempt(MATE_IN_2.id, { win: true, moves: [solutionOf(MATE_IN_2)[0]] })).data.code).toBe('invalidPuzzle');
    clock.now += 10_000;
    const later = (await attempt(MATE_IN_2.id, { win: true, moves: solutionOf(MATE_IN_2) })).data;
    expect(later).toMatchObject({ win: true, counted: false, timed: true, change: 0, rating: lost.rating });
    expect((await player.request<string[]>('GET', '/api/puzzles/solved')).data).toEqual([MATE_IN_2.id]);
    const dashboard = (await player.request<PuzzleDashboard>('GET', '/api/puzzles/dashboard')).data;
    expect(dashboard.history).toMatchObject([{ id: MATE_IN_2.id, win: false }]);
  });

  it('counts for a puzzle that was open when the server restarted, and for no other', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const clock = { now: Date.UTC(2026, 11, 1) };
    const settings = { now: () => clock.now, databasePath: join(dir, 'test.db') };
    const before = await startServer(settings);
    const player = client();
    await signup(player, 'Komugi');
    const [open, never] = PUZZLES;
    await openPuzzle(player, open!);
    await before.close();
    clock.now += 60_000;
    const after = await startServer(settings);
    const back = Object.assign(new Client(after.base), { cookie: player.cookie });
    const attempt = async (puzzle: Puzzle) => (await back.request('POST', `/api/puzzles/${puzzle.id}/attempt`, { win: true, moves: solutionOf(puzzle) })).data;
    expect(await attempt(open!)).toMatchObject({ counted: true, timed: true });
    expect(await attempt(never!)).toMatchObject({ counted: false, timed: false });
  });

  it('lost on a puzzle never opened changes no rating, and leaves its first try to come', async () => {
    const { clock, server, player, attempt } = await setup();
    expect((await attempt(MATE_IN_2.id, { win: false })).data).toMatchObject({ win: false, counted: false, timed: false, change: 0, rating: { games: 0 } });
    expect(server.app.db.prepare('select count(*) as n from puzzle_stats').get()).toEqual({ n: 0 });
    expect(await solvePuzzle(player, clock, MATE_IN_2)).toMatchObject({ win: true, counted: true });
  });

  it('forgets when a puzzle was opened once it is tried, tells the player which ones wait, and drops old ones', async () => {
    const { clock, server, player } = await setup();
    const [tried, waiting] = PUZZLES;
    await openPuzzle(player, waiting!);
    await solvePuzzle(player, clock, tried!);
    const copy = (await player.request<{ puzzles: { opened: unknown[] } }>('GET', '/api/account/export')).data;
    expect(copy.puzzles.opened).toEqual([{ puzzle: waiting!.id, date: '2026-12-01T00:00:00.000Z' }]);
    sweepLeftovers(server.app.db, clock.now + 29 * DAY_MS);
    expect(server.app.db.prepare('select count(*) as n from puzzle_openings').get()).toEqual({ n: 1 });
    sweepLeftovers(server.app.db, clock.now + 31 * DAY_MS);
    expect(server.app.db.prepare('select count(*) as n from puzzle_openings').get()).toEqual({ n: 0 });
  });

  it('can be followed by a vote, which only its player and, as a count, the moderators see', async () => {
    const { clock, server, player } = await setup();
    const [first, second] = PUZZLES;
    const [other, mod] = [client(), client()];
    await signup(other, 'Youpi');
    await signup(mod, 'Netero');
    makeModerator(server, 'Netero');
    const vote = (c: typeof player, id: string, value: unknown) => c.request<{ code?: string }>('POST', `/api/puzzles/${id}/vote`, { vote: value });
    const seen = async (c: typeof player) => (await c.request<PuzzleView>('GET', `/api/puzzles/${first!.id}`)).data.vote;
    const disliked = async () => (await mod.request<ModPuzzles>('GET', '/api/mod/puzzles')).data.disliked;

    expect((await vote(player, first!.id, 'up')).data.code).toBe('puzzleNotTried');
    for (const c of [player, other]) for (const puzzle of [first!, second!]) await solvePuzzle(c, clock, puzzle);
    expect(await seen(player)).toBeNull();
    expect((await vote(player, first!.id, 'down')).data).toEqual({ vote: 'down' });
    expect(await seen(player)).toBe('down');
    expect(await seen(other)).toBeNull();
    expect(await seen(client())).toBeNull();
    await vote(other, first!.id, 'up');
    for (const c of [player, other]) await vote(c, second!.id, 'down');
    expect(await disliked()).toEqual([
      { id: second!.id, up: 0, down: 2 },
      { id: first!.id, up: 1, down: 1 },
    ]);

    // Changed to the other, and taken back.
    await vote(player, first!.id, 'up');
    await vote(other, second!.id, null);
    expect(await disliked()).toEqual([{ id: second!.id, up: 0, down: 1 }]);
    expect((await vote(player, first!.id, 'sideways')).data.code).toBe('invalidPuzzle');
    expect((await vote(player, 'ffffffff', 'up')).status).toBe(404);
    expect((await vote(client(), first!.id, 'up')).status).toBe(401);

    const copy = (await player.request<{ puzzles: { votes: Array<{ puzzle: string; vote: string }> } }>('GET', '/api/account/export')).data;
    expect(copy.puzzles.votes.map(({ puzzle, vote: value }) => [puzzle, value]).sort()).toEqual(
      [
        [first!.id, 'up'],
        [second!.id, 'down'],
      ].sort(),
    );
    await player.request('POST', '/api/account/delete', { password: 'segredo123' });
    expect(await disliked()).toEqual([]);
  });

  it('leaves an established rating as it was on a puzzle far below it, won or lost, and moves the puzzle', async () => {
    const { clock, server, player, attempt } = await setup();
    const db = server.app.db;
    const [won, lost, close, provisional] = PUZZLES.filter((puzzle) => puzzle !== MATE_IN_2);
    const rate = (rating: number, deviation: number) => db.prepare('update puzzle_ratings set rating = ?, deviation = ?').run(rating, deviation);
    const startOf = (puzzle: Puzzle) => puzzleInfo(puzzle).startRating;
    await solvePuzzle(player, clock, MATE_IN_2);

    rate(startOf(won!) + 400, 80);
    expect(await solvePuzzle(player, clock, won!)).toMatchObject({
      win: true,
      counted: true,
      easy: true,
      change: 0,
      rating: { rating: startOf(won!) + 400, games: 2 },
    });
    const stats = db.prepare('select rating, plays, wins from puzzle_stats where puzzle_id = ?').get(won!.id) as {
      rating: number;
      plays: number;
      wins: number;
    };
    expect(stats).toMatchObject({ plays: 1, wins: 1 });
    expect(stats.rating).toBeLessThan(startOf(won!));

    rate(startOf(lost!) + 400, 80);
    await openPuzzle(player, lost!);
    expect((await attempt(lost!.id, { win: false })).data).toMatchObject({ win: false, counted: true, easy: true, change: 0 });

    rate(startOf(close!) + 399, 80);
    expect(await solvePuzzle(player, clock, close!)).toMatchObject({ counted: true, easy: false, change: expect.toSatisfy((change: number) => change > 0) });
    // A rating still provisional learns from every puzzle.
    rate(startOf(provisional!) + 600, 200);
    expect(await solvePuzzle(player, clock, provisional!)).toMatchObject({ easy: false, change: expect.toSatisfy((change: number) => change > 0) });
  });

  it('is limited per minute', async () => {
    const { attempt } = await setup();
    for (let i = 0; i < 40; i++) await attempt(MATE_IN_2.id, { win: true });
    expect((await attempt(MATE_IN_2.id, { win: true })).data.code).toBe('tooManyAttempts');
  });

  it('shows the moderators, and nobody else, who solves many in a very short time', async () => {
    const { clock, server, player } = await setup();
    const mod = client();
    await signup(mod, 'Netero');
    makeModerator(server, 'Netero');
    const steady = client();
    await signup(steady, 'Knov');
    for (const puzzle of PUZZLES.slice(0, 10)) await solvePuzzle(steady, clock, puzzle, 20_000);
    for (const puzzle of PUZZLES.slice(0, 10)) await solvePuzzle(player, clock, puzzle, 3000);
    const until = clock.now;
    clock.now += HOUR_MS;
    const { data } = await mod.request<ModPuzzles>('GET', '/api/mod/puzzles');
    expect(data.fast).toEqual([{ user: { id: expect.any(String), name: 'Meruem' }, solved: 10, seconds: 27, at: until }]);
    // Far below an established rating the same run says nothing: anyone goes fast through easy puzzles.
    server.app.db.prepare('update puzzle_attempts set rating = rating + 1000').run();
    expect((await mod.request<ModPuzzles>('GET', '/api/mod/puzzles')).data.fast).toHaveLength(1);
    server.app.db.prepare('update puzzle_ratings set deviation = 80').run();
    expect((await mod.request<ModPuzzles>('GET', '/api/mod/puzzles')).data.fast).toEqual([]);
    expect((await player.request('GET', '/api/mod/puzzles')).status).toBe(403);
  });
});
