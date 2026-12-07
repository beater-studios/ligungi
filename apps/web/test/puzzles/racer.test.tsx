// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, isMarshalAttacked, legalMoves, moveToString, opposite, parseFen } from '@ligungi/engine';
import { puzzleInfo } from '@ligungi/content';
import { PUZZLES } from '@ligungi/content/puzzles';
import type { RacePlayerView, RaceView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle } = await import('../support/site.tsx');
const { ALICE, BOB } = await import('../support/fixtures.ts');
const { failure } = await import('../support/server.ts');
const { submit, type } = await import('../support/site.tsx');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');
const { ENGLISH } = await import('../../src/i18n/messages.ts');

beforeEach(resetSite);

const MATES = PUZZLES.filter((puzzle) => {
  const info = puzzleInfo(puzzle);
  return info.kind === 'mate' && info.moves === 1;
}).slice(0, 3);

/** A legal move of `puzzle` that is no mate: it does not even attack the Marshal. */
const quietMove = (puzzle: (typeof PUZZLES)[number]) => {
  const start = parseFen(puzzle.fen);
  return moveToString(
    legalMoves(start).find(
      (move) => moveToString(move) !== puzzle.line[0] && move.kind !== 'done' && !isMarshalAttacked(applyMove(start, move), opposite(start.turn)),
    )!,
  );
};

const player = (name: string, score: number, me = false): RacePlayerView => ({ name, user: { id: `id-${name}`, name }, guest: null, score, me });

const race = (overrides: Partial<RaceView> = {}): RaceView => ({
  id: 'race0001',
  kind: 'friends',
  status: 'waiting',
  owner: true,
  startsIn: null,
  endsIn: null,
  puzzles: null,
  players: [player('alice', 0, true)],
  ghosts: [],
  you: { index: 0, score: 0, combo: 0, skipUsed: false },
  ...overrides,
});

const racing = (overrides: Partial<RaceView> = {}) =>
  race({
    status: 'racing',
    startsIn: 0,
    endsIn: 90_000,
    puzzles: MATES.map((puzzle) => puzzle.id),
    players: [player('alice', 0, true), player('bob', 0)],
    ...overrides,
  });

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);

describe('Puzzle Racer', () => {
  it('starts a public race from the Racer page', async () => {
    server.post('/api/racer/public', { id: 'race0002' }).get('/api/racer/:id', race({ id: 'race0002', kind: 'public', owner: false }));
    await openSite('/racer', { account: ALICE });
    await click(find('.ligungi-racer__actions button.ligungi-button-good'));
    expect(server.callsTo('/api/racer/public', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/racer/race0002');
  });

  it('joins a friends race on arrival, shares its link, and lets its creator start it', async () => {
    server
      .get('/api/racer/:id', race({ you: null }))
      .post('/api/racer/:id/join', { ok: true })
      .post('/api/racer/:id/start', { ok: true });
    await openSite('/racer/race0001', { account: ALICE });
    expect(server.sent('sub')).toContainEqual({ t: 'sub', topic: 'race:race0001' });
    expect(server.callsTo('/api/racer/race0001/join', 'POST')).toHaveLength(1);
    expect(pageText()).toContain('Send the link to your friends and start the race when everyone is in.');
    expect(find<HTMLInputElement>('.copy-me__target').value).toMatch(/\/racer\/race0001$/);
    await click(button('Start the race'));
    expect(server.callsTo('/api/racer/race0001/start', 'POST')).toHaveLength(1);
  });

  it('sends each move to the server, goes on after a puzzle, and skips once', async () => {
    server.get('/api/racer/:id', racing());
    await openSite('/racer/race0001', { account: ALICE });
    await settle(10);
    // Already racing and in it: nothing to join.
    expect(server.callsTo('/api/racer/race0001/join')).toEqual([]);
    expect(pageText()).toContain(`${ENGLISH.modes[puzzleInfo(MATES[0]!).mode]}: `);
    await playOnBoard(MATES[0]!.line[0]!);
    expect(server.sent('raceMove')).toEqual([{ t: 'raceMove', race: 'race0001', puzzle: 0, move: MATES[0]!.line[0] }]);

    // After a short pause on the solved puzzle, the next one is on the board.
    await settle(80);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await settle();
    expect(board.movable).not.toBeNull();
    await click(findAll('.follow-up button').at(-1));
    expect(server.sent('raceSkip')).toEqual([{ t: 'raceSkip', race: 'race0001', puzzle: 1 }]);
  });

  it('moves on after a wrong move, which scores nothing', async () => {
    server.get('/api/racer/:id', racing());
    await openSite('/racer/race0001', { account: ALICE });
    await settle(10);
    await playOnBoard(quietMove(MATES[0]!));
    expect(server.sent('raceMove')).toHaveLength(1);
    // A moment later the next puzzle is on the board, and its move goes out for puzzle 1.
    await new Promise((resolve) => setTimeout(resolve, 800));
    await settle();
    await playOnBoard(MATES[1]!.line[0]!);
    expect(server.sent('raceMove').at(-1)).toEqual({ t: 'raceMove', race: 'race0001', puzzle: 1, move: MATES[1]!.line[0] });
  });

  it("in the screen reader mode, says how each puzzle ended and reads every racer's score", async () => {
    updatePrefs({ screenReader: true });
    server.get('/api/racer/:id', racing({ players: [player('alice', 2, true), player('bob', 5)], you: { index: 0, score: 2, combo: 1, skipUsed: false } }));
    await openSite('/racer/race0001', { account: ALICE });
    await settle(10);
    const log = () => findAll('.ligungi-blind__log p').map((entry) => entry.textContent ?? '');
    await type(find<HTMLInputElement>('#blind-command'), 'r');
    await submit(find('#blind-command').closest('form')!);
    expect(log().at(-1)).toMatch(/Score: 2\. Combo: 1\. Players: bob 5, You 2\.$/);

    await playOnBoard(quietMove(MATES[0]!));
    await vi.waitFor(() => expect(log().at(-1)).toBe('Wrong.'));
    // The next puzzle starts over without reading the last one's outcome again.
    await new Promise((resolve) => setTimeout(resolve, 800));
    await settle();
    expect(log()).not.toContain('Wrong.');
    await playOnBoard(MATES[1]!.line[0]!);
    await vi.waitFor(() => expect(log()).toContain('Right.'));
  });

  it('names the winner at the end, and races again', async () => {
    server
      .get(
        '/api/racer/:id',
        race({ status: 'finished', puzzles: MATES.map((puzzle) => puzzle.id), endsIn: 0, players: [player('alice', 7, true), player('bob', 4)] }),
      )
      .post('/api/racer', { id: 'race0003' });
    await openSite('/racer/race0001', { account: ALICE });
    await settle(10);
    expect(pageText()).toContain('You win!');
    await click(button('Race again'));
    expect(server.callsTo('/api/racer', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/racer/race0003');
  });

  it('says so when the race no longer exists', async () => {
    server.get('/api/racer/:id', failure(404, 'raceNotFound', 'Race not found'));
    await openSite('/racer/norace01', { account: BOB });
    expect(pageText()).toContain('This race no longer exists.');
  });
});
