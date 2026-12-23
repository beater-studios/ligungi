// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { longestDefense, mateSolutions } from '@ligungi/bot';
import { applyMove, isMarshalAttacked, legalMoves, moveToString, opposite, parseFen, parseMove } from '@ligungi/engine';
import { PUZZLE_THEMES, puzzleInfo } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import type { DailyPuzzle, PuzzleAttemptResult, PuzzleDashboard, PuzzleRunsView, PuzzleView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { ENGLISH } = await import('../../src/i18n/messages.ts');

beforeEach(resetSite);

const find_ = (test: (info: ReturnType<typeof puzzleInfo>) => boolean) => {
  const puzzle = PUZZLES.find((candidate) => test(puzzleInfo(candidate)));
  if (!puzzle) throw new Error('No such puzzle in the collection');
  return puzzle;
};
const MATE_IN_1 = find_((info) => info.kind === 'mate' && info.moves === 1);
const MATE_IN_2 = find_((info) => info.kind === 'mate' && info.moves === 2);
const MATERIAL = find_((info) => info.kind === 'material');

/** A legal first move of `puzzle` off its solution that does not attack the Marshal. */
const quietMove = (puzzle: (typeof PUZZLES)[number]) => {
  const start = parseFen(puzzle.fen);
  const move = legalMoves(start).find((candidate) => {
    const text = moveToString(candidate);
    return text !== puzzle.line[0] && text !== 'done' && !isMarshalAttacked(applyMove(start, candidate), opposite(start.turn));
  });
  if (!move) throw new Error('No quiet move in this puzzle');
  return moveToString(move);
};

const view = (id: string, rating = 1500): PuzzleView => ({ id, rating, plays: 12, attempt: null, vote: null });

/** Waits for the computer's reply in a longer puzzle (it waits a moment before answering). */
const waitForReply = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
  await settle();
};

