// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, parseFen, toFen, type Move, type Position } from '@ligungi/engine';
import axe from 'axe-core';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisInput, AnalysisResult, KomugiEvaluation } from '../../src/komugi/analyst.ts';
import type { KomugiAssetsLookup, KomugiPlayerOptions, KomugiUnsupported } from '../../src/komugi/client.ts';

vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

/** Komugi as the test plays it: what it was asked, and the answers the test gives. */
const komugi = vi.hoisted(() => ({
  unsupported: null as KomugiUnsupported | null,
  assets: null as unknown as KomugiAssetsLookup,
  lookups: 0,
  asked: [] as { input: AnalysisInput; ceiling: number; update: (evaluation: KomugiEvaluation) => void; settle: (result: AnalysisResult) => void }[],
  load: null as KomugiPlayerOptions['onLoad'] | null,
  stops: 0,
  retries: 0,
  disposed: 0,
}));
vi.mock('../../src/komugi/client.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  komugiUnsupported: () => komugi.unsupported,
  findKomugiAssets: () => (komugi.lookups++, Promise.resolve(komugi.assets)),
}));
vi.mock('../../src/komugi/analyst.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  KomugiAnalyst: class {
    constructor({ onLoad }: KomugiPlayerOptions) {
      komugi.load = onLoad ?? null;
    }
    analyse = (input: AnalysisInput, ceiling: number, update: (evaluation: KomugiEvaluation) => void) =>
      new Promise<AnalysisResult>((settle) => komugi.asked.push({ input, ceiling, update, settle }));
    stop = () => void komugi.stops++;
    retry = () => void komugi.retries++;
    dispose = () => void komugi.disposed++;
  },
}));

