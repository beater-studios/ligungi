// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, parseFen, toFen, type Mode, type Move, type Position } from '@ligungi/engine';
import { SWISS, type EngineRest } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

/** Komugi as the test plays it: its first legal move, and the players the page made. */
const komugi = vi.hoisted(() => ({ made: 0, disposed: 0, turns: 0, resets: 0, answer: true }));
vi.mock('../../src/komugi/client.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  komugiUnsupported: () => null,
  findKomugiAssets: () => Promise.resolve({ ortAssets: {}, cardUrl: '' }),
  KomugiPlayer: class {
    constructor() {
      komugi.made++;
    }
    turn = ({ position }: { position: Position }) => {
      komugi.turns++;
      return komugi.answer ? Promise.resolve({ ok: true, moves: [legalMoves(position)[0] as Move] }) : new Promise(() => undefined);
    };
    dispose = () => void komugi.disposed++;
    setHidden = () => undefined;
    prepare = () => undefined;
    reset = () => void komugi.resets++;
    endGame = () => undefined;
    retry = () => undefined;
  },
}));

const { playOnBoard } = await import('../support/board.ts');
const { click, computer, find, findAll, openSite, pageText, resetSite, server, settle } = await import('../support/site.tsx');
const { updatePrefs } = await import('../../src/prefs/prefs.ts');
const { offlineRest } = await import('../../src/game/engineRest.ts');

const STARTS_AT = Date.UTC(2026, 11, 19, 18);
const SOON: EngineRest = { stage: 'soon', kind: 'arena', id: 'arena001', startsAt: STARTS_AT };
const ON: EngineRest = { ...SOON, stage: 'on' };

const tell = async (rest: EngineRest | null) => {
  await act(async () => server.push({ t: 'engineRest', rest }));
  await settle();
};
const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);
const choose = (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label)));
const think = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 520));
  });
  await settle();
};
const played = () => findAll('.rmoves z7yx:not(.empty)').length;
const first = (position: Position) => moveToString(legalMoves(position)[0]!);
/** The first legal move after `plies` first legal moves: both sides always play it here. */
const nth = (mode: Mode, plies: number): string => {
  let position = initialPosition(mode);
  for (let i = 0; i < plies; i++) position = applyMove(position, legalMoves(position)[0]!);
  return first(position);
};
const SETUP = toFen(initialPosition('beginner'));

beforeEach(async () => {
  Object.assign(komugi, { made: 0, disposed: 0, turns: 0, resets: 0, answer: true });
  await resetSite();
});

/** A game against Komugi, after the player's first move. */
const startKomugi = async () => {
  await openSite('/computer');
  await settle(10);
  await choose('ai-mode', 'Advanced');
  await choose('ai-opponent', 'Komugi');
  await click(button('Start'));
  await playOnBoard(first(initialPosition('advanced')));
};