describe('a puzzle', () => {
  it('on /puzzles, asks for one near the player and puts it in the address', async () => {
    server.get('/api/puzzles/next', { id: MATE_IN_1.id }).get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite('/puzzles', { account: ALICE });
    await settle(10);
    expect(window.location.pathname).toBe(`/puzzles/${MATE_IN_1.id}`);
  });

  it('is solved by the mating move, and the first try moves the rating', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: true,
        rating: { rating: 1512, provisional: false, games: 20 },
        change: 12,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    const info = puzzleInfo(MATE_IN_1);
    // The heading names the mode, which changes how high towers go and whether the Marshal stacks, and the task follows.
    expect(find('.ligungi-drill .ligungi-game-info__setup').textContent).toBe(ENGLISH.modes[info.mode]);
    expect(find('.ligungi-drill .ligungi-game-info__status').textContent).toBe(ENGLISH.puzzles.taskMate(info.color, 1));
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST')[0]?.body).toEqual({ win: true, moves: [MATE_IN_1.line[0]] });
    expect(pageText()).toContain('Solved!');
    expect(pageText()).toContain('Puzzle rating: 1512 (+12)');
    const analysis = new URL(find<HTMLAnchorElement>('a.fbt.analysis').href).searchParams;
    expect([analysis.get('fen'), analysis.get('color')]).toEqual([MATE_IN_1.fen, info.color]);
  });

  it('asks whoever would be in the top 10 whether they want to be on the ranking, after the solution', async () => {
    const answers: unknown[] = [];
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post(
        '/api/account/settings',
        (call) => (answers.push(call.body), { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, ...(call.body as object) }),
      )
      .post('/api/puzzles/:id/attempt', {
        win: true,
        rating: { rating: 1712, provisional: false, games: 20 },
        change: 12,
        counted: true,
        timed: true,
        invite: 3,
      } satisfies PuzzleAttemptResult);
    const button = (label: string) => findAll<HTMLButtonElement>('.ligungi-puzzle__invite button').find((b) => b.textContent === label);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(document.querySelector('.ligungi-puzzle__invite')).toBeNull();
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(find('.ligungi-puzzle__invite').textContent).toContain('You would be #3 on the puzzle ranking.');
    await click(button('Join the ranking'));
    expect(answers).toEqual([{ puzzleRanking: true }]);
    expect(find('.ligungi-puzzle__invite a').getAttribute('href')).toBe('/ranking/puzzles');

    await resetSite();
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/account/settings', { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, puzzleRanking: false })
      .post('/api/puzzles/:id/attempt', {
        win: true,
        rating: { rating: 1712, provisional: false, games: 20 },
        change: 12,
        counted: true,
        timed: true,
        invite: 3,
      });
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await click(button('No, thanks'));
    expect(document.querySelector('.ligungi-puzzle__invite')).toBeNull();
  });

  it('says when a solved puzzle is left out of the rating because its time could not be confirmed', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: true,
        rating: { rating: 1500, provisional: false, games: 20 },
        change: 0,
        counted: false,
        timed: false,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain(ENGLISH.puzzles.untimed);
    expect(pageText()).not.toContain(ENGLISH.puzzles.alreadyTried);
  });

  it('asks whether the player liked it once it is over, and the same answer again takes it back', async () => {
    let tried = false;
    const votes: unknown[] = [];
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => ({ ...view(id), attempt: tried ? { win: true } : null }))
      .post('/api/puzzles/:id/vote', (call) => (votes.push(call.body), call.body))
      .post('/api/puzzles/:id/attempt', () => {
        tried = true;
        return { win: true, rating: { rating: 1512, provisional: false, games: 20 }, change: 12, counted: true, timed: true, invite: null };
      });
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(document.querySelector('.ligungi-puzzle__vote')).toBeNull();
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(10);
    const down = () => find<HTMLButtonElement>('.ligungi-puzzle__vote button[aria-label="I did not like it"]');
    expect(down().getAttribute('aria-pressed')).toBe('false');
    await click(down());
    expect(down().getAttribute('aria-pressed')).toBe('true');
    expect(find('.ligungi-puzzle__vote').textContent).toContain('Thanks for your vote.');
    await click(down());
    expect(down().getAttribute('aria-pressed')).toBe('false');
    expect(votes).toEqual([{ vote: 'down' }, { vote: null }]);
  });

  it('lists only the themes with puzzles in the mode picked', async () => {
    const themes = () => [...find('#puzzle-theme').querySelectorAll('option')].slice(1).map((option) => option.textContent);
    const inMode = (mode?: string) =>
      PUZZLE_THEMES.filter((theme) => PUZZLES.some((puzzle) => puzzleInfo(puzzle).themes.includes(theme) && (!mode || puzzleInfo(puzzle).mode === mode)));
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${MATE_IN_1.id}`);
    await settle(10);
    expect(themes()).toEqual(inMode().map((theme) => ENGLISH.puzzles.themes[theme]));
    expect(inMode().length).toBeLessThan(PUZZLE_THEMES.length);
    await resetSite();
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${MATE_IN_1.id}?mode=intro&theme=betrayal`);
    await settle(10);
    // The one in the address stays, so the list shows what is picked.
    expect(themes()).toEqual([...inMode('intro'), 'betrayal' as const].map((theme) => ENGLISH.puzzles.themes[theme]));
  });

  it('answers each move of a longer mate with the defense, until the mate', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: true,
        rating: { rating: 1510, provisional: false, games: 20 },
        change: 10,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_2.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_2.line[0]!);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_2.id}/attempt`)).toEqual([]);
    await waitForReply();
    expect(findAll('.rmoves z7yx:not(.empty)')).toHaveLength(2);
    await playOnBoard(MATE_IN_2.line[2]!);
    expect(pageText()).toContain('Solved!');
    expect(server.callsTo(`/api/puzzles/${MATE_IN_2.id}/attempt`, 'POST')[0]?.body).toEqual({ win: true, moves: [MATE_IN_2.line[0], MATE_IN_2.line[2]] });
  });

  it('refuses, with the mate checker, a move that does not attack the Marshal, and counts the try as lost', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(quietMove(MATE_IN_1));
    await vi.waitFor(async () => {
      await settle(1);
      expect(pageText()).toContain('In mates, every move must attack the Marshal');
    });
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST')[0]?.body).toEqual({ win: false });

    // Starting over sends the new try too: only the first one moves the rating, and a later win makes it solved.
    expect(pageText()).toMatch(/(?<!\d)0 of \d+ solved/);
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain('Solved!');
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST').map((call) => call.body)).toEqual([
      { win: false },
      { win: true, moves: [MATE_IN_1.line[0]] },
    ]);
  });

  it('does not make a puzzle solved by playing it again after its solution was shown', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await click(findAll('button').find((button) => button.textContent === 'Show solution'));
    await settle(10);
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain('Solved!');
    expect(pageText()).toMatch(/(?<!\d)0 of \d+ solved/);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST').map((call) => call.body)).toEqual([{ win: false }]);
  });

  it('takes a quiet move the puzzle lists, answers it with the defense and goes on to the mate', async () => {
    const puzzle = PUZZLES.find((candidate) => candidate.quiet?.[1]?.length && puzzleInfo(candidate).mode === 'intro')!;
    const quiet = puzzle.quiet![1]![0]!;
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${puzzle.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(puzzle.line[0]!);
    await waitForReply();
    await playOnBoard(quiet);
    await settle(10);
    await waitForReply();
    expect(pageText()).not.toContain('every move must attack the Marshal');
    let position = parseFen(puzzle.fen);
    for (const text of [puzzle.line[0]!, puzzle.line[1]!, quiet]) position = applyMove(position, parseMove(text)!);
    position = applyMove(position, longestDefense(position, 1)!);
    await playOnBoard(moveToString(mateSolutions(position, 1)[0]!));
    expect(pageText()).toContain('Solved!');
  });

  it('links to the game on ligungi the position comes from once the puzzle is over, never before', async () => {
    const sourced = PUZZLES.find((puzzle) => puzzle.source);
    if (!sourced?.source) throw new Error('No puzzle from a game on ligungi in the collection');
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .get('/api/games/:id', (_, { id = '' }) => gameView({ id }))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${sourced.id}`, { account: ALICE });
    await settle(10);
    const href = `/${sourced.source.game}#${sourced.source.ply}`;
    // The game goes on with the solution: no link while the puzzle is open.
    expect(document.querySelector(`a[href="${href}"]`)).toBeNull();
    await click(findAll('button').find((button) => button.textContent === 'Show solution'));
    await settle(10);
    expect(find(`a[href="${href}"]`).textContent).toBe('alice × bob');
    expect(pageText()).toContain('From the game alice × bob');
    expect(server.callsTo(`/api/games/${sourced.source.game}`)).toHaveLength(1);
  });

  it('opens the analysis board, where Komugi could give the answer away, only once the puzzle is over', async () => {
    const puzzle = PUZZLES[0]!;
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${puzzle.id}`, { account: ALICE });
    await settle(10);
    expect(document.querySelector('a.analysis')).toBeNull();
    await click(findAll('button').find((button) => button.textContent === 'Show solution'));
    await settle(10);
    expect(find('a.analysis').getAttribute('href')).toContain('evaluation=off');
  });

  it('refuses a move off the line of a material puzzle at once', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATERIAL.id}`, { account: ALICE });
    await settle(10);
    const start = parseFen(MATERIAL.fen);
    const other = moveToString(legalMoves(start).find((move) => moveToString(move) !== MATERIAL.line[0] && move.kind !== 'done')!);
    await playOnBoard(other);
    expect(pageText()).toContain('That is not the best move. Try another one.');
  });

  it('keeps a solved puzzle in the browser for a visitor without an account', async () => {
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${MATE_IN_1.id}`);
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`)).toEqual([]);
    expect(JSON.stringify(Object.values(localStorage))).toContain(MATE_IN_1.id);
  });

  it('opens the puzzle of the day, and keeps the day as solved after a wrong try: on the account or in the browser', async () => {
    const info = puzzleInfo(MATE_IN_1);
    const today = new Date().toISOString().slice(0, 10);
    const daily: DailyPuzzle = {
      id: MATE_IN_1.id,
      day: today,
      fen: MATE_IN_1.fen,
      color: info.color,
      kind: info.kind,
      moves: info.moves,
      rating: 1100,
      plays: 3,
      mine: null,
    };
    const solveAfterWrongTry = async () => {
      await settle(10);
      await playOnBoard(quietMove(MATE_IN_1));
      await vi.waitFor(async () => {
        await settle(1);
        expect(pageText()).toContain('In mates, every move must attack the Marshal');
      });
      await click(findAll('button').find((button) => button.textContent === 'Start over'));
      await playOnBoard(MATE_IN_1.line[0]!);
      expect(pageText()).toContain('Solved!');
      await settle(5);
    };
    server
      .get('/api/puzzles/daily', { ...daily, mine: { recent: [], streak: 0, best: 0, attempt: null } })
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        invite: null,
      })
      .post('/api/puzzles/daily/solved', { recent: [today], streak: 1, best: 1, attempt: null });
    await openSite('/puzzles/daily', { account: ALICE });
    expect(find('.ligungi-drill h1').textContent).not.toBe('');
    await solveAfterWrongTry();
    expect(server.callsTo('/api/puzzles/daily/solved', 'POST').map((call) => call.body)).toEqual([{ id: MATE_IN_1.id, moves: [MATE_IN_1.line[0]] }]);
    expect(localStorage.getItem('ligungi.dailyPuzzleDays')).toBeNull();

    await resetSite();
    server.get('/api/puzzles/daily', daily).get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite('/puzzles/daily');
    await solveAfterWrongTry();
    expect(server.callsTo('/api/puzzles/daily/solved', 'POST')).toEqual([]);
    expect(JSON.parse(localStorage.getItem('ligungi.dailyPuzzleDays') ?? '[]')).toEqual([today]);

    // A look at the solution does not count, even when the puzzle is played again after it.
    await resetSite();
    server.get('/api/puzzles/daily', daily).get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite('/puzzles/daily');
    await settle(10);
    await click(findAll('button').find((button) => button.textContent === 'Show solution'));
    await settle(5);
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain('Solved!');
    await settle(5);
    expect(localStorage.getItem('ligungi.dailyPuzzleDays')).toBeNull();
  });
});