const { PUZZLES } = await import('@ligungi/content/puzzles');
const { findMate } = await import('../../src/pages/analysis/mateSearch.ts');
const { board } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle, workers } = await import('../support/site.tsx');
const { ALICE, gameSummary, me } = await import('../support/fixtures.ts');
const { failure } = await import('../support/server.ts');
const { rememberedPlaying, rememberPlaying } = await import('../../src/game/playing.ts');
const { prefs, updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(async () => {
  Object.assign(komugi, { unsupported: null, assets: { ortAssets: {}, cardUrl: '' }, lookups: 0, asked: [], stops: 0, retries: 0, disposed: 0 });
  await resetSite();
});

/** The first `count` moves of an Advanced game: both Marshals, then the first legal drops. */
const LINE = (() => {
  const line: Move[] = [];
  let position: Position = initialPosition('advanced');
  for (let i = 0; i < 6; i++) {
    const legal = legalMoves(position).filter((move) => move.kind === 'drop');
    const move = legal.find((drop) => drop.role === 'marshal') ?? legal[i * 7]!;
    line.push(move);
    position = applyMove(position, move);
  }
  return line;
})();
const after = (count: number) => LINE.slice(0, count).reduce<Position>(applyMove, initialPosition('advanced'));
const address = (count: number) => `/analysis?mode=advanced&first=white&moves=${LINE.slice(0, count).map(moveToString).join(',')}`;

const wait = async (ms = 260) => {
  await act(() => new Promise((resolve) => setTimeout(resolve, ms)));
  await settle();
};
const toggle = () => find<HTMLInputElement>('#analysis-evaluation');
const panel = () => find('.ligungi-eval');
const asked = () => komugi.asked.at(-1)!;
const button = (label: string) =>
  findAll<HTMLButtonElement>('.ligungi-eval button').find((b) => b.textContent === label || b.getAttribute('aria-label') === label);
const say = async (evaluation: Partial<KomugiEvaluation>, result?: AnalysisResult) => {
  const chances = { white: 0.5, draw: 0.2, black: 0.3 };
  await act(() => asked().update({ chances, value: chances, playouts: 100, line: [], best: [], ...evaluation }));
  if (result) await act(() => asked().settle(result));
  await settle();
};
/** Opens the analysis at `count` moves with the evaluation on. */
const open = async (count = 4, playing: Parameters<typeof me>[1] = {}) => {
  server.get('/api/me', me(ALICE, playing));
  updatePrefs({ evaluation: true });
  await openSite(address(count), { account: null });
  await wait();
};

describe("Komugi's evaluation on the analysis board", () => {
  it('is off until asked for, and then downloads and searches nothing', async () => {
    await openSite(address(4));
    await wait();
    expect(toggle().checked).toBe(false);
    expect(panel().textContent).toContain('downloads about 20 MB the first time');
    expect([komugi.lookups, komugi.asked.length]).toEqual([0, 0]);
    expect(document.querySelector('.eval-gauge')).toBeNull();

    await click(toggle());
    await wait();
    expect(prefs.get().evaluation).toBe(true);
    expect(komugi.asked).toHaveLength(1);
    expect(asked().ceiling).toBe(1600);
    expect(toFen(asked().input.position)).toBe(toFen(after(4)));
    expect(asked().input.moves.map(moveToString)).toEqual(LINE.slice(0, 4).map(moveToString));

    await click(toggle());
    expect(komugi.disposed).toBe(1);
    expect(document.querySelector('.eval-gauge')).toBeNull();
  });

  it("shows White's expected score, the line and the best moves, with the first one on the board", async () => {
    await open();
    const line = LINE.slice(4, 6);
    const other = legalMoves(after(4)).find((move) => move.kind === 'drop' && moveToString(move) !== moveToString(line[0]!))!;
    await say({
      line,
      best: [
        { moves: [line[0]!], chances: { white: 0.5, draw: 0.2, black: 0.3 } },
        { moves: [other], chances: null },
      ],
    });
    expect(find('.ligungi-eval__score').textContent).toBe('60% White');
    expect(find('.ligungi-eval__info').textContent).toBe('wins 50% · draws 20% · loses 30%');
    expect(find('.eval-gauge').getAttribute('style')).toContain('40%');
    const rows = findAll('.ligungi-eval .pv');
    expect(rows.map((row) => row.querySelectorAll('button').length)).toEqual([2, 1]);
    expect(rows.map((row) => row.querySelector('strong')!.textContent)).toEqual(['60%', '']);
    const [drop] = line;
    expect(board.shapes).toEqual([{ kind: 'square', square: (drop as Extract<Move, { kind: 'drop' }>).to, color: 'blue' }]);
    const { violations } = await axe.run(panel(), { rules: { 'color-contrast': { enabled: false } } });
    expect(violations).toEqual([]);

    // Its line can be played from the panel.
    await click(rows[0]!.querySelectorAll('button')[1]);
    expect(findAll('.tview2 move')).toHaveLength(6);
  });

  it('steps through the moves the game already has instead of cutting it', async () => {
    await open(6);
    await click(findAll('.tview2 move')[1]);
    await wait();
    await say({ line: LINE.slice(2, 4) });
    await click(findAll('.ligungi-eval .pv button')[1]);
    expect(findAll('.tview2 move')).toHaveLength(6);
    expect(findAll('.tview2 move').findIndex((move) => move.classList.contains('active'))).toBe(3);
  });

  it('waits to be asked for at a puzzle, even when the player keeps it on', async () => {
    updatePrefs({ evaluation: true });
    const puzzle = `/analysis?fen=${encodeURIComponent(toFen(after(4)))}`;
    await openSite(`${puzzle}&evaluation=off`);
    await wait();
    expect(toggle().checked).toBe(false);
    expect([komugi.lookups, komugi.asked.length]).toEqual([0, 0]);
    await click(toggle());
    await wait();
    expect(toggle().checked).toBe(true);
    expect(komugi.asked).toHaveLength(1);

    // Elsewhere the choice stands; the next puzzle asks again; turning it off there turns it off for good.
    await openSite(address(2));
    await wait();
    expect(toggle().checked).toBe(true);
    await openSite(`/analysis?fen=${encodeURIComponent(toFen(after(5)))}&evaluation=off`);
    await wait();
    expect(toggle().checked).toBe(false);
    await click(toggle());
    await click(toggle());
    expect(prefs.get().evaluation).toBe(false);
  });

  it('plays a line after an address that ends in a move that cannot be played', async () => {
    updatePrefs({ evaluation: true });
    await openSite(`${address(4)},${moveToString(LINE[0]!)}`);
    await wait();
    expect(findAll('.tview2 move')).toHaveLength(4);
    await say({ line: LINE.slice(4, 6) });
    await click(findAll('.ligungi-eval .pv button')[1]);
    expect(findAll('.tview2 move')).toHaveLength(6);
  });

  it('keeps what it found at each position, and looks deeper when asked', async () => {
    await open(4);
    expect(button('Look deeper')).toBeUndefined();
    await say({ playouts: 1600 }, 'done');
    await click(find('.analyse-controls button[title="Previous"]'));
    expect(find('.eval-gauge').classList.contains('empty')).toBe(true);
    await wait();
    expect(komugi.asked).toHaveLength(2);
    expect(toFen(asked().input.position)).toBe(toFen(after(3)));
    await click(find('.analyse-controls button[title="Next"]'));
    await wait();
    // Known already: no new search.
    expect(komugi.asked).toHaveLength(2);
    expect(find('.ligungi-eval__score').textContent).toBe('60% White');

    await click(button('Look deeper'));
    await wait();
    expect(asked().ceiling).toBe(6400);
    // The new search starts over: what it says is worth less until it catches up.
    await say({ playouts: 200, chances: { white: 0, draw: 0, black: 1 } });
    expect(find('.ligungi-eval__score').textContent).toBe('60% White');
    await say({ playouts: 1700, chances: { white: 0.7, draw: 0, black: 0.3 } });
    expect(find('.ligungi-eval__score').textContent).toBe('70% White');
  });

  it('starts no search at positions only passed by', async () => {
    await open(6);
    const before = komugi.asked.length;
    for (let i = 0; i < 3; i++) await act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })));
    await wait();
    expect(komugi.asked).toHaveLength(before + 1);
    expect(toFen(asked().input.position)).toBe(toFen(after(3)));
  });

  it("shows the network's download as the game against Komugi does", async () => {
    await open();
    await act(() => komugi.load?.({ stage: 'model', loaded: 3_300_000, total: 4_700_000 }));
    expect(find('.ligungi-eval [role="status"]').textContent).toContain("Downloading Komugi's network: 70%");
    expect(parseInt(find('.ligungi-eval .ligungi-side__bar span').style.width)).toBe(70);
    await act(() => komugi.load?.({ stage: 'engine' }));
    expect(panel().textContent).toContain("Starting Komugi's engine");
    expect(document.querySelector('.ligungi-eval .ligungi-side__bar')).toBeNull();
    await act(() => komugi.load?.({ stage: 'ready' }));
    expect(document.querySelector('.ligungi-eval [role="status"]')).toBeNull();
  });

  it('says why it failed and tries again', async () => {
    await open();
    await act(() => asked().settle({ code: 'model-fetch', message: 'gone' }));
    await settle();
    expect(find('.ligungi-eval [role="alert"]').textContent).toContain('Komugi could not evaluate this position. Its network could not be loaded.');
    const lookups = komugi.lookups;
    await click(button('Try again'));
    await wait();
    expect(komugi.lookups).toBe(lookups + 1);
    expect(komugi.asked).toHaveLength(2);
  });

  it('is off during a game with a clock, rated or casual, and on the lines of a correspondence one', async () => {
    const live = gameSummary({ rated: false, status: 'started', mode: 'advanced', fen: toFen(initialPosition('beginner')), daysPerMove: null });
    await open(4, { playing: [live] });
    expect(pageText()).toContain('You have a game in progress against another player, so the evaluation is off until it ends.');
    expect(komugi.asked).toHaveLength(0);
    expect(board.shapes).toEqual([]);

    await resetSite();
    const days = gameSummary({ rated: true, status: 'started', mode: 'advanced', fen: toFen(after(4)), timeControl: null, daysPerMove: 3 });
    await open(5, { playing: [days] });
    // One move past where the game stands is still that game.
    expect(pageText()).toContain('This line goes through one of your games in progress, or close to where it stands');
    expect(komugi.asked).toHaveLength(0);
    for (let i = 0; i < 2; i++) await click(find('.analyse-controls button[title="Previous"]'));
    await wait();
    expect(toFen(asked().input.position)).toBe(toFen(after(3)));

    await resetSite();
    await open(4, { playing: [{ ...live, status: 'ended' }] });
    expect(komugi.asked.length).toBeGreaterThan(1);
  });

  it('keeps off a correspondence game when the server cannot be reached, from what the browser remembers', async () => {
    const days = gameSummary({ status: 'started', mode: 'advanced', fen: toFen(after(4)), timeControl: null, daysPerMove: 3 });
    rememberPlaying([days]);
    server.get('/api/me', failure(503, 'unavailable'));
    updatePrefs({ evaluation: true });
    await openSite(address(5));
    await wait();
    expect(pageText()).toContain('This line goes through one of your games in progress, or close to where it stands');
    expect(komugi.asked).toHaveLength(0);
    // Back online, the server's word replaces it.
    rememberPlaying([]);
    expect(rememberedPlaying()).toEqual([]);
  });

  it('remembers no game with a clock, none that ended and nothing it cannot read', () => {
    const fen = toFen(after(4));
    const days = { status: 'started', timeControl: null, fen } as const;
    rememberPlaying([days, { ...days, status: 'ended' }, { ...days, timeControl: { initial: 600, increment: 5 } }]);
    expect(rememberedPlaying()).toEqual([days]);
    localStorage.setItem('ligungi.playing', '{"not":"a list"}');
    expect(rememberedPlaying()).toEqual([]);
    localStorage.setItem('ligungi.playing', 'not json');
    expect(rememberedPlaying()).toEqual([]);
  });

  it('says why it cannot judge: the mode, the browser, or a server without it', async () => {
    updatePrefs({ evaluation: true });
    await openSite('/analysis?mode=beginner&first=white&moves=');
    await wait();
    expect(toggle().disabled).toBe(true);
    expect(panel().textContent).toContain('Komugi evaluates only Advanced');
    expect(komugi.asked).toHaveLength(0);

    await resetSite();
    komugi.unsupported = 'simd';
    await open();
    expect(panel().textContent).toContain('This device cannot run Komugi');

    await resetSite();
    Object.assign(komugi, { unsupported: null, assets: 'unreachable' });
    await open();
    expect(panel().textContent).toContain('it did not answer');
    komugi.assets = { ortAssets: {}, cardUrl: '' } as unknown as KomugiAssetsLookup;
    await click(button('Check again'));
    await wait();
    expect(komugi.asked).toHaveLength(1);
  });

  it('looks for a mate once at each position, and at none only passed by', async () => {
    const puzzle = PUZZLES.find((one) => one.kind !== 'defense' && one.kind !== 'material' && parseFen(one.fen).mode === 'advanced')!;
    updatePrefs({ evaluation: true });
    await openSite(`/analysis?fen=${encodeURIComponent(puzzle.fen)}&moves=${puzzle.line[0]}`);
    await wait();
    const searches = () => workers.started.filter((url) => url.includes('mateSearch')).length;
    const step = (key: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key })));
    const before = searches();
    await step('ArrowLeft');
    await step('ArrowRight');
    await step('ArrowLeft');
    await wait();
    expect(searches()).toBe(before + 1);
    await vi.waitFor(async () => {
      await settle(1);
      expect(find('.ligungi-eval__score').textContent).toMatch(/mate/i);
    });
    await step('ArrowRight');
    await wait();
    await step('ArrowLeft');
    await wait();
    expect(searches()).toBe(before + 1);
    expect(find('.ligungi-eval__score').textContent).toMatch(/mate/i);
  });

  it('shows a proven mate instead of an opinion, and the result once the game is over', async () => {
    const puzzle = PUZZLES.find((candidate) => candidate.kind === 'mate' && candidate.line.length === 1 && parseFen(candidate.fen).mode === 'advanced')!;
    const position = parseFen(puzzle.fen);
    server.get('/api/me', me(null));
    updatePrefs({ evaluation: true });
    await openSite(`/analysis?fen=${encodeURIComponent(puzzle.fen)}`);
    await wait();
    expect(find('.ligungi-eval__score').textContent).toBe(`${position.turn === 'white' ? 'White' : 'Black'} mates in 1`);
    expect(find('.eval-gauge').getAttribute('style')).toContain(position.turn === 'white' ? ' 0%' : '100%');
    expect(komugi.stops).toBeGreaterThanOrEqual(komugi.asked.length);
    const asks = komugi.asked.length;
    await click(find('.ligungi-eval .pv button'));
    await wait();
    expect(find('.ligungi-analysis__meta').textContent).toContain('wins by checkmate');
    expect(find('.eval-gauge').getAttribute('style')).toContain(position.turn === 'white' ? ' 0%' : '100%');
    expect(komugi.asked).toHaveLength(asks);
  });
});

describe('the mate search', () => {
  it('finds the shortest mate, with the longest defense in between', () => {
    const mates = PUZZLES.filter((puzzle) => puzzle.kind === 'mate' && parseFen(puzzle.fen).mode === 'advanced' && !puzzle.wins);
    for (const length of [1, 3]) {
      const puzzle = mates.find((candidate) => candidate.line.length === length)!;
      const position = parseFen(puzzle.fen);
      const mate = findMate(position)!;
      expect(mate.moves).toBe((length + 1) / 2);
      expect(mate.line).toHaveLength(length);
      expect(legalMoves(mate.line.reduce<Position>(applyMove, position))).toEqual([]);
    }
  });

  it('finds nothing in the draft or where there is no mate', () => {
    expect(findMate(initialPosition('advanced'))).toBeNull();
    const puzzle = PUZZLES.find((candidate) => candidate.kind === 'material' && parseFen(candidate.fen).mode === 'advanced')!;
    expect(findMate(parseFen(puzzle.fen))).toBeNull();
  });
});
