// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, isMarshalAttacked, legalMoves, moveToString, opposite, parseFen, parseMove } from '@ligungi/engine';
import { PUZZLE_THEMES, puzzleInfo } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import type { DailyPuzzle, DailyPuzzleDays, PuzzleAttemptResult, PuzzleDashboard, PuzzleRunsView, PuzzleView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle } = await import('../support/site.tsx');
const { failure, unreachable } = await import('../support/server.ts');
const { ALICE, BOB, gameView } = await import('../support/fixtures.ts');
const { session } = await import('../../src/core/session.ts');
const { ENGLISH } = await import('../../src/i18n/messages.ts');

beforeEach(resetSite);

const find_ = (test: (info: ReturnType<typeof puzzleInfo>) => boolean) => {
  const puzzle = PUZZLES.find((candidate) => test(puzzleInfo(candidate)));
  if (!puzzle) throw new Error('No such puzzle in the collection');
  return puzzle;
};
const MATE_IN_1 = find_((info) => info.kind === 'mate' && info.moves === 1);
const MATE_IN_2 = find_((info) => info.kind === 'mate' && info.moves === 2);
const DEFENSE = PUZZLES.find((puzzle) => puzzle.kind === 'defense' && puzzle.saves)!;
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

/** Where the browser keeps the tries of an account that could not be sent. */
const PENDING = 'ligungi.puzzleTriesPending';

const view = (id: string, rating = 1500): PuzzleView => ({ id, rating, plays: 12, attempt: null, vote: null, daily: null });

/** Waits for the computer's reply in a longer puzzle (it waits a moment before answering). */
const waitForReply = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
  await settle();
};

/** Waits for the next puzzle of a run, when the board takes moves again. */
const waitForNext = async () => {
  await vi.waitFor(
    async () => {
      await settle(1);
      expect(board.movable).not.toBeNull();
    },
    { timeout: 3000 },
  );
};

/** Waits for a wrong move to be refused and taken back by the page, which then takes moves again. */
const waitForMoveBack = async () => {
  await vi.waitFor(async () => {
    await settle(1);
    expect(find('.ligungi-drill__feedback').className).toContain('error');
  });
  await vi.waitFor(
    async () => {
      await settle(1);
      expect(board.movable).not.toBeNull();
    },
    { timeout: 3000 },
  );
};

