// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyMove, initialPosition, parseMove, toFen } from '@ligungi/engine';
import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_MAX,
  type ActivityView,
  type DailyPuzzle,
  type DailyPuzzleDays,
  type ExplorerView,
  type PlayerPuzzle,
  type PuzzleAttemptResult,
  type PuzzleDashboard,
  type PuzzleRunsView,
  type PuzzleView,
} from '@ligungi/protocol';
import { LESSON_EXERCISES, PRACTICE_POSITIONS, puzzleInfo } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import { KEEP_PAST_DAILY_DAYS, PAST_DAILY_PUZZLES } from '../src/daily-history.ts';
import { openDatabase } from '../src/db.ts';
import { PuzzleStore } from '../src/puzzles.ts';
import { openPuzzle, signup, solutionOf, solvePuzzle, useServer, type TestServer } from './helpers.ts';

const { start: startServer, client } = useServer();
let server: TestServer | undefined;
const HOUR_MS = 60 * 60_000;

describe('puzzles', () => {
  it('rates the first try of each puzzle, picks the next one and the daily one, and keeps a dashboard', async () => {
    const clock = { now: Date.now() };
    server = await startServer({ now: () => clock.now });
    const a = client();
    const [first, second] = PUZZLES;
    expect((await a.request('POST', `/api/puzzles/${first!.id}/attempt`, { win: true })).status).toBe(401);
    expect((await a.request('GET', '/api/puzzles/ffffffff')).status).toBe(404);
    // Without an account the next puzzle skips the ones the browser solved.
    const guestNext = (await a.request<{ id: string }>('GET', `/api/puzzles/next?exclude=${first!.id}`)).data.id;
    expect(guestNext).not.toBe(first!.id);
    await signup(a, 'Knuckle');
    expect((await a.request<PuzzleView>('GET', `/api/puzzles/${first!.id}`)).data).toMatchObject({ id: first!.id, plays: 0, attempt: null });

    const won = await solvePuzzle(a, clock, first!);
    expect(won).toMatchObject({ win: true, counted: true, rating: { games: 1 } });
    expect(won.change).toBeGreaterThan(0);
    // Only the first try counts.
    expect((await a.request<PuzzleAttemptResult>('POST', `/api/puzzles/${first!.id}/attempt`, { win: false })).data).toMatchObject({
      counted: false,
      change: 0,
    });
    await openPuzzle(a, second!);
    const lost = (await a.request<PuzzleAttemptResult>('POST', `/api/puzzles/${second!.id}/attempt`, { win: false })).data;
    expect(lost.change).toBeLessThan(0);
    expect((await a.request<PuzzleView>('GET', `/api/puzzles/${first!.id}`)).data).toMatchObject({ plays: 1, attempt: { win: true } });
    expect((await a.request('POST', `/api/puzzles/${first!.id}/attempt`, { win: 'yes' })).data).toMatchObject({ code: 'invalidPuzzle' });

    const next = (await a.request<{ id: string }>('GET', '/api/puzzles/next?theme=mateIn1')).data.id;
    expect([first!.id, second!.id]).not.toContain(next);
    expect(puzzleInfo(PUZZLES.find((puzzle) => puzzle.id === next)!).themes).toContain('mateIn1');

    const daily = (await a.request<{ id: string; day: string }>('GET', '/api/puzzles/daily')).data;
    expect((await client().request<{ id: string }>('GET', '/api/puzzles/daily')).data.id).toBe(daily.id);

    const dashboard = (await a.request<PuzzleDashboard>('GET', '/api/puzzles/dashboard')).data;
    expect(dashboard.rating.games).toBe(2);
    expect(dashboard.history.map((entry) => [entry.id, entry.win])).toEqual([
      [first!.id, true],
      [second!.id, false],
    ]);

    // Puzzles solved without an account never come into it: the account counts only what it solved itself.
    expect((await a.request('POST', '/api/puzzles/solved', { ids: [PUZZLES[2]!.id] })).status).toBe(404);
    expect((await a.request<PuzzleDashboard>('GET', '/api/puzzles/dashboard')).data.rating.games).toBe(2);
    expect((await a.request<{ puzzles: { solved: string[] } }>('GET', '/api/account/export')).data.puzzles.solved).toEqual([first!.id]);
  });

  it('brings back the puzzles never solved once all were tried, until every one is solved', async () => {
    server = await startServer();
    const a = client();
    await signup(a, 'Knuckle');
    const { id: userId } = server.app.db.prepare('select id from users').get() as { id: string };
    const [missed, late, ...rest] = PUZZLES;
    const insert = server.app.db.prepare('insert into puzzle_attempts (user_id, puzzle_id, win, created_at, solved_at) values (?, ?, ?, 1, ?)');
    for (const puzzle of rest) insert.run(userId, puzzle.id, 1, null);
    insert.run(userId, late!.id, 0, 2);
    const next = () => a.request<{ id: string; code?: string }>('GET', '/api/puzzles/next');
    expect((await next()).data.id).toBe(missed!.id);
    insert.run(userId, missed!.id, 0, null);
    expect((await next()).data.id).toBe(missed!.id);
    await a.request('GET', `/api/puzzles/${missed!.id}`);
    expect((await a.request('POST', `/api/puzzles/${missed!.id}/attempt`, { win: true, moves: solutionOf(missed!) })).data).toMatchObject({ counted: false });
    expect(await next()).toMatchObject({ status: 404, data: { code: 'noPuzzleLeft' } });
  });
});

