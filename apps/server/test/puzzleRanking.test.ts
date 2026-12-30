// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PUZZLES } from '@ligungi/content/puzzles';
import { DAY_MS, type PuzzleAttemptResult, type PuzzleRankingView } from '@ligungi/protocol';
import { describe, expect, it } from 'vitest';
import { PERMANENT_SUSPENSION } from '../src/moderation.ts';
import { openPuzzle, signup, solvePuzzle, useServer, type Client } from './helpers.ts';

const { start: startServer, client } = useServer();

const ranking = async (c: Client) => (await c.request<PuzzleRankingView>('GET', '/api/ranking/puzzles')).data;
const join = (c: Client, puzzleRanking: unknown = true) =>
  c.request<{ puzzleRanking: boolean; code?: string }>('POST', '/api/account/settings', { puzzleRanking });

const setup = async () => {
  const clock = { now: Date.UTC(2026, 11, 1) };
  const server = await startServer({ now: () => clock.now });
  /** A player who tried puzzles, the first `wins` of them solved; their rating is then set, established. */
  const player = async (name: string, rating: number, wins: number, losses = 0): Promise<Client> => {
    // Signups are limited per minute and address.
    clock.now += 60_000;
    const c = client();
    await signup(c, name);
    for (const [i, puzzle] of PUZZLES.slice(0, wins + losses).entries()) {
      if (i < wins) await solvePuzzle(c, clock, puzzle);
      else {
        await openPuzzle(c, puzzle);
        await c.request('POST', `/api/puzzles/${puzzle.id}/attempt`, { win: false });
      }
    }
    server.app.db.prepare('update puzzle_ratings set rating = ?, deviation = 80 where user_id = (select id from users where username = ?)').run(rating, name);
    return c;
  };
  return { clock, server, player };
};

describe('the puzzle ranking', () => {
  it('shows only who chose to be there, by rating and by puzzles solved, and to everyone their own place', async () => {
    const { player } = await setup();
    const [netero, ging, cheadle] = [await player('Netero', 1900, 2), await player('Ging', 1700, 3, 1), await player('Cheadle', 1600, 1)];
    expect(await ranking(client())).toEqual({ byRating: [], bySolved: [], you: null });
    await join(ging);
    await join(cheadle);

    const view = await ranking(client());
    expect(view.byRating.map((row) => [row.rank, row.user.name, row.rating, row.solved, row.tries])).toEqual([
      [1, 'Ging', 1700, 3, 4],
      [2, 'Cheadle', 1600, 1, 1],
    ]);
    expect(view.bySolved.map((row) => [row.rank, row.user.name, row.solved])).toEqual([
      [1, 'Ging', 3],
      [2, 'Cheadle', 1],
    ]);
    expect(view.bySolved[0]).not.toHaveProperty('rating');
    // Netero is on neither table, and only Netero is told the place they would take.
    expect(JSON.stringify(view)).not.toContain('Netero');
    expect((await ranking(netero)).you).toEqual({ joined: false, rating: 1900, provisional: false, place: 1, solved: 2, solvedPlace: 2 });
    expect((await ranking(netero)).byRating.map((row) => row.user.name)).toEqual(['Ging', 'Cheadle']);
    expect((await ranking(cheadle)).you).toMatchObject({ joined: true, place: 2, solvedPlace: 2 });

    expect((await join(ging, false)).data.puzzleRanking).toBe(false);
    expect((await ranking(client())).byRating.map((row) => row.user.name)).toEqual(['Cheadle']);
    expect((await join(ging, 'yes')).data.code).toBe('invalidPuzzleRanking');
  });

  it('asks once, after a solved puzzle, whoever would be in the top 10', async () => {
    const { clock, player } = await setup();
    const ging = await player('Ging', 1700, 2);
    const solve = async (c: Client, index: number) => (await solvePuzzle(c, clock, PUZZLES[index]!)).invite;
    expect((await ging.request<PuzzleAttemptResult>('POST', `/api/puzzles/${PUZZLES[10]!.id}/attempt`, { win: false })).data.invite).toBeNull();
    expect(await solve(ging, 11)).toBe(1);
    // Trying it again counts for nothing, and asks nothing.
    expect(await solve(ging, 11)).toBeNull();
    await join(ging, false);
    expect(await solve(ging, 12)).toBeNull();

    const newcomer = client();
    await signup(newcomer, 'Zepile');
    expect(await solve(newcomer, 0)).toBeNull();
    expect((await ranking(newcomer)).you).toMatchObject({ provisional: true, place: null, solved: 1, solvedPlace: 1 });

    // Ten players ahead: nothing to ask.
    for (let i = 0; i < 10; i++) await join(await player(`Hunter${i}`, 1800 + i, 1));
    const late = await player('Pokkle', 1200, 1);
    expect(await solve(late, 5)).toBeNull();
    const view = await ranking(late);
    expect(view.byRating).toHaveLength(10);
    expect(view.you!.place).toBe(11);
  });

  it('leaves out the banned, the away, and the puzzles solved without an account', async () => {
    const { clock, server, player } = await setup();
    const [ging, pariston] = [await player('Ging', 1700, 2), await player('Pariston', 1900, 2)];
    await join(ging);
    await join(pariston);
    server.app.db.prepare("update users set suspended_until = ? where username = 'Pariston'").run(PERMANENT_SUSPENSION);
    // Solved too fast to be vouched for: kept as solved, without a rating.
    const gingId = (server.app.db.prepare("select id from users where username = 'Ging'").get() as { id: string }).id;
    const unrated = server.app.db.prepare('insert into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at) values (?, ?, 1, null, null, ?)');
    for (const puzzle of PUZZLES.slice(20, 30)) unrated.run(gingId, puzzle.id, clock.now);
    const view = await ranking(ging);
    expect(view.byRating.map((row) => [row.user.name, row.solved])).toEqual([['Ging', 2]]);
    expect(view.you!.solved).toBe(2);

    clock.now += 31 * DAY_MS;
    expect(await ranking(ging)).toMatchObject({
      byRating: [],
      bySolved: [],
      you: { joined: true, place: null, provisional: false, solved: 0, solvedPlace: null },
    });
    await solvePuzzle(ging, clock, PUZZLES[15]!);
    expect((await ranking(ging)).you).toMatchObject({ place: 1, solved: 1 });
  });
});
