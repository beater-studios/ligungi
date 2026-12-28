// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { longestDefense, mateSolutions } from '@ligungi/bot';
import { applyMove, legalMoves, moveToString, parseFen, parseMove } from '@ligungi/engine';
import { PUZZLES } from '@ligungi/content/puzzles';
import type { Me, ModPuzzles, PuzzleAttemptResult, PuzzleDashboard, PuzzleView } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { puzzleEntry } from '../src/puzzles.ts';
import { solvesPuzzle } from '../src/puzzleJudge.ts';
import { makeModerator, openPuzzle, signup, solutionOf, solvePuzzle, useServer } from './helpers.ts';

const { start: startServer, client } = useServer();
const HOUR_MS = 60 * 60_000;
const solves = (id: string, moves: readonly string[]) => solvesPuzzle(puzzleEntry(id)!, moves);
const MATE_IN_2 = PUZZLES.find((puzzle) => puzzle.kind === 'mate' && puzzle.line.length === 3)!;

describe('the judge of puzzle solutions', () => {
  it('takes the stored solution of every puzzle', () => {
    expect(PUZZLES.filter((puzzle) => !solves(puzzle.id, solutionOf(puzzle))).map((puzzle) => puzzle.id)).toEqual([]);
  });

  it('refuses a solution cut short, with moves left over, with the replies in it, or with a wrong or illegal move', () => {
    const solution = solutionOf(MATE_IN_2);
    const other = legalMoves(parseFen(MATE_IN_2.fen)).map(moveToString);
    expect(solves(MATE_IN_2.id, [])).toBe(false);
    expect(solves(MATE_IN_2.id, solution.slice(0, 1))).toBe(false);
    expect(solves(MATE_IN_2.id, [...solution, solution[0]!])).toBe(false);
    expect(solves(MATE_IN_2.id, MATE_IN_2.line)).toBe(false);
    expect(solves(MATE_IN_2.id, ['nonsense', solution[1]!])).toBe(false);
    expect(other.filter((move) => solves(MATE_IN_2.id, [move]))).toEqual([]);
  });

  it('takes another mate, and a quiet move the puzzle lists', () => {
    const [puzzle, mate] = PUZZLES.filter((candidate) => candidate.kind === 'mate' && candidate.line.length === 3)
      .map((candidate) => {
        const last = candidate.line.slice(0, 2).reduce((position, text) => applyMove(position, parseMove(text)!), parseFen(candidate.fen));
        return [
          candidate,
          mateSolutions(last, 1)
            .map(moveToString)
            .find((text) => text !== candidate.line[2]),
        ] as const;
      })
      .find(([, text]) => text !== undefined)!;
    expect(solves(puzzle.id, [puzzle.line[0]!, mate!])).toBe(true);

    const listed = PUZZLES.find((candidate) => candidate.line.length === 5 && candidate.quiet?.[1]?.length)!;
    const quiet = listed.quiet![1]![0]!;
    const after = [listed.line[0]!, listed.line[1]!, quiet].reduce((position, text) => applyMove(position, parseMove(text)!), parseFen(listed.fen));
    const end = applyMove(after, longestDefense(after, 1)!);
    expect(solves(listed.id, [listed.line[0]!, quiet, moveToString(mateSolutions(end, 1)[0]!)])).toBe(true);
  });
});

describe('a try at a puzzle', () => {
  const setup = async () => {
    const clock = { now: Date.UTC(2026, 11, 1) };
    const server = await startServer({ now: () => clock.now });
    // Past the time a restarted server gives the puzzles it did not see open.
    clock.now += HOUR_MS;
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

  it('counts for a puzzle that was open when the server restarted', async () => {
    const clock = { now: Date.UTC(2026, 11, 1) };
    await startServer({ now: () => clock.now });
    clock.now += 60_000;
    const player = client();
    await signup(player, 'Komugi');
    const moves = solutionOf(PUZZLES[0]!);
    expect((await player.request('POST', `/api/puzzles/${PUZZLES[0]!.id}/attempt`, { win: true, moves })).data).toMatchObject({ counted: true });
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
    expect((await player.request('GET', '/api/mod/puzzles')).status).toBe(403);
  });
});