describe('Puzzle Streak', () => {
  it('goes from puzzle to puzzle until the first wrong move, then keeps the score', async () => {
    let saved: unknown = null;
    server
      .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id, MATE_IN_1.id, MATE_IN_2.id] })
      .get('/api/puzzles/runs', { runs: [], best: { streak: 0, storm: 0 } } satisfies PuzzleRunsView)
      .post('/api/puzzles/runs', (call) => {
        saved = call.body;
        return { runs: [], best: { streak: 1, storm: 0 } } satisfies PuzzleRunsView;
      });
    await openSite('/streak', { account: ALICE });
    await settle(10);
    expect(pageText()).toContain(`${ENGLISH.modes[puzzleInfo(MATE_IN_1).mode]}: `);
    await playOnBoard(MATE_IN_1.line[0]!);
    await waitForReply();
    await playOnBoard(quietMove(MATE_IN_1));
    await waitForReply();
    expect(saved).toMatchObject({ runs: [{ kind: 'streak', score: 1 }] });
  });

  it('goes on where it stopped after the player leaves the page, and forgets the run once it is over', async () => {
    let saved: unknown = null;
    server
      .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id, MATE_IN_1.id, MATE_IN_2.id] })
      .get('/api/puzzles/runs', { runs: [], best: { streak: 0, storm: 0 } } satisfies PuzzleRunsView)
      .post('/api/puzzles/runs', (call) => {
        saved = call.body;
        return { runs: [], best: { streak: 2, storm: 0 } } satisfies PuzzleRunsView;
      });
    await openSite('/streak', { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await waitForReply();
    // Another account in the same browser starts its own.
    await openSite('/', { account: ALICE });
    await openSite('/streak', { account: { ...ALICE, id: 'someone-else', name: 'carol' } });
    await settle(10);
    expect(server.callsTo('/api/puzzles/sequence')).toHaveLength(2);
    expect(find('.ligungi-run__score strong').textContent).toBe('0');
    await openSite('/', { account: ALICE });
    await openSite('/streak', { account: ALICE });
    await settle(10);
    expect(server.callsTo('/api/puzzles/sequence')).toHaveLength(2);
    expect(find('.ligungi-run__score strong').textContent).toBe('1');
    await playOnBoard(MATE_IN_1.line[0]!);
    await waitForReply();
    await playOnBoard(quietMove(MATE_IN_2));
    await waitForReply();
    expect(saved).toMatchObject({ runs: [{ kind: 'streak', score: 2 }] });
    expect(localStorage.getItem('ligungi.streakRun')).toBeNull();
  });
});

