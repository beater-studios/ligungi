// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LESSON_STAGES } from '@ligungi/content';
import { Game, applyMove, initialPosition, legalMoves, moveToString, parseFen, parseMove, repetitionKey, toFen } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, computer, find, findAll, openSite, pageText, resetSite, server, settle, submit } = await import('../support/site.tsx');
const { ALICE, gameSummary, me } = await import('../support/fixtures.ts');
const { failure } = await import('../support/server.ts');
const { SITE_URL } = await import('../../src/source.ts');

beforeEach(resetSite);

/** The computer's side in these tests: its first legal move, as the engine lists them. */
const firstLegal = ({ fen }: { fen: string }) => moveToString(legalMoves(parseFen(fen))[0]!);

/** A position where White mates at once: the first exercise of the lessons' mate stage. */
const MATE = parseFen(LESSON_STAGES.find((stage) => stage.id === 'mate')!.exercises[0]!.fen);
const MATE_MOVE = moveToString(
  legalMoves(MATE).find((move) => {
    const game = new Game(MATE);
    game.play(move);
    return game.outcome?.winner === 'white';
  })!,
);

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const choose = (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label)));
const think = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
  await settle();
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a game against the computer', () => {
  it('starts in the mode and level picked, sends each position to the computer and plays its answer', async () => {
    computer.answer = firstLegal;
    await openSite('/computer');
    await choose('ai-level', 'Careful');
    await click(button('Start'));
    expect(find('.ligungi-game-info__mode').textContent).toBe('Beginner');
    expect(find('.ligungi-game-info__setup').textContent).toBe('Computer · level 3 · Careful · Casual');
    expect(document.querySelector('.ligungi-game-info__result')).toBeNull();
    expect(find('.ligungi-game-info__actions .button').classList.contains('button-empty')).toBe(true);
    expect(computer.requests).toEqual([]);

    const first = moveToString(legalMoves(initialPosition('beginner'))[0]!);
    await playOnBoard(first);
    expect(computer.requests).toHaveLength(1);
    // The position after the player's move, and the one before it, so the computer can tell a repetition.
    expect(computer.requests[0]).toEqual({
      fen: toFen(applyMove(initialPosition('beginner'), parseMove(first)!)),
      level: 3,
      history: [repetitionKey(initialPosition('beginner'))],
    });
    await think();
    expect(findAll('.rmoves z7yx:not(.empty)')).toHaveLength(2);

    // Taking back on the player's turn undoes the computer's move and the player's.
    await click(find('button[title="Take back"]'));
    expect(findAll('.rmoves z7yx:not(.empty)')).toHaveLength(0);
    expect(find<HTMLAnchorElement>('a.fbt.analysis').getAttribute('href')).toBe('/analysis?mode=beginner&first=white&moves=&color=white');
  });

  it("runs only the player's clock when the game has one, with the increment after each move", async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    computer.answer = firstLegal;
    await openSite('/computer');
    expect(pageText()).not.toContain('Only your clock runs');
    await choose('ai-clock', '5+3');
    expect(pageText()).toContain('Only your clock runs');
    await click(button('Start'));
    expect(find('.ligungi-game-info__setup').textContent).toBe('Computer · level 2 · Greedy · 5+3 · Casual');
    expect(findAll('.rclock')).toHaveLength(1);
    expect(find('.rclock .time').textContent).toBe('5:00');

    // Ten seconds on the first move, then three back.
    now = 11_000;
    await playOnBoard(moveToString(legalMoves(initialPosition('beginner'))[0]!));
    await think();
    expect(computer.requests).toHaveLength(1);
    expect(find('.rclock .time').textContent).toBe('4:53');
  });

  it('ends the game when the player runs out of time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await openSite('/computer');
    await choose('ai-clock', '5+3');
    await click(button('Start'));
    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    await settle();
    expect(find('.ligungi-game-info__status').textContent).toBe('Black wins');
    expect(find('.ligungi-game-info__reason').textContent).toContain('by timeout');
    expect(find<HTMLButtonElement>('button[title="Take back"]').disabled).toBe(true);
    // It ended here, so its seal is stamped.
    expect(find('.ligungi-end-seal.is-stamped').title).toBe('時間切れ (jikangire)');
    expect(findAll('.follow-up button').map((element) => element.textContent)).toEqual(['New game']);
    expect(computer.requests).toEqual([]);
  });

  it('keeps with the game the time really left, and takes no move back once it ran out', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    computer.answer = firstLegal;
    await openSite('/computer');
    await choose('ai-clock', '5+3');
    await click(button('Start'));
    await playOnBoard(moveToString(legalMoves(initialPosition('beginner'))[0]!));
    await think();
    now += 60_000;
    await act(() => void window.dispatchEvent(new Event('pagehide')));
    const kept = () => (JSON.parse(localStorage.getItem('ligungi.computerGame')!) as { clock: { left: number } }).clock.left;
    expect(kept()).toBeLessThan(245_000);
    now += 30_000;
    await openSite('/about');
    expect(kept()).toBeLessThan(215_000);
  });

  it("chimes when the computer's reply makes it the player's turn, if they turned it on", async () => {
    const played: string[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.resolve();
    });
    const { updatePrefs } = await import('../../src/prefs/prefs.ts');
    computer.answer = firstLegal;
    await openSite('/computer');
    updatePrefs({ turnSound: 'always' });
    await choose('ai-color', 'Black');
    await click(button('Start'));
    // The start of the game has its own sound, the same file.
    played.length = 0;
    await think();
    await think();
    expect(findAll('.rmoves z7yx:not(.empty)')).toHaveLength(1);
    expect(played.filter((src) => src.includes('GenericNotify'))).toHaveLength(1);
  });

  it('lets the computer open the game when the player takes Black', async () => {
    computer.answer = firstLegal;
    await openSite('/computer');
    await choose('ai-color', 'Black');
    await click(button('Start'));
    expect(board.orientation).toBe('black');
    expect(computer.requests).toHaveLength(1);
    await think();
    expect(findAll('.rmoves z7yx:not(.empty)')).toHaveLength(1);
  });

  it('offers the free draft in a mode with a draft, and says so during the game', async () => {
    await openSite('/computer');
    expect(document.querySelector('#ai-free')).toBeNull();
    await choose('ai-mode', 'Advanced');
    await click(find('#ai-free'));
    await click(button('Start'));
    expect(find('.ligungi-game-info').textContent).toContain('Each player places pieces until they declare done');
    await click(findAll('.ligungi-game-info button').find((element) => element.textContent === 'New game'));
    expect(find('.ligungi-computer__form')).toBeDefined();
  });

  it('starts from a position set up elsewhere, and offers a new game when it ends', async () => {
    server.get('/api/me', me(ALICE));
    await openSite(`/computer?fen=${encodeURIComponent(toFen(MATE))}`);
    expect(find('.ligungi-computer__custom').textContent).toContain('White to move');
    expect(document.querySelector('input[name="ai-mode"]')).toBeNull();
    await click(button('Start'));
    await playOnBoard(MATE_MOVE);
    expect(findAll('.follow-up button').map((element) => element.textContent)).toEqual(['New game']);
    // The card says how it ended, and a new game becomes its main action.
    expect(find('.ligungi-game-info__status').textContent).toBe('White wins');
    expect(find('.ligungi-game-info__actions .button').classList.contains('button-empty')).toBe(false);
    expect(find<HTMLAnchorElement>('a.fbt.analysis').getAttribute('href')).toMatch(/^\/analysis\?fen=/);
    await click(find('.follow-up button'));
    expect(find('.ligungi-computer__form')).toBeDefined();
  });

  it('exports the game as text, in the format the import reads back', async () => {
    computer.answer = firstLegal;
    await openSite('/computer');
    await click(button('Start'));
    const first = moveToString(legalMoves(initialPosition('beginner'))[0]!);
    await playOnBoard(first);
    await think();
    await click(button('Export'));
    const text = find<HTMLTextAreaElement>('.ligungi-export__text').value;
    expect(text.split('\n').slice(0, 5)).toEqual([
      `[Site "${SITE_URL}/computer"]`,
      expect.stringMatching(/^\[Date "\d{4}\.\d{2}\.\d{2}"\]$/),
      '[Mode "beginner"]',
      '[White "Anonymous"]',
      '[Black "Computer (level 2)"]',
    ]);
    expect(text).toContain('[Rated "no"]');
    expect(text).not.toContain('[FEN');
    expect(text).toContain(`1. `);
    expect(text).toContain(`{${first}}`);
    expect(text).toMatch(/\n2\. .+\{.+\}\n/);
    expect(text.trimEnd().endsWith('?')).toBe(true);
  });

  it('exports a game from a set-up position with its start, and opens it in the analysis with every move', async () => {
    await openSite(`/computer?fen=${encodeURIComponent(toFen(MATE))}`, { account: ALICE });
    await click(button('Start'));
    await playOnBoard(MATE_MOVE);
    const analysis = new URL(find<HTMLAnchorElement>('a.fbt.analysis').href);
    expect([analysis.searchParams.get('fen'), analysis.searchParams.get('moves')]).toEqual([toFen(MATE), MATE_MOVE]);
    await click(button('Export'));
    const text = find<HTMLTextAreaElement>('.ligungi-export__text').value;
    expect(text).toContain(`[FEN "${toFen(MATE)}"]`);
    expect(text).toContain('[White "alice"]');
    expect(text).toContain('[Termination "mate"]');
    expect(text.trimEnd().endsWith('1-0')).toBe(true);
  });

  it('refuses any set-up position during a game with a clock, and the position of a correspondence one', async () => {
    const playing = (daysPerMove: number | null, fen: string) =>
      server.get(
        '/api/me',
        me(ALICE, {
          playing: [
            gameSummary({
              id: 'live0001',
              status: 'started',
              outcome: null,
              endedAt: null,
              rated: false,
              ...(daysPerMove && { timeControl: null }),
              daysPerMove,
              fen,
            }),
          ],
        }),
      );
    const start = () => find<HTMLButtonElement>('.ligungi-computer__form button[type="submit"]');
    // Another position than the game's: a move away from it helps as much.
    playing(null, toFen(initialPosition('beginner')));
    await openSite(`/computer?fen=${encodeURIComponent(toFen(MATE))}`);
    expect(find('.ligungi-computer__custom [role="alert"]').textContent).toContain('does not play from set-up positions until it ends');
    expect(start().disabled).toBe(true);
    await resetSite();
    playing(7, toFen(initialPosition('beginner')));
    await openSite(`/computer?fen=${encodeURIComponent(toFen(MATE))}`);
    expect(start().disabled).toBe(false);
    await resetSite();
    playing(7, toFen(MATE));
    await openSite(`/computer?fen=${encodeURIComponent(toFen(MATE))}`);
    expect(find('.ligungi-computer__custom [role="alert"]').textContent).toContain('one of your games in progress');
    expect(find<HTMLButtonElement>('.ligungi-computer__form button[type="submit"]').disabled).toBe(true);
    // Nor does Enter start it.
    await submit(find('.ligungi-computer__form'));
    expect(find('.ligungi-computer__form')).toBeDefined();
    expect(document.querySelector('.ligungi-game-info')).toBeNull();
    await resetSite();
    // Without a connection, the browser remembers where the correspondence game stands.
    localStorage.setItem('ligungi.playing', JSON.stringify([toFen(MATE)]));
    server.get('/api/me', failure(503, 'unavailable'));
    await openSite(`/computer?fen=${encodeURIComponent(toFen(MATE))}`);
    expect(start().disabled).toBe(true);
  });

  it('ignores a position from the address that a game cannot reach', async () => {
    await openSite('/computer?fen=nonsense');
    expect(document.querySelector('.ligungi-computer__custom')).toBeNull();
    expect(pageText()).toContain('Play against the computer');
  });
});

describe('the lookup for Komugi', () => {
  it('says how it ended in a live region, since the help beside the opponents changes without being announced', async () => {
    // The test server has no Komugi files.
    await openSite('/computer');
    await settle();
    expect(find('.ligungi-computer__form p[role="status"]').textContent).toBe(
      "Komugi's network is not installed on this server, so only the built-in levels can play.",
    );
    // Its maker is named beside it, with no link.
    expect(find('label[for="ai-opponent-komugi"] .ligungi-choice__byline').textContent).toBe('by chessai');
    expect(findAll('label[for="ai-opponent-komugi"] a')).toHaveLength(0);
  });

  it('does not ask the server when the browser cannot run Komugi, and says why', async () => {
    vi.spyOn(WebAssembly, 'validate').mockReturnValue(false);
    const fetched = vi.spyOn(globalThis, 'fetch');
    await openSite('/computer');
    await settle();
    expect(find('.ligungi-computer__form p[role="status"]').textContent).toBe(
      'This device cannot run Komugi: its processor, or this browser, lacks the instructions Komugi computes with (WebAssembly SIMD). Older processors do not have them. The built-in levels can still play.',
    );
    expect(fetched.mock.calls.some(([url]) => String(url).includes('/komugi/'))).toBe(false);
  });
});