describe('a puzzle', () => {
  it('on /puzzles, asks for one near the player and puts it in the address', async () => {
    server.get('/api/puzzles/next', { id: MATE_IN_1.id }).get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite('/puzzles', { account: ALICE });
    await settle(10);
    expect(window.location.pathname).toBe(`/puzzles/${MATE_IN_1.id}`);
  });

  it('says every puzzle is solved without offering to clear filters nobody set, and offers it with one set', async () => {
    server.get('/api/puzzles/next', failure(404, 'noPuzzleLeft'));
    await openSite('/puzzles', { account: ALICE });
    await settle(10);
    expect(pageText()).toContain(ENGLISH.puzzles.allSolved);
    expect(findAll('.ligungi-drill-loading a.button').map((link) => link.getAttribute('href'))).toEqual(['/streak']);
    await openSite('/puzzles?theme=mateIn1', { account: ALICE });
    await settle(10);
    expect(pageText()).toContain(ENGLISH.errors.noPuzzleLeft);
    expect(findAll('.ligungi-drill-loading a.button').map((link) => link.getAttribute('href'))).toEqual(['/puzzles']);
  });

  it('says the puzzles could not be loaded, and asks again when told to', async () => {
    let online = false;
    server
      .get('/api/puzzles/next', (...args: Parameters<typeof unreachable>) => (online ? { id: MATE_IN_1.id } : unreachable(...args)))
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite('/puzzles', { account: ALICE });
    await settle(10);
    expect(pageText()).toContain(ENGLISH.connection.pageText);
    expect(pageText()).not.toContain(ENGLISH.puzzles.allSolved);
    online = true;
    await click(find('.ligungi-drill-loading button.button'));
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
        easy: false,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    const info = puzzleInfo(MATE_IN_1);
    // The heading names the mode, which changes how high towers go and whether the Marshal stacks, and the task follows.
    expect(find('.ligungi-drill .ligungi-game-info__setup').textContent).toBe(ENGLISH.modes[info.mode]);
    expect(find('.ligungi-drill .ligungi-game-info__status').textContent).toBe(ENGLISH.puzzles.taskMate(info.color, 1));
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST')[0]?.body).toEqual({ account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] });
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
        easy: false,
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
        easy: false,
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
        easy: false,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain(ENGLISH.puzzles.untimed);
    expect(pageText()).not.toContain(ENGLISH.puzzles.alreadyTried);
  });

  it('says when a puzzle far below the rating leaves it as it was', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: true,
        rating: { rating: 1700, provisional: false, games: 20 },
        change: 0,
        counted: true,
        timed: true,
        easy: true,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain(ENGLISH.puzzles.easy);
    expect(pageText()).not.toContain(ENGLISH.puzzles.ratingChange('+0', 1700));
  });

  it('asks whether the player liked it once it is over, and the same answer again takes it back', async () => {
    let tried = false;
    const votes: unknown[] = [];
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => ({ ...view(id), attempt: tried ? { win: true } : null }))
      .post('/api/puzzles/:id/vote', (call) => (votes.push(call.body), call.body))
      .post('/api/puzzles/:id/attempt', () => {
        tried = true;
        return { win: true, rating: { rating: 1512, provisional: false, games: 20 }, change: 12, counted: true, timed: true, easy: false, invite: null };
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
        easy: false,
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
    expect(server.callsTo(`/api/puzzles/${MATE_IN_2.id}/attempt`, 'POST')[0]?.body).toEqual({
      account: ALICE.id,
      win: true,
      moves: [MATE_IN_2.line[0], MATE_IN_2.line[2]],
    });
  });

  it('asks to stop the mate in a defense, says why a move fails and takes any move that saves', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        easy: false,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${DEFENSE.id}`, { account: ALICE });
    await settle(10);
    expect(find('.ligungi-drill .ligungi-game-info__status').textContent).toBe(ENGLISH.puzzles.taskDefense(puzzleInfo(DEFENSE).color));
    const loses = legalMoves(parseFen(DEFENSE.fen))
      .map(moveToString)
      .find((text) => !DEFENSE.saves!.includes(text))!;
    await playOnBoard(loses);
    await vi.waitFor(async () => {
      await settle(1);
      expect(pageText()).toContain(ENGLISH.puzzles.wrongDefense);
    });
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    const other = DEFENSE.saves!.find((text) => text !== DEFENSE.line[0])!;
    await playOnBoard(other);
    expect(pageText()).toContain('Solved!');
    expect(server.callsTo(`/api/puzzles/${DEFENSE.id}/attempt`, 'POST').at(-1)?.body).toEqual({ account: ALICE.id, win: true, moves: [other] });
  });

  it('refuses a move that does not win by force in a mate, and counts the try as lost', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', {
        win: false,
        rating: { rating: 1490, provisional: false, games: 20 },
        change: -10,
        counted: true,
        timed: true,
        easy: false,
        invite: null,
      } satisfies PuzzleAttemptResult);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(quietMove(MATE_IN_1));
    await vi.waitFor(async () => {
      await settle(1);
      expect(pageText()).toContain(ENGLISH.puzzles.wrongMate);
    });
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST')[0]?.body).toEqual({ account: ALICE.id, win: false });

    // Starting over sends the new try too: only the first one moves the rating, and a later win makes it solved.
    expect(pageText()).toMatch(/(?<!\d)0 of \d+ solved/);
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain('Solved!');
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST').map((call) => call.body)).toEqual([
      { account: ALICE.id, win: false },
      { account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] },
    ]);
  });

  it('keeps as solved, on the account, a puzzle solved after a wrong move that came back by itself', async () => {
    const answer = (win: boolean): PuzzleAttemptResult => ({
      win,
      rating: { rating: 1490, provisional: false, games: 20 },
      change: win ? 0 : -10,
      counted: !win,
      timed: true,
      easy: false,
      invite: null,
    });
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id)).post('/api/puzzles/:id/attempt', (call) => answer((call.body as { win: boolean }).win));
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(pageText()).toMatch(/(?<!\d)0 of \d+ solved/);
    await playOnBoard(quietMove(MATE_IN_1));
    await waitForMoveBack();
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    expect(pageText()).toContain(ENGLISH.puzzles.solvedAfterFail);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST').map((call) => call.body)).toEqual([
      { account: ALICE.id, win: false },
      { account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] },
    ]);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
    // The first try is the one the rating line tells about.
    expect(pageText()).toContain('Puzzle rating: 1490 (-10)');
    expect(pageText()).not.toContain(ENGLISH.puzzles.alreadyTried);
  });

  it('keeps as solved, in the browser, a puzzle a visitor solved after a wrong move that came back by itself', async () => {
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${MATE_IN_1.id}`);
    await settle(10);
    await playOnBoard(quietMove(MATE_IN_1));
    await waitForMoveBack();
    await playOnBoard(MATE_IN_1.line[0]!);
    expect(pageText()).toContain(ENGLISH.puzzles.solvedAfterFail);
    expect(JSON.parse(localStorage.getItem('ligungi.puzzlesSolved') ?? '[]')).toEqual([MATE_IN_1.id]);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`)).toEqual([]);
    expect(localStorage.getItem(PENDING)).toBeNull();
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
        easy: false,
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
    expect(server.callsTo(`/api/puzzles/${MATE_IN_1.id}/attempt`, 'POST').map((call) => call.body)).toEqual([{ account: ALICE.id, win: false }]);
  });

  it('takes another move that wins by force, answers it and goes on to the end', async () => {
    const puzzle = PUZZLES.find((candidate) => candidate.id === 'a3a122ae')!;
    const [other, { reply }] = Object.entries(puzzle.wins!).find(([text]) => text !== puzzle.line[0])!;
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${puzzle.id}`, { account: ALICE });
    await settle(10);
    // The puzzle's code is there from the start, to tell others about it.
    expect(pageText()).toContain(`Puzzle #${puzzle.id}`);
    await playOnBoard(other);
    await waitForReply();
    const position = [other, reply].reduce((at, text) => applyMove(at, parseMove(text)!), parseFen(puzzle.fen));
    const last = legalMoves(position).find((move) => legalMoves(applyMove(position, move)).length === 0)!;
    await playOnBoard(moveToString(last));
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
        easy: false,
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
        easy: false,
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
        easy: false,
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
        expect(pageText()).toContain(ENGLISH.puzzles.wrongMate);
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
        easy: false,
        invite: null,
      })
      .post('/api/puzzles/daily/solved', { recent: [today], streak: 1, best: 1, attempt: null });
    await openSite('/puzzles/daily', { account: ALICE });
    expect(find('.ligungi-drill h1').textContent).not.toBe('');
    await solveAfterWrongTry();
    expect(server.callsTo('/api/puzzles/daily/solved', 'POST').map((call) => call.body)).toEqual([
      { account: ALICE.id, id: MATE_IN_1.id, moves: [MATE_IN_1.line[0]] },
    ]);
    expect(localStorage.getItem('ligungi.dailyPuzzleDays')).toBeNull();

    await resetSite();
    server.get('/api/puzzles/daily', daily).get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite('/puzzles/daily');
    await solveAfterWrongTry();
    expect(server.callsTo('/api/puzzles/daily/solved', 'POST')).toEqual([]);
    expect(JSON.parse(localStorage.getItem('ligungi.dailyPuzzleDays') ?? '[]')).toEqual([today]);

    // Opened by its own address, today's puzzle counts the same.
    await resetSite();
    server.get('/api/puzzles/:id', (_, { id = '' }) => ({ ...view(id), daily: today }));
    await openSite(`/puzzles/${MATE_IN_1.id}`);
    await solveAfterWrongTry();
    expect(JSON.parse(localStorage.getItem('ligungi.dailyPuzzleDays') ?? '[]')).toEqual([today]);

    // Also when it is solved before the page knows which day it is of: the page asks again.
    await resetSite();
    let asked = 0;
    server.get('/api/puzzles/:id', (_, { id = '' }) => (asked++ < 2 ? failure(503, 'internal') : { ...view(id), daily: today }));
    await openSite(`/puzzles/${MATE_IN_1.id}`);
    await solveAfterWrongTry();
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('ligungi.dailyPuzzleDays') ?? '[]')).toEqual([today]));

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