describe('the computer during an Arena', () => {
  it('offers no new game against Komugi from 10 minutes before, and a normal one all along', async () => {
    await openSite('/computer');
    await settle(10);
    await choose('ai-mode', 'Advanced');
    const option = () => find<HTMLInputElement>('#ai-opponent-komugi');
    expect(option().disabled).toBe(false);
    await tell(SOON);
    expect(option().disabled).toBe(true);
    expect(pageText()).toContain('Komugi rests while a tournament is played');
    await tell(ON);
    computer.answer = ({ fen }) => first(parseFen(fen));
    await click(button('Start'));
    await playOnBoard(first(initialPosition('advanced')));
    await think();
    expect(played()).toBe(2);
    expect(pageText()).not.toContain('Game paused');
  });

  it('warns a game against Komugi, pauses it when the Arena starts and goes on once it is over', async () => {
    await startKomugi();
    await think();
    expect(played()).toBe(2);
    await tell(SOON);
    expect(find('.suggestion').textContent).toContain('If this game is not over by then, it pauses');
    expect(find('.suggestion a').getAttribute('href')).toBe('/arena/arena001');
    // Still played until then.
    komugi.answer = false;
    await playOnBoard(nth('advanced', 2));
    expect(komugi.turns).toBe(2);
    await tell(ON);
    expect(komugi.disposed).toBe(1);
    expect(pageText()).toContain('Game paused: a tournament is being played');
    expect(find<HTMLButtonElement>('button[title="Take back"]').disabled).toBe(true);
    await think();
    expect(played()).toBe(3);

    komugi.answer = true;
    await tell(null);
    await settle(10);
    await think();
    expect(komugi.made).toBe(2);
    expect(played()).toBe(4);
    expect(pageText()).not.toContain('Game paused');
  });

  it('does not play from a set-up position, nor go on with such a game', async () => {
    computer.answer = ({ fen }) => first(parseFen(fen));
    await openSite(`/computer?fen=${encodeURIComponent(SETUP)}`);
    await settle(10);
    await click(button('Start'));
    await playOnBoard(first(initialPosition('beginner')));
    await think();
    expect(played()).toBe(2);
    await tell(ON);
    expect(pageText()).toContain('Game paused');
    await click(button('New game'));
    expect(button('Start')!.disabled).toBe(true);
    expect(button('Go on')!.disabled).toBe(true);
    expect(pageText()).toContain('The computer does not play from set-up positions while a tournament is played');
    await tell(null);
    expect(button('Start')!.disabled).toBe(false);
    await click(button('Go on'));
    expect(played()).toBe(2);
  });

  it('gives no evaluation while one is played', async () => {
    updatePrefs({ evaluation: true });
    await openSite('/analysis?mode=advanced&first=white&moves=');
    await settle(10);
    await tell(SOON);
    expect(pageText()).not.toContain('the evaluation comes back once');
    await tell(ON);
    expect(find('.ligungi-eval__note').textContent).toContain(
      'Komugi rests while a tournament is played: the evaluation comes back once its last game is over.',
    );
    expect(find('.ligungi-eval__note a').getAttribute('href')).toBe('/arena/arena001');
    await tell({ stage: 'on', kind: 'swiss', id: 'swiss001', startsAt: STARTS_AT });
    expect(find('.ligungi-eval__note a').getAttribute('href')).toBe('/swiss/swiss001');
    expect(find('.ligungi-eval__note a').textContent).toBe('See the Swiss');
    await tell(null);
    expect(document.querySelector('.ligungi-eval__note')?.textContent ?? '').not.toContain('tournament');
  });
});

describe('an unfinished game against the computer', () => {
  it('is kept when the page closes, goes on where it was, and can be discarded', async () => {
    computer.answer = ({ fen }) => first(parseFen(fen));
    await openSite('/computer');
    await choose('ai-level', 'Careful');
    await click(button('Start'));
    await playOnBoard(first(initialPosition('beginner')));
    await think();
    await openSite('/about');
    await openSite('/computer');
    expect(find('.ligungi-computer__kept').textContent).toContain('Computer · level 3 · Beginner · 2 moves');
    await click(button('Go on'));
    expect(played()).toBe(2);
    expect(find('.ligungi-game-info__setup').textContent).toContain('level 3');
    await click(button('New game'));
    await click(button('Discard'));
    expect(document.querySelector('.ligungi-computer__kept')).toBeNull();
    await openSite('/about');
    await openSite('/computer');
    expect(document.querySelector('.ligungi-computer__kept')).toBeNull();
  });

  it('starts Komugi afresh when a game against it goes on without leaving the page', async () => {
    await startKomugi();
    await think();
    expect(komugi.resets).toBe(1);
    await click(button('New game'));
    await click(button('Go on'));
    expect(komugi.resets).toBe(2);
    await playOnBoard(nth('advanced', 2));
    await think();
    expect(played()).toBe(4);
    expect(komugi.made).toBe(1);
  });

  it('is ignored when what the browser kept cannot be read', async () => {
    for (const bad of ['{', '{}', JSON.stringify({ fen: 'nonsense', mode: 'beginner' }), JSON.stringify({ fen: null, mode: 'beginner', moves: ['zz'] })]) {
      localStorage.setItem('ligungi.computerGame', bad);
      await openSite('/about');
      await openSite('/computer');
      expect(document.querySelector('.ligungi-computer__kept')).toBeNull();
    }
  });
});