describe('lessons', () => {
  it('keeps the best stars of each exercise, only for known ones and with an account', async () => {
    server = await startServer();
    const a = client();
    expect((await a.request('POST', '/api/lessons/progress', { results: { 'pieces-marshal': 3 } })).status).toBe(401);
    await signup(a, 'Wing');
    expect((await a.request('GET', '/api/lessons/progress')).data).toEqual({});
    for (const results of [{ nope: 3 }, { 'pieces-marshal': 4 }, { 'pieces-marshal': 0 }, { 'pieces-marshal': 2.5 }, ['pieces-marshal']]) {
      expect((await a.request('POST', '/api/lessons/progress', { results })).data).toMatchObject({ code: 'invalidLessonProgress' });
    }
    expect((await a.request('POST', '/api/lessons/progress', { results: { 'pieces-marshal': 2, 'mate-general': 3 } })).data).toEqual({
      'pieces-marshal': 2,
      'mate-general': 3,
    });
    // A worse result never lowers the stars; a better one raises them.
    await a.request('POST', '/api/lessons/progress', { results: { 'mate-general': 1, 'pieces-marshal': 3 } });
    expect((await a.request('GET', '/api/lessons/progress')).data).toEqual({ 'pieces-marshal': 3, 'mate-general': 3 });
    expect((await a.request<{ lessons: Record<string, number> }>('GET', '/api/account/export')).data.lessons).toEqual({
      'pieces-marshal': 3,
      'mate-general': 3,
    });
  });
});

