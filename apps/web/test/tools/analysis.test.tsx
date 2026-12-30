// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, toFen, type Position } from '@ligungi/engine';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle, submit, type } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { failure } = await import('../support/server.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);

/** The first `count` moves of a draft: each side's Marshal, then other pieces, by the first legal drop. */
const draftLine = (start: Position, count: number): string[] => {
  const line: string[] = [];
  let position = start;
  for (let i = 0; i < count; i++) {
    const legal = legalMoves(position).filter((move) => move.kind !== 'done');
    const move = legal.find((candidate) => candidate.kind === 'drop' && candidate.role === 'marshal') ?? legal[0]!;
    line.push(moveToString(move));
    position = applyMove(position, move);
  }
  return line;
};

const control = (title: string) => find<HTMLButtonElement>(`.analyse-controls button[title="${title}"]`);
const fen = () => find<HTMLInputElement>('.ligungi-fen input').value;
const played = () => findAll('.tview2 move');
const active = () => played().findIndex((move) => move.classList.contains('active'));
const press = async (key: string) => {
  await act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key }));
  });
  await settle();
};

describe('the analysis board', () => {
  const START = initialPosition('advanced');
  const LINE = draftLine(START, 3);

  it('plays moves for both sides and walks through them with the buttons and the arrow keys', async () => {
    await openSite('/analysis');
    expect(pageText()).toContain('Make a move on the board.');
    expect(board.movable).toBe('both');
    for (const move of LINE) await playOnBoard(move);
    expect(played()).toHaveLength(3);
    expect(active()).toBe(2);

    await click(control('First'));
    expect(active()).toBe(-1);
    expect(fen()).toBe(toFen(START));
    await click(control('Next'));
    expect(active()).toBe(0);
    await click(control('Last'));
    expect(active()).toBe(2);
    await click(control('Previous'));
    expect(active()).toBe(1);

    await press('Home');
    expect(active()).toBe(-1);
    await press('ArrowRight');
    await press('ArrowRight');
    expect(active()).toBe(1);
    await press('End');
    expect(active()).toBe(2);
    await press('ArrowLeft');
    expect(active()).toBe(1);
    await click(played()[0]);
    expect(active()).toBe(0);
  });

  it('says a check in words when the pieces are invisible', async () => {
    const fen = encodeURIComponent('m8/4g4/9/9/9/9/9/9/4M4 w - advanced p w');
    await openSite(`/analysis?fen=${fen}`);
    expect(document.querySelector('.ligungi-in-check')).toBeNull();
    await act(() => updatePrefs({ pieceVisibility: 'invisible' }));
    expect(find('.ligungi-analysis__meta .ligungi-in-check').textContent).toBe('In check');
  });

  it('takes back the last move, and turns the board', async () => {
    await openSite('/analysis');
    for (const move of LINE) await playOnBoard(move);
    await click(control('Take back'));
    expect(played()).toHaveLength(2);
    expect(board.orientation).toBe('white');
    await click(control('Flip board'));
    expect(board.orientation).toBe('black');
  });

  it('opens a game of the site from the address, from the side of the player who played it', async () => {
    server.get(
      '/api/games/:id',
      gameView({ id: 'game0001', mode: 'advanced', moves: LINE, status: 'ended', outcome: { winner: 'black', reason: 'resign' }, you: 'black' }),
    );
    await openSite('/analysis?game=game0001', { account: ALICE });
    expect(played()).toHaveLength(3);
    expect(find('.ligungi-analysis__meta').textContent).toContain('Game game0001. New moves create a local variation.');
    expect(find('.ligungi-analysis__meta a').getAttribute('href')).toBe('/game0001');
    expect(board.orientation).toBe('black');
  });

  it('keeps the side of the board that led to it, also over the one the player had', async () => {
    const fen = encodeURIComponent(toFen(initialPosition('beginner')));
    await openSite(`/analysis?fen=${fen}&color=black`);
    expect(board.orientation).toBe('black');
    await resetSite();
    server.get('/api/games/:id', gameView({ id: 'game0001', status: 'ended', outcome: { winner: 'black', reason: 'resign' }, you: 'black' }));
    await openSite('/analysis?game=game0001&color=white', { account: ALICE });
    expect(board.orientation).toBe('white');
  });

  it('says why a game or a position from the address could not open', async () => {
    server.get('/api/games/:id', failure(404, 'gameNotFound', 'Game not found'));
    await openSite('/analysis?game=nogame01');
    expect(find('.ligungi-error').textContent).toBe('Game not found.');

    await openSite('/analysis?fen=nonsense');
    expect(find('.ligungi-error').textContent).toBe('Invalid FEN. Check the pasted text.');
  });

  it('asks the server for no game when the address names none', async () => {
    await openSite('/analysis?game=../me');
    expect(pageText()).toContain('Game not found');
    expect(server.calls.filter((call) => call.path !== '/api/me' && call.path.includes('game'))).toEqual([]);
    expect(server.callsTo('/api/games/../me')).toHaveLength(0);
  });

  it('leaves the arrows to the browser with a modifier', async () => {
    await openSite(`/analysis?mode=beginner&moves=d1d2,f9f8`);
    const active = () => findAll('.tview2 move').findIndex((move) => move.classList.contains('active'));
    const press = async (init: KeyboardEventInit) => {
      await act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', ...init })));
      await settle();
    };
    await press({ altKey: true });
    await press({ metaKey: true });
    expect(active()).toBe(1);
    await press({});
    expect(active()).toBe(0);
  });

  it('replays the moves of a game against the computer, as its link sends them', async () => {
    const start = initialPosition('beginner', 'black');
    const line = [...legalMoves(start)].slice(0, 1).map(moveToString);
    await openSite(`/analysis?mode=beginner&first=black&moves=${line.join(',')}`);
    expect(played()).toHaveLength(1);
    expect(find('.ligungi-analysis__meta .ligungi-game-info__setup').textContent).toContain('Beginner');
  });

  it('loads a pasted position, and starts a new one in the mode picked', async () => {
    const position = toFen(initialPosition('beginner'));
    await openSite('/analysis');
    const input = find<HTMLInputElement>('.ligungi-tools form input');
    await type(input, 'nonsense');
    await submit(find('.ligungi-tools form'));
    expect(find('.ligungi-error').textContent).toBe('Invalid FEN. Check the pasted text.');
    await type(input, position);
    await submit(find('.ligungi-tools form'));
    expect(fen()).toBe(position);
    expect(document.querySelector('.ligungi-error')).toBeNull();
    expect(find<HTMLAnchorElement>('.ligungi-tools a').getAttribute('href')).toBe(`/computer?fen=${encodeURIComponent(position)}`);

    const mode = find<HTMLSelectElement>('.ligungi-tools select');
    await act(() => {
      mode.value = 'intro';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    await click(findAll('.ligungi-tools button').find((element) => element.textContent === 'New position'));
    expect(fen()).toBe(toFen(initialPosition('intro')));
  });

  it('declares the draft done once the Marshal is placed', async () => {
    await openSite('/analysis');
    expect(document.querySelector('.ligungi-done')).toBeNull();
    for (const move of draftLine(START, 2)) await playOnBoard(move);
    // Right under the move list, as in the games.
    await click(find('.analyse__tools .ligungi-done'));
    expect(played()).toHaveLength(3);
    expect(played().at(-1)?.textContent).toBe('Done');
  });
});