describe('the rest without a connection', () => {
  const HOUR = 3_600_000;
  const UNTOLD = { rest: null, at: 0 };

  it('follows the weekly schedule, from 10 minutes before the Arena until it can only be over', () => {
    expect(offlineRest(STARTS_AT - 11 * 60_000, UNTOLD)).toBeNull();
    expect(offlineRest(STARTS_AT - 9 * 60_000, UNTOLD)).toEqual({ stage: 'soon', kind: 'arena', id: null, startsAt: STARTS_AT });
    expect(offlineRest(STARTS_AT, UNTOLD)).toEqual({ stage: 'on', kind: 'arena', id: null, startsAt: STARTS_AT });
    // 3 hours of play and up to 90 minutes for the games still running at the end.
    expect(offlineRest(STARTS_AT + 4.4 * HOUR, UNTOLD)?.stage).toBe('on');
    expect(offlineRest(STARTS_AT + 4.5 * HOUR, UNTOLD)).toBeNull();
  });

  it('follows the Swiss schedule too, every Sunday, the day after the Arena', () => {
    const swiss = SWISS.firstStart;
    expect(swiss).toBe(Date.UTC(2027, 0, 10, 18));
    expect(offlineRest(swiss - 11 * 60_000, UNTOLD)).toBeNull();
    expect(offlineRest(swiss - 9 * 60_000, UNTOLD)).toEqual({ stage: 'soon', kind: 'swiss', id: null, startsAt: swiss });
    expect(offlineRest(swiss + HOUR, UNTOLD)).toEqual({ stage: 'on', kind: 'swiss', id: null, startsAt: swiss });
    // 4 rounds of 15+10 and the breaks.
    expect(offlineRest(swiss + 5.4 * HOUR, UNTOLD)?.stage).toBe('on');
    expect(offlineRest(swiss + SWISS.lastsMinutes * 60_000, UNTOLD)).toBeNull();
    // The next Sunday's, and the Arena of the Saturday in between.
    const week = 7 * 24 * HOUR;
    expect(offlineRest(swiss + week + HOUR, UNTOLD)).toEqual({ stage: 'on', kind: 'swiss', id: null, startsAt: swiss + week });
    expect(offlineRest(swiss + week - 23 * HOUR, UNTOLD)).toEqual({ stage: 'on', kind: 'arena', id: null, startsAt: swiss + week - 24 * HOUR });
    // The Swiss the server told of keeps its id.
    const told: EngineRest = { stage: 'soon', kind: 'swiss', id: 'swiss001', startsAt: swiss };
    expect(offlineRest(swiss + HOUR, { rest: told, at: swiss - 60_000 })).toEqual({ ...told, stage: 'on' });
    expect(offlineRest(swiss + 2 * HOUR, { rest: null, at: swiss + HOUR })).toBeNull();
  });

  it('goes by the last word of the server: the Arena it told of, or that it is over', () => {
    expect(offlineRest(STARTS_AT + HOUR, { rest: SOON, at: STARTS_AT - 60_000 })).toEqual(ON);
    expect(offlineRest(STARTS_AT + 3.5 * HOUR, { rest: null, at: STARTS_AT + 3.2 * HOUR })).toBeNull();
    // Told before the Arena that nothing rests: that says nothing about the Arena itself.
    expect(offlineRest(STARTS_AT + HOUR, { rest: null, at: STARTS_AT - HOUR })?.stage).toBe('on');
  });
});