describe('draft explorer', () => {
  it('counts the drafts of finished games by position, with results, filters and the games it leaves out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ligungi-explorer-'));
    const databasePath = join(dir, 'test.db');
    const db = openDatabase(databasePath);
    const insert = db.prepare(
      `insert into games (id, mode, rated, first_player, white_session, white_name, black_session, black_name, moves, status, winner, reason,
         white_rating, black_rating, voided, free_draft, created_at, updated_at)
       values (?, 'advanced', ?, ?, 'w', 'White', 'b', 'Black', ?, 'ended', ?, 'resign', ?, ?, ?, ?, 0, 0)`,
    );
    insert.run('g1', 1, 'white', 'M*e1 M*e9 P*d1 done', 'white', 1300, 1300, 0, 0);
    insert.run('g2', 1, 'white', 'M*e1 M*e9 P*f1 done', 'black', 1800, 1800, 0, 0);
    insert.run('g3', 0, 'white', 'M*e2 M*e9 done', null, null, null, 0, 0);
    insert.run('voided', 1, 'white', 'M*e1 M*e9 P*d1 done', 'white', 1300, 1300, 1, 0);
    insert.run('free', 0, 'white', 'M*e1 M*e9 P*d1 done', 'white', null, null, 0, 1);
    insert.run('blackFirst', 1, 'black', 'M*e9 M*e1 P*d9 done', 'black', 1300, 1300, 0, 0);
    db.close();
    server = await startServer({ databasePath });
    const a = client();

    const start = (await a.request<ExplorerView>('GET', '/api/explorer?mode=advanced')).data;
    expect(start.total).toMatchObject({ games: 3, white: 1, black: 1, draws: 1 });
    expect(start.moves.map((move) => [move.move, move.games, move.white, move.black, move.draws])).toEqual([
      ['M*e1', 2, 1, 1, 0],
      ['M*e2', 1, 0, 0, 1],
    ]);
    expect(start.moves[0]!.rating).toBe(1550);

    const fen = toFen(['M*e1', 'M*e9'].reduce((position, text) => applyMove(position, parseMove(text)!), initialPosition('advanced')));
    const after = (await a.request<ExplorerView>('GET', `/api/explorer?mode=advanced&fen=${encodeURIComponent(fen)}`)).data;
    expect(after.moves.map((move) => [move.move, move.white, move.black])).toEqual([
      ['P*d1', 1, 0],
      ['P*f1', 0, 1],
    ]);

    expect((await a.request<ExplorerView>('GET', '/api/explorer?mode=advanced&band=below1400')).data.total.games).toBe(1);
    expect((await a.request<ExplorerView>('GET', '/api/explorer?mode=advanced&rated=1')).data.total.games).toBe(2);
    expect((await a.request<ExplorerView>('GET', '/api/explorer?mode=intermediate')).data.total.games).toBe(0);
    expect((await a.request('GET', '/api/explorer?mode=intro')).data).toMatchObject({ code: 'invalidMode' });
    expect((await a.request('GET', '/api/explorer?mode=advanced&band=nope')).data).toMatchObject({ code: 'invalidExplorerQuery' });
    const playFen = toFen(initialPosition('intro'));
    expect((await a.request('GET', `/api/explorer?mode=advanced&fen=${encodeURIComponent(playFen)}`)).data).toMatchObject({ code: 'invalidExplorerQuery' });
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('puzzle runs', () => {
  it('draws harder and harder puzzles for a run, mixing every mode', async () => {
    server = await startServer();
    const a = client();
    const ratingOf = new Map(PUZZLES.map((puzzle) => [puzzle.id, puzzleInfo(puzzle).startRating]));
    const streak = (await a.request<{ ids: string[] }>('GET', '/api/puzzles/sequence?kind=streak')).data.ids;
    expect(streak).toHaveLength(PUZZLES.length);
    expect(new Set(streak).size).toBe(PUZZLES.length);
    const storm = (await a.request<{ ids: string[] }>('GET', '/api/puzzles/sequence?kind=storm')).data.ids;
    expect(storm).toHaveLength(150);
    const average = (ids: string[]) => ids.reduce((sum, id) => sum + ratingOf.get(id)!, 0) / ids.length;
    expect(average(storm.slice(0, 10))).toBeLessThan(1150);
    expect(average(storm.slice(60, 70))).toBeGreaterThan(1400);
    expect(new Set(storm.slice(0, 40).map((id) => puzzleInfo(PUZZLES.find((puzzle) => puzzle.id === id)!).mode)).size).toBeGreaterThan(1);
    expect((await a.request('GET', '/api/puzzles/sequence?kind=racer')).data).toMatchObject({ code: 'invalidPuzzleRun' });
  });

  it('keeps the runs of an account: the recent ones and the best of each kind', async () => {
    const now = Date.UTC(2026, 11, 10, 12);
    let clock = now - 60 * 86_400_000;
    server = await startServer({ now: () => clock });
    const a = client();
    expect((await a.request('POST', '/api/puzzles/runs', { runs: [{ kind: 'storm', score: 3, at: now }] })).status).toBe(401);
    await signup(a, 'Komugi');
    clock = now;
    for (const runs of [
      [{ kind: 'racer', score: 3, at: now }],
      [{ kind: 'storm', score: -1, at: now }],
      [{ kind: 'storm', score: 2.5, at: now }],
      [{ kind: 'storm', score: PUZZLES.length + 1, at: now }],
      { kind: 'storm' },
    ]) {
      expect((await a.request('POST', '/api/puzzles/runs', { runs })).data).toMatchObject({ code: 'invalidPuzzleRun' });
    }
    const old = now - 30 * 86_400_000;
    const saved = await a.request<PuzzleRunsView>('POST', '/api/puzzles/runs', {
      runs: [
        { kind: 'storm', score: 31, at: old },
        { kind: 'storm', score: 12, at: now - 1000 },
        { kind: 'streak', score: 7, at: now },
      ],
    });
    expect(saved.data).toEqual({
      runs: [
        { kind: 'storm', score: 12, at: now - 1000 },
        { kind: 'streak', score: 7, at: now },
      ],
      best: { streak: 7, storm: 31 },
    });
    expect((await a.request<PuzzleRunsView>('GET', '/api/puzzles/runs')).data).toEqual(saved.data);
    const exported = (await a.request<{ puzzles: { runs: unknown[]; best: unknown } }>('GET', '/api/account/export')).data.puzzles;
    expect(exported.runs).toHaveLength(3);
    expect(exported.best).toEqual({ streak: 7, storm: 31 });
  });

  it('keeps a run sent twice once, believes no clock ahead, and never lists more than the best of each quarter of an hour', async () => {
    const now = Date.UTC(2026, 11, 10, 12);
    let clock = now - 2 * 86_400_000;
    server = await startServer({ now: () => clock });
    const a = client();
    await signup(a, 'Komugi');
    clock = now;
    const send = (runs: unknown[], extra: object = {}) => a.request<PuzzleRunsView>('POST', '/api/puzzles/runs', { runs, ...extra });
    const run = { kind: 'storm', score: 12, at: now - 1000 };
    await send([run]);
    expect((await send([run])).data.runs).toEqual([run]);
    // A device an hour ahead, and one whose clock is from before the account was made.
    expect((await send([{ kind: 'streak', score: 4, at: now + 3_600_000 }])).data.runs).toContainEqual({ kind: 'streak', score: 4, at: now });
    expect((await send([{ kind: 'streak', score: 9, at: 0 }])).data.runs).toContainEqual({ kind: 'streak', score: 9, at: now - 2 * 86_400_000 });
    // Two that a wrong clock puts at the same moment: the best of them stays.
    const ahead = [5, 21, 3].map((score, i) => ({ kind: 'storm', score, at: now + 7_200_000 + i }));
    expect((await send(ahead)).data.best.storm).toBe(21);
    // Another tab signed in as someone else: the run waits for its own account.
    expect((await send([{ ...run, at: now - 5 }], { account: 'someone-else' })).status).toBe(401);

    const day = now - 86_400_000;
    const many = (from: number) => Array.from({ length: 100 }, (_, i) => ({ kind: 'storm', score: i % 7, at: day + from + i }));
    clock = now + 61_000;
    for (let i = 0; i < 7; i++) expect((await send(many(i * 100))).status).toBe(200);
    const listed = (await a.request<PuzzleRunsView>('GET', '/api/puzzles/runs')).data.runs.filter((one) => one.at >= day && one.at < day + 3_600_000);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ kind: 'storm', score: 6 });
    const kept = (await a.request<{ puzzles: { runs: Array<{ at: number }> } }>('GET', '/api/account/export')).data.puzzles.runs;
    expect(kept.filter((one) => one.at >= day && one.at < day + 1000)).toHaveLength(500);
    const answers: number[] = [];
    for (let i = 0; i < 41; i++) answers.push((await send([run])).status);
    expect(answers.at(-1)).toBe(429);
  });
});

