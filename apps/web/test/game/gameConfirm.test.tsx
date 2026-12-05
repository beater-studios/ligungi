// @vitest-environment jsdom
import { parseMove, type Move } from '@ligungi/engine';
import type { GameView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';

/**
 * The board refuses presses a script makes (fair play), and every event in jsdom is one, so these tests put a stand-in
 * in its place that hands the page the move the player would have made on it.
 */
const board = vi.hoisted(() => ({ onMove: null as ((move: Move) => void) | null, movable: null as string | null }));
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/components/BoardView.tsx')>();
  const { h } = await import('preact');
  return {
    ...actual,
    BoardView: (props: { onMove?: (move: Move) => void; movableColor?: string | null }) => {
      board.onMove = props.onMove ?? null;
      board.movable = props.movableColor ?? null;
      return h('div', { class: 'test-board' });
    },
  };
});

const { click, find, openSite, resetSite, server } = await import('../support/site.tsx');
const { settle } = await import('../support/site.tsx');
const { ALICE, gameView } = await import('../support/fixtures.ts');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);

const playOnBoard = async (text: string) => {
  const move = parseMove(text);
  if (!move || !board.onMove) throw new Error('The board takes no move now');
  await act(() => board.onMove!(move));
  await settle();
};

const correspondence = (overrides: Partial<GameView> = {}) =>
  gameView({ mode: 'beginner', rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 2 * 86_400_000, canAbort: false, ...overrides });

describe('confirming a move made on the board', () => {
  it('waits for Confirm in a correspondence game, and Cancel sends nothing', async () => {
    server.get('/api/games/:id', correspondence());
    await openSite('/abcd1234', { account: ALICE });

    await playOnBoard('d1d2');
    expect(find('.ligungi-confirm-move').textContent).toContain('Confirm the move?');
    expect(board.movable).toBeNull();
    expect(server.sent('move')).toEqual([]);
    await click(find('.ligungi-confirm-move button.no'));
    expect(document.querySelector('.ligungi-confirm-move')).toBeNull();
    expect(server.sent('move')).toEqual([]);

    await playOnBoard('d1d2');
    await click(find('.ligungi-confirm-move button.yes'));
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('takes Enter to confirm and Escape to cancel', async () => {
    server.get('/api/games/:id', correspondence());
    await openSite('/abcd1234', { account: ALICE });
    await playOnBoard('d1d2');
    await act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle();
    expect(document.querySelector('.ligungi-confirm-move')).toBeNull();
    await playOnBoard('d1d2');
    await act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('sends at once in a live game, unless the player asks to confirm every move', async () => {
    server.get('/api/games/:id', gameView({ mode: 'beginner', canAbort: false }));
    await openSite('/abcd1234', { account: ALICE });
    await playOnBoard('d1d2');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);

    updatePrefs({ confirmMove: 'always' });
    await settle();
    await playOnBoard('d1d2');
    expect(find('.ligungi-confirm-move')).toBeTruthy();
    expect(server.sent('move')).toHaveLength(1);
  });
});