describe('runs kept in the browser', () => {
  it('leaves the runs of a guest in the browser, and sends later a run of the account that could not be sent', async () => {
    const at = Date.now() - 60_000;
    localStorage.setItem('ligungi.puzzleRuns', JSON.stringify([{ kind: 'streak', score: 5, at }]));
    server
      .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id] })
      .get('/api/puzzles/runs', { runs: [], best: { streak: 0, storm: 0 } } satisfies PuzzleRunsView)
      .post('/api/puzzles/runs', { runs: [], best: { streak: 0, storm: 7 } } satisfies PuzzleRunsView);
    await openSite('/streak', { account: ALICE });
    await settle(10);
    expect(server.callsTo('/api/puzzles/runs', 'POST')).toEqual([]);
    expect(localStorage.getItem('ligungi.puzzleRuns')).not.toBeNull();

    await resetSite();
    localStorage.setItem('ligungi.puzzleRunsPending', JSON.stringify([{ kind: 'storm', score: 7, at }]));
    server
      .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id] })
      .get('/api/puzzles/runs', { runs: [], best: { streak: 0, storm: 0 } } satisfies PuzzleRunsView)
      .post('/api/puzzles/runs', { runs: [], best: { streak: 0, storm: 7 } } satisfies PuzzleRunsView);
    await openSite('/streak', { account: ALICE });
    await settle(10);
    expect(server.callsTo('/api/puzzles/runs', 'POST').map((call) => call.body)).toEqual([{ runs: [{ kind: 'storm', score: 7, at }] }]);
    expect(localStorage.getItem('ligungi.puzzleRunsPending')).toBeNull();
  });
});

describe('the puzzle dashboard', () => {
  it("shows the player's puzzle rating, latest tries and themes", async () => {
    server.get('/api/puzzles/dashboard', {
      rating: { rating: 1580, provisional: false, games: 40 },
      history: [{ id: MATE_IN_1.id, win: true, rating: 1580, change: 9, at: Date.UTC(2026, 11, 5) }],
      themes: { mateIn1: { tries: 10, wins: 8 } },
    } satisfies PuzzleDashboard);
    await openSite('/puzzles/dashboard', { account: ALICE });
    expect(pageText()).toContain('1580');
    expect(findAll(`a[href="/puzzles/${MATE_IN_1.id}"]`).length).toBeGreaterThan(0);
  });
});