describe('practice', () => {
  it('keeps the fewest moves of each finished position, only for known ones and with an account', async () => {
    server = await startServer();
    const a = client();
    const id = 'endgame-hand';
    expect((await a.request('POST', '/api/practice/progress', { results: { [id]: 9 } })).status).toBe(401);
    await signup(a, 'Shoot');
    for (const results of [{ nope: 9 }, { [id]: 0 }, { [id]: 1.5 }, [id]]) {
      expect((await a.request('POST', '/api/practice/progress', { results })).data).toMatchObject({ code: 'invalidPracticeProgress' });
    }
    expect((await a.request('POST', '/api/practice/progress', { results: { [id]: 12 } })).data).toEqual({ [id]: 12 });
    // A longer win never replaces a shorter one.
    await a.request('POST', '/api/practice/progress', { results: { [id]: 15 } });
    expect((await a.request('POST', '/api/practice/progress', { results: { [id]: 9 } })).data).toEqual({ [id]: 9 });
    expect((await a.request<{ practice: Record<string, number> }>('GET', '/api/account/export')).data.practice).toEqual({ [id]: 9 });
  });
});

describe("the puzzles from a player's games", () => {
  it('are listed by their latest game, with the side and what the viewer solved, never the game', async () => {
    const clock = { now: Date.UTC(2026, 11, 1) };
    const { app } = await startServer({ now: () => clock.now });
    const [black, white] = [client(), client()];
    await signup(black, 'Wing');
    await signup(white, 'Zushi');
    const idOf = (name: string) => (app.db.prepare('select id from users where username = ?').get(name) as { id: string }).id;
    const games = [...new Set(PUZZLES.flatMap((puzzle) => puzzle.source?.game ?? []))].slice(0, 2);
    const insert = app.db.prepare(
      `insert into games (id, mode, rated, first_player, white_session, white_user, white_name, black_session, black_user, black_name, moves, status, created_at, ended_at, updated_at)
       values (?, 'advanced', 0, 'white', 'a', ?, 'Zushi', 'b', ?, 'Wing', '', 'ended', ?, ?, ?)`,
    );
    games.forEach((game, i) => insert.run(game, idOf('Zushi'), idOf('Wing'), i, i, i));
    const expected = [...games].reverse().flatMap((game) => PUZZLES.filter((puzzle) => puzzle.source?.game === game));
    const list = async (c: typeof black, name: string) => (await c.request<PlayerPuzzle[]>('GET', `/api/users/${name}/puzzles`)).data;

    await solvePuzzle(black, clock, expected[0]!);
    const mine = await list(black, 'Wing');
    expect(mine.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
    expect(mine.map(({ ownSide }) => ownSide)).toEqual(expected.map((puzzle) => puzzleInfo(puzzle).color === 'black'));
    expect(mine.filter(({ solved }) => solved).map(({ id }) => id)).toEqual([expected[0]!.id]);
    const theirs = await list(client(), 'Zushi');
    expect(theirs.map(({ ownSide }) => ownSide)).toEqual(mine.map(({ ownSide }) => !ownSide));
    expect(theirs.some(({ solved }) => solved)).toBe(false);
    for (const game of games) expect(JSON.stringify(mine)).not.toContain(game);

    const other = client();
    await signup(other, 'Biscuit');
    expect(await list(other, 'Biscuit')).toEqual([]);
    expect((await other.request('GET', '/api/users/nobody/puzzles')).status).toBe(404);
  });
});

describe('puzzle of the day', () => {
  it('keeps the days the puzzle of the day was solved, after any number of tries, as a streak', async () => {
    const clock = { now: Date.parse('2026-12-21T12:00:00Z') };
    server = await startServer({ now: () => clock.now });
    const a = client();
    const guest = (await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data;
    expect(guest).toMatchObject({ day: '2026-12-21', plays: 0, mine: null });
    expect(guest.rating).toBeGreaterThan(0);
    const puzzle = () => PUZZLES.find((entry) => entry.id === guest.id)!;
    expect((await a.request('POST', '/api/puzzles/daily/solved', { id: guest.id, moves: solutionOf(puzzle()) })).status).toBe(401);

    await signup(a, 'Gon');
    expect((await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data.mine).toEqual({ recent: [], streak: 0, best: 0, attempt: null });
    // A wrong first try, then the solution: the try counts against the rating, the day still counts as solved.
    await openPuzzle(a, puzzle());
    await a.request('POST', `/api/puzzles/${guest.id}/attempt`, { win: false });
    expect((await a.request('POST', '/api/puzzles/daily/solved', { id: guest.id, moves: ['nonsense'] })).data).toMatchObject({ code: 'invalidPuzzle' });
    expect(
      (await a.request('POST', '/api/puzzles/daily/solved', { id: PUZZLES.find((entry) => entry.id !== guest.id)!.id, moves: solutionOf(puzzle()) })).data,
    ).toMatchObject({
      code: 'invalidPuzzle',
    });
    const solved = (await a.request<DailyPuzzleDays>('POST', '/api/puzzles/daily/solved', { id: guest.id, moves: solutionOf(puzzle()) })).data;
    expect(solved).toMatchObject({ recent: ['2026-12-21'], streak: 1, best: 1 });
    expect(solved.attempt?.change).toBeLessThan(0);

    // The streak waits for today's puzzle, and ends once a whole day goes by.
    clock.now += 86_400_000;
    expect((await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data.mine).toMatchObject({ recent: ['2026-12-21'], streak: 1, best: 1, attempt: null });
    clock.now += 86_400_000;
    expect((await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data.mine).toMatchObject({ streak: 0, best: 1 });
    expect((await a.request<{ puzzles: { dailyDays: string[] } }>('GET', '/api/account/export')).data.puzzles.dailyDays).toEqual(['2026-12-21']);
  });

  it('says when a puzzle is the one of today, and keeps the day of a first try won on it', async () => {
    const clock = { now: Date.parse('2027-02-01T12:00:00Z') };
    server = await startServer({ now: () => clock.now });
    const a = client();
    const { id } = (await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data;
    const other = PUZZLES.find((entry) => entry.id !== id)!;
    expect((await a.request<PuzzleView>('GET', `/api/puzzles/${id}`)).data.daily).toBe('2027-02-01');
    expect((await a.request<PuzzleView>('GET', `/api/puzzles/${other.id}`)).data.daily).toBeNull();
    await signup(a, 'Gon');
    await solvePuzzle(
      a,
      clock,
      PUZZLES.find((entry) => entry.id === id)!,
    );
    await solvePuzzle(a, clock, other);
    expect(server.app.db.prepare('select day, puzzle_id from daily_puzzle_days').all()).toEqual([{ day: '2027-02-01', puzzle_id: id }]);
  });

  it('keeps the first tries won before the days were kept, by the puzzle drawn at the time', async () => {
    server = await startServer({ now: () => Date.parse('2026-12-29T12:00:00Z') });
    const a = client();
    await signup(a, 'Gon');
    const { id: user } = server.app.db.prepare('select id from users').get() as { id: string };
    const insert = server.app.db.prepare('insert into puzzle_attempts (user_id, puzzle_id, win, rating, change, created_at) values (?, ?, ?, 1500, 0, ?)');
    insert.run(user, PAST_DAILY_PUZZLES['2026-12-01']![0]!, 1, Date.parse('2026-12-01T09:00:00Z'));
    insert.run(user, PAST_DAILY_PUZZLES['2026-12-02']![0]!, 0, Date.parse('2026-12-02T09:00:00Z'));
    insert.run(user, PAST_DAILY_PUZZLES['2026-12-05']![0]!, 1, Date.parse('2026-12-06T09:00:00Z'));
    // December 14 had two puzzles, one before that day's release and one after it.
    insert.run(user, PAST_DAILY_PUZZLES['2026-12-14']![1]!, 1, Date.parse('2026-12-14T23:30:00Z'));
    server.app.db.exec(KEEP_PAST_DAILY_DAYS);
    expect((await a.request<{ puzzles: { dailyDays: string[] } }>('GET', '/api/account/export')).data.puzzles.dailyDays).toEqual(['2026-12-01', '2026-12-14']);
  });

  it("keeps the day of a win after a lost first try, sent as any puzzle's", async () => {
    const clock = { now: Date.parse('2027-02-01T12:00:00Z') };
    server = await startServer({ now: () => clock.now });
    const a = client();
    await signup(a, 'Gon');
    const { id } = (await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data;
    await a.request('POST', `/api/puzzles/${id}/attempt`, { win: false });
    const days = async () => (await a.request<DailyPuzzle>('GET', '/api/puzzles/daily')).data.mine;
    expect(await days()).toMatchObject({ streak: 0 });
    await a.request('POST', `/api/puzzles/${id}/attempt`, { win: true, moves: solutionOf(PUZZLES.find((entry) => entry.id === id)!) });
    expect(await days()).toMatchObject({ streak: 1, recent: ['2027-02-01'] });
  });

  it('keeps the day it checked when midnight comes meanwhile', async () => {
    server = await startServer();
    const a = client();
    await signup(a, 'Gon');
    const { id: user } = server.app.db.prepare('select id from users').get() as { id: string };
    let now = Date.parse('2027-02-01T23:59:59.999Z');
    const store = new PuzzleStore(server.app.db, () => now++);
    const { id } = store.daily('2027-02-01');
    now = Date.parse('2027-02-01T23:59:59.999Z');
    expect(store.solveDaily(user, id, solutionOf(PUZZLES.find((entry) => entry.id === id)!))).toBe(true);
    expect(store.dailySolvedDays(user)).toEqual(['2027-02-01']);
  });

  it('refuses a body that is not an object, here and on every route', async () => {
    server = await startServer();
    const a = client();
    await signup(a, 'Gon');
    for (const path of ['/api/puzzles/daily/solved', '/api/seeks', '/api/account/look'])
      expect(await a.request('POST', path, null)).toMatchObject({ status: 400, data: { code: 'invalidJson' } });
  });
});

describe('the puzzle of a day', () => {
  it('stays the one first drawn when the collection changes, and is drawn again only once it is gone', async () => {
    const clock = { now: Date.parse('2027-02-01T09:00:00Z') };
    server = await startServer({ now: () => clock.now });
    const { db } = server.app;
    const a = client();
    await signup(a, 'Gon');
    const drawn = new PuzzleStore(db, () => clock.now).daily('2027-02-01').id;
    const other = PUZZLES.find(({ id }) => id !== drawn)!;
    // Another version of the site drew another one this morning.
    db.prepare('update daily_puzzles set puzzle_id = ?').run(other.id);
    const store = new PuzzleStore(db, () => clock.now);
    expect(store.daily('2027-02-01').id).toBe(other.id);
    const user = (db.prepare('select id from users').get() as { id: string }).id;
    expect(store.solveDaily(user, other.id, solutionOf(other))).toBe(true);
    expect(store.dailySolvedDays(user)).toEqual(['2027-02-01']);
    db.prepare("update daily_puzzles set puzzle_id = 'gone'").run();
    expect(new PuzzleStore(db, () => clock.now).daily('2027-02-01').id).toBe(drawn);
    // A day that is not today is told, never written down.
    store.daily('2027-02-02');
    expect(db.prepare('select day from daily_puzzles').all()).toEqual([{ day: '2027-02-01' }]);
  });
});

describe('a visitor without an account', () => {
  it('is never offered a puzzle they solved, however many they did', async () => {
    server = await startServer();
    const [last, ...solved] = PUZZLES.map(({ id }) => id);
    for (let i = 0; i < 3; i++)
      expect((await client().request<{ id: string }>('GET', `/api/puzzles/next?exclude=${solved.join(',')}`)).data).toEqual({ id: last });
  });
});

describe('training results', () => {
  const [exercise, position] = [LESSON_EXERCISES[0]!.id, PRACTICE_POSITIONS[0]!.id];

  it('sent again without improving keep their date, so they do not come up as new', async () => {
    const clock = { now: Date.UTC(2027, 0, 10) };
    server = await startServer({ now: () => clock.now });
    const a = client();
    await signup(a, 'Zushi');
    const save = async (stars: number, moves: number) => {
      await a.request('POST', '/api/lessons/progress', { results: { [exercise]: stars } });
      await a.request('POST', '/api/practice/progress', { results: { [position]: moves } });
      const { events } = (await a.request<ActivityView>('GET', '/api/users/Zushi/activity')).data;
      return events.filter(({ kind }) => kind !== 'joined').map(({ kind, at }) => [kind, at]);
    };
    const first = clock.now;
    await save(2, 9);
    clock.now += HOUR_MS;
    expect(await save(2, 9)).toEqual([
      ['lesson', first],
      ['practice', first],
    ]);
    expect(await save(1, 12)).toHaveLength(2);
    expect(await save(3, 7)).toEqual([
      ['lesson', clock.now],
      ['practice', clock.now],
    ]);
    expect((await a.request('GET', '/api/lessons/progress')).data).toEqual({ [exercise]: 3 });
    expect((await a.request('GET', '/api/practice/progress')).data).toEqual({ [position]: 7 });
  });

  it('are limited per minute, lessons and practice together', async () => {
    server = await startServer();
    const a = client();
    await signup(a, 'Zushi');
    const codes = [];
    for (let i = 0; i < 61; i++)
      codes.push((await a.request<{ code?: string }>('POST', i % 2 ? '/api/practice/progress' : '/api/lessons/progress', { results: {} })).data.code);
    expect(codes.slice(0, 60)).toEqual(Array(60).fill(undefined));
    expect(codes[60]).toBe('tooManyAttempts');
  });

  it('reach the activity only up to what it shows', async () => {
    server = await startServer();
    const a = client();
    await signup(a, 'Zushi');
    const { db } = server.app;
    const { id } = db.prepare('select id from users').get() as { id: string };
    const add = db.prepare('insert into puzzle_attempts (user_id, puzzle_id, win, created_at) values (?, ?, 1, ?)');
    for (let i = 0; i < ACTIVITY_MAX + 20; i++) add.run(id, `p${i}`, Date.now() - i * 1000);
    const events = new PuzzleStore(db, Date.now).activitySince(id, 0, ACTIVITY_MAX);
    expect(events).toHaveLength(ACTIVITY_MAX);
    expect(events[0]!.at).toBeGreaterThan(events.at(-1)!.at);
    expect((await a.request<ActivityView>('GET', '/api/users/Zushi/activity')).data.events).toHaveLength(ACTIVITY_MAX);
  });
});