describe('the puzzle of the day on a device whose date is wrong', () => {
  it('counts for the day the server says', async () => {
    const info = puzzleInfo(MATE_IN_1);
    const { noteServerTime } = await import('../../src/core/serverClock.ts');
    const serverTime = Date.now() - 3 * 86_400_000;
    const day = new Date(serverTime).toISOString().slice(0, 10);
    const daily: DailyPuzzle = {
      id: MATE_IN_1.id,
      day,
      fen: MATE_IN_1.fen,
      color: info.color,
      kind: info.kind,
      moves: info.moves,
      rating: 1100,
      plays: 3,
      mine: null,
    };
    server.get('/api/puzzles/daily', daily).get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    noteServerTime(serverTime, 0);
    try {
      await openSite('/puzzles/daily');
      await settle(10);
      await playOnBoard(MATE_IN_1.line[0]!);
      await settle(5);
      expect(JSON.parse(localStorage.getItem('ligungi.dailyPuzzleDays') ?? '[]')).toEqual([day]);
    } finally {
      noteServerTime(Date.now(), 0);
    }
  });
});

describe('a try that does not reach the account', () => {
  const attempt = `/api/puzzles/${MATE_IN_1.id}/attempt`;
  const won: PuzzleAttemptResult = {
    win: true,
    rating: { rating: 1512, provisional: false, games: 20 },
    change: 12,
    counted: true,
    timed: true,
    easy: false,
    invite: null,
  };
  const lost: PuzzleAttemptResult = {
    win: false,
    rating: { rating: 1490, provisional: false, games: 20 },
    change: -10,
    counted: true,
    timed: true,
    easy: false,
    invite: null,
  };
  const later: PuzzleAttemptResult = {
    win: true,
    rating: { rating: 1490, provisional: false, games: 20 },
    change: 0,
    counted: false,
    timed: true,
    easy: false,
    invite: null,
  };
  const pending = (): unknown[] => JSON.parse(localStorage.getItem(PENDING) ?? '[]') as unknown[];
  const backOnline = async () => {
    await act(() => void window.dispatchEvent(new Event('online')));
    await settle(10);
  };
  /** The server as it answers again: every try it takes, in the order they arrive. */
  const answering = () => {
    const taken: unknown[] = [];
    let solved = false;
    server
      .get('/api/puzzles/solved', () => (solved ? [MATE_IN_1.id] : []))
      .post('/api/puzzles/:id/attempt', (call) => {
        const { win } = call.body as { win: boolean };
        const first = taken.length === 0;
        taken.push(call.body);
        solved ||= win;
        return win ? (first ? won : later) : lost;
      });
    return taken;
  };

  it('is kept in the browser, says so, and is sent when the connection is back', async () => {
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id)).post('/api/puzzles/:id/attempt', unreachable);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    expect(pageText()).toContain('Solved!');
    expect(findAll('[role="status"]').map((element) => element.textContent)).toContain(ENGLISH.puzzles.unsent);
    expect(pageText()).not.toContain('Puzzle rating:');
    expect(pending()).toMatchObject([{ user: ALICE.id, kind: 'try', puzzle: MATE_IN_1.id, moves: [MATE_IN_1.line[0]], day: null }]);
    expect(server.callsTo(attempt, 'POST')).toHaveLength(1);

    // Still no connection: it goes on waiting.
    await backOnline();
    expect(server.callsTo(attempt, 'POST')).toHaveLength(2);
    expect(pageText()).toContain(ENGLISH.puzzles.unsent);
    expect(pending()).toHaveLength(1);

    const taken = answering();
    await backOnline();
    expect(taken).toEqual([{ account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] }]);
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it('counts as solved when the page is opened again, and is sent then if the server answers', async () => {
    server
      .get('/api/puzzles/solved', [])
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', failure(503, 'unavailable'));
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    expect(pending()).toHaveLength(1);

    // Opened again while the server still fails: the account does not have it, the browser does.
    await openSite('/', { account: ALICE });
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(server.callsTo(attempt, 'POST')).toHaveLength(2);
    expect(find('.ligungi-drill .ligungi-tag').textContent).toBe(ENGLISH.puzzles.solvedTag);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
    expect(pageText()).toContain(ENGLISH.puzzles.unsent);
    expect(pending()).toHaveLength(1);

    // Without a connection the account's list does not come either.
    server.get('/api/puzzles/solved', unreachable).post('/api/puzzles/:id/attempt', unreachable);
    await openSite('/', { account: ALICE });
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(find('.ligungi-drill .ligungi-tag').textContent).toBe(ENGLISH.puzzles.solvedTag);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);

    const taken = answering();
    await openSite('/', { account: ALICE });
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(taken).toEqual([{ account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] }]);
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
  });

  it('sends a lost try that was kept before the win that came after it', async () => {
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id)).post('/api/puzzles/:id/attempt', unreachable);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(quietMove(MATE_IN_1));
    await waitForMoveBack();
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    expect(pending()).toMatchObject([
      { kind: 'try', moves: null },
      { kind: 'try', moves: [MATE_IN_1.line[0]] },
    ]);
    // The win waits behind the lost try: only that one was asked again.
    expect(server.callsTo(attempt, 'POST').map((call) => call.body)).toEqual([
      { account: ALICE.id, win: false },
      { account: ALICE.id, win: false },
    ]);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);

    const taken = answering();
    await backOnline();
    expect(taken).toEqual([
      { account: ALICE.id, win: false },
      { account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] },
    ]);
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
  });

  it('is not kept when the server refuses it for good, and the page says why', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .get('/api/puzzles/solved', [])
      .post('/api/puzzles/:id/attempt', failure(400, 'invalidPuzzle'));
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(10);
    expect(findAll('[role="status"]').map((element) => element.textContent)).toContain(ENGLISH.errors.invalidPuzzle);
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(server.callsTo(attempt, 'POST')).toHaveLength(1);
    expect(pageText()).toMatch(/(?<!\d)0 of \d+ solved/);

    // Starting over is another try: what the earlier one was told goes away.
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    expect(pageText()).not.toContain(ENGLISH.errors.invalidPuzzle);
  });

  it('says so too when the server refuses it only later, and no longer counts it as solved', async () => {
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .get('/api/puzzles/solved', [])
      .post('/api/puzzles/:id/attempt', unreachable);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);

    server.post('/api/puzzles/:id/attempt', failure(400, 'invalidPuzzle'));
    await backOnline();
    expect(findAll('[role="status"]').map((element) => element.textContent)).toContain(ENGLISH.errors.invalidPuzzle);
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(pageText()).toMatch(/(?<!\d)0 of \d+ solved/);
  });

  it('shows nothing about what waits of another puzzle or another account', async () => {
    const entry = { user: ALICE.id, kind: 'try', puzzle: MATE_IN_2.id, moves: [MATE_IN_1.line[0]], day: null, at: Date.now() };
    localStorage.setItem(PENDING, JSON.stringify([entry, { ...entry, user: BOB.id, puzzle: MATE_IN_1.id }]));
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .get('/api/puzzles/solved', [])
      .post('/api/puzzles/:id/attempt', unreachable);
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
    expect(document.querySelector('.ligungi-drill .ligungi-tag')).toBeNull();
    expect(pageText()).toMatch(/(?<!\d)1 of \d+ solved/);
    expect(server.callsTo(attempt, 'POST')).toEqual([]);
    expect(pending()).toHaveLength(2);
  });

  it('sends the wrong move made before the account was known, ahead of the win', async () => {
    const taken = answering();
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id));
    await openSite(`/puzzles/${MATE_IN_1.id}`);
    await settle(10);
    await playOnBoard(quietMove(MATE_IN_1));
    await waitForMoveBack();
    expect(taken).toEqual([]);
    await act(() => session.set({ loaded: true, user: ALICE, moderator: false }));
    await settle(5);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(10);
    expect(taken).toEqual([
      { account: ALICE.id, win: false },
      { account: ALICE.id, win: true, moves: [MATE_IN_1.line[0]] },
    ]);
    expect(pageText()).toContain('Puzzle rating: 1490 (-10)');
  });

  it('is sent again when the player comes back to the page', async () => {
    server.get('/api/puzzles/:id', (_, { id = '' }) => view(id)).post('/api/puzzles/:id/attempt', failure(503, 'unavailable'));
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    const taken = answering();
    await act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle(10);
    expect(taken).toHaveLength(1);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it('keeps the puzzle of the day solved while it cannot be sent, and sends it the same day', async () => {
    const info = puzzleInfo(MATE_IN_1);
    const today = new Date().toISOString().slice(0, 10);
    const days: DailyPuzzleDays = { recent: [], streak: 0, best: 0, attempt: null };
    const daily: DailyPuzzle = {
      id: MATE_IN_1.id,
      day: today,
      fen: MATE_IN_1.fen,
      color: info.color,
      kind: info.kind,
      moves: info.moves,
      rating: 1100,
      plays: 3,
      mine: days,
    };
    const solvedDays: unknown[] = [];
    server
      .get('/api/puzzles/daily', daily)
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', won)
      .post('/api/puzzles/daily/solved', failure(429, 'tooManyAttempts'));
    await openSite('/puzzles/daily', { account: ALICE });
    await settle(10);
    await playOnBoard(MATE_IN_1.line[0]!);
    await settle(5);
    // The try went through, so its rating line is shown; the day waits.
    expect(pageText()).toContain('Puzzle rating: 1512 (+12)');
    expect(pageText()).toContain(ENGLISH.puzzles.unsent);
    expect(pending()).toMatchObject([{ user: ALICE.id, kind: 'daily', puzzle: MATE_IN_1.id, moves: [MATE_IN_1.line[0]], day: today }]);

    server.post(
      '/api/puzzles/daily/solved',
      (call) => (solvedDays.push(call.body), { ...days, recent: [today], streak: 1, best: 1 } satisfies DailyPuzzleDays),
    );
    await backOnline();
    expect(solvedDays).toEqual([{ account: ALICE.id, id: MATE_IN_1.id, moves: [MATE_IN_1.line[0]] }]);
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
  });

  it('does not show on another try an answer that came after the player started over', async () => {
    let release: (answer: PuzzleAttemptResult) => void = () => undefined;
    server
      .get('/api/puzzles/:id', (_, { id = '' }) => view(id))
      .post('/api/puzzles/:id/attempt', () => new Promise<PuzzleAttemptResult>((resolve) => (release = resolve)));
    await openSite(`/puzzles/${MATE_IN_1.id}`, { account: ALICE });
    await settle(10);
    await click(findAll('button').find((button) => button.textContent === 'Show solution'));
    await click(findAll('button').find((button) => button.textContent === 'Start over'));
    expect(server.callsTo(attempt, 'POST').map((call) => call.body)).toEqual([{ account: ALICE.id, win: false }]);
    // On its way for the first time: nothing says it could not be sent.
    expect(pageText()).not.toContain(ENGLISH.puzzles.unsent);
    await act(() => release(lost));
    await settle(5);
    expect(pageText()).not.toContain('Puzzle rating:');
    expect(localStorage.getItem(PENDING)).toBeNull();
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
    await waitForNext();
    await playOnBoard(quietMove(MATE_IN_1));
    await waitForReply();
    expect(saved).toMatchObject({ runs: [{ kind: 'streak', score: 1 }] });
  });

  it('does not leave on the page the seconds the last move of a Storm cost', async () => {
    server.get('/api/puzzles/sequence', { ids: [MATE_IN_1.id] });
    await openSite('/storm');
    await settle(10);
    await playOnBoard(quietMove(MATE_IN_1));
    await vi.waitFor(async () => {
      await settle(1);
      expect(document.querySelector('.ligungi-run__flash')).not.toBeNull();
    });
    // The run ends before the time that text stays.
    await waitForReply();
    expect(board.movable).toBeNull();
    expect(document.querySelector('.ligungi-run__flash')).toBeNull();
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
    await waitForNext();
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
    expect(server.callsTo('/api/puzzles/runs', 'POST').map((call) => call.body)).toEqual([{ account: ALICE.id, runs: [{ kind: 'storm', score: 7, at }] }]);
    expect(localStorage.getItem('ligungi.puzzleRunsPending')).toBeNull();
  });

  const PENDING = 'ligungi.puzzleRunsPending';
  const records = { runs: [], best: { streak: 11, storm: 23 } } satisfies PuzzleRunsView;

  it('shows the records of the account whatever happens to a waiting run, and drops one refused for good', async () => {
    const run = { kind: 'storm', score: 7, at: Date.now() - 60_000, user: ALICE.id };
    for (const [answer, left] of [
      [failure(400, 'invalidPuzzleRun'), null],
      [failure(429, 'tooManyAttempts'), JSON.stringify([run])],
    ] as const) {
      await resetSite();
      localStorage.setItem(PENDING, JSON.stringify([run]));
      server
        .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id] })
        .get('/api/puzzles/runs', records)
        .post('/api/puzzles/runs', answer);
      await openSite('/streak', { account: ALICE });
      await settle(10);
      expect(server.callsTo('/api/puzzles/runs', 'GET')).toHaveLength(1);
      expect(pageText()).toContain('11');
      expect(localStorage.getItem(PENDING)).toBe(left);
    }
  });

  it('keeps a run played before the server said who is signed in for that account, or as any guest run when nobody is', async () => {
    const { session } = await import('../../src/core/session.ts');
    for (const account of [ALICE, null]) {
      await resetSite();
      server
        .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id] })
        .get('/api/puzzles/runs', records)
        .post('/api/puzzles/runs', records);
      await openSite('/streak');
      session.set({ loaded: true, user: null, moderator: false, unknown: true });
      await settle(10);
      await playOnBoard(quietMove(MATE_IN_1));
      await waitForReply();
      expect(localStorage.getItem('ligungi.puzzleRuns')).toBeNull();
      expect(JSON.parse(localStorage.getItem(PENDING)!)).toMatchObject([{ kind: 'streak', score: 0, user: null }]);

      session.set({ loaded: true, user: account, moderator: false });
      await settle(10);
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(server.callsTo('/api/puzzles/runs', 'POST')).toHaveLength(account ? 1 : 0);
      if (account) expect(localStorage.getItem('ligungi.puzzleRuns')).toBeNull();
      else expect(JSON.parse(localStorage.getItem('ligungi.puzzleRuns')!)).toEqual([{ kind: 'streak', score: 0, at: expect.any(Number) }]);
    }
  });

  it('sends a waiting run only to the account that played it', async () => {
    const at = Date.now() - 60_000;
    const run = { kind: 'storm', score: 7, at, user: BOB.id };
    localStorage.setItem(PENDING, JSON.stringify([run, { kind: 'streak', score: 2, at, user: ALICE.id }]));
    server
      .get('/api/puzzles/sequence', { ids: [MATE_IN_1.id] })
      .get('/api/puzzles/runs', records)
      .post('/api/puzzles/runs', records);
    await openSite('/streak', { account: ALICE });
    await settle(10);
    expect(server.callsTo('/api/puzzles/runs', 'POST').map((call) => call.body)).toEqual([{ account: ALICE.id, runs: [{ kind: 'streak', score: 2, at }] }]);
    expect(localStorage.getItem(PENDING)).toBe(JSON.stringify([run]));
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
