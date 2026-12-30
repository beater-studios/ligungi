// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseSquare } from '@ligungi/engine';
import type { BookmarkView, Crosstable, GameView } from '@ligungi/protocol';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE, BOB, gameView } from '../support/fixtures.ts';
import { failure, text } from '../support/server.ts';

const { updatePrefs } = await import('../../src/prefs/prefs.ts');

beforeEach(resetSite);
// A spy left by a failing test must not reach the next one.
afterEach(() => vi.restoreAllMocks());

/** Opens the game `view` as Alice (White), the server answering with it. */
const openGame = async (view: GameView) => {
  server.get('/api/games/:id', view);
  await openSite(`/${view.id}`, { account: ALICE });
};

/** The game as the server sends it again over the socket. */
const update = async (view: GameView) => {
  server.push({ t: 'game', game: view });
  await settle();
};

const typeMove = async (move: string) => {
  await type(find<HTMLInputElement>('.ligungi-keyboard-move input'), move);
  await submit(find('.ligungi-keyboard-move'));
};

/** A Beginner game (no draft, so the first move is a move on the board), White to move. */
const beginner = (overrides: Partial<GameView> = {}) => gameView({ mode: 'beginner', canAbort: false, ...overrides });

describe('playing a move', () => {
  it('sends a typed move with the ply it was played at', async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(beginner());
    await typeMove('d1d2');
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('sends a typed move at once, even where board moves wait for a confirmation (correspondence)', async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(beginner({ rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 2 * 86_400_000 }));
    await typeMove('d1d2');
    expect(document.querySelector('.ligungi-confirm-move')).toBeNull();
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'd1d2', ply: 0 }]);
  });

  it('ends the draft with Done when the player has placed their Marshal', async () => {
    await openGame(gameView({ moves: ['M*e1', 'M*e9'], canAbort: false }));
    await click(find('button.ligungi-done'));
    expect(server.sent('move')).toEqual([{ t: 'move', game: 'abcd1234', move: 'done', ply: 2 }]);
  });
});

describe('offers', () => {
  it('offers a draw after confirming, waits for the answer and says when it is declined', async () => {
    const view = beginner({ moves: ['d1d2', 'f9f8'] });
    await openGame(view);
    await click(find('button.draw-yes'));
    expect(server.sent('draw')).toEqual([]);
    await click(find('.act-confirm button.yes'));
    expect(server.sent('draw')).toEqual([{ t: 'draw', game: 'abcd1234', action: 'offer' }]);

    await update({ ...view, drawOffer: 'white' });
    expect(find('.pending').textContent).toContain('Draw offered. Waiting for your opponent.');
    expect(find<HTMLButtonElement>('button.draw-yes').disabled).toBe(true);

    await update({ ...view, drawOffer: null });
    expect(find('.ligungi-declined').textContent).toBe('Your opponent declined the draw.');
  });

  it("answers the opponent's draw offer", async () => {
    await openGame(beginner({ moves: ['d1d2', 'f9f8'], drawOffer: 'black' }));
    const question = findAll('.question').find((element) => element.textContent?.includes('Your opponent offers a draw'));
    await click(question?.querySelector('button.yes'));
    expect(server.sent('draw')).toEqual([{ t: 'draw', game: 'abcd1234', action: 'accept' }]);
    await click(question?.querySelector('button.no'));
    expect(server.sent('draw')).toContainEqual({ t: 'draw', game: 'abcd1234', action: 'decline' });
  });

  it('proposes a takeback in a casual game, and answers the opponent proposing one', async () => {
    const view = beginner({ rated: false, moves: ['d1d2', 'f9f8'], canTakeback: true });
    await openGame(view);
    await click(find('button.takeback-yes'));
    expect(server.sent('takeback')).toEqual([{ t: 'takeback', game: 'abcd1234', action: 'offer' }]);
    await update({ ...view, takebackOffer: 'white' });
    expect(find('.pending').textContent).toContain('Takeback proposed. Waiting for your opponent.');
    await update({ ...view, takebackOffer: null });
    expect(find('.ligungi-declined').textContent).toBe('Your opponent declined the takeback.');

    await update({ ...view, takebackOffer: 'black' });
    const question = findAll('.question').find((element) => element.textContent?.includes('Your opponent proposes a takeback'));
    await click(question?.querySelector('button.yes'));
    expect(server.sent('takeback')).toContainEqual({ t: 'takeback', game: 'abcd1234', action: 'accept' });
  });
});

describe('after the game', () => {
  const ended = (overrides: Partial<GameView> = {}) =>
    beginner({
      moves: ['d1d2', 'f9f8'],
      status: 'ended',
      outcome: { winner: 'white', reason: 'resign' },
      clock: { white: 200_000, black: 100_000, running: null },
      endedAt: Date.UTC(2026, 11, 5, 12, 10),
      ...overrides,
    });

  it('offers a rematch, and says when the opponent declines it', async () => {
    await openGame(ended());
    await click(find('button.rematch'));
    expect(server.sent('rematch')).toEqual([{ t: 'rematch', game: 'abcd1234', action: 'offer' }]);
    await update(ended({ rematchOffer: 'white' }));
    expect(find<HTMLButtonElement>('button.rematch').textContent).toBe('Rematch offered');
    await update(ended());
    expect(find('.ligungi-declined').textContent).toBe('Your opponent declined the rematch.');
  });

  it("answers the opponent's rematch, then leads to it", async () => {
    await openGame(ended({ rematchOffer: 'black' }));
    expect(find('.follow-up').textContent).toContain('Your opponent wants a rematch');
    await click(find('.follow-up button.yes'));
    expect(server.sent('rematch')).toEqual([{ t: 'rematch', game: 'abcd1234', action: 'accept' }]);
    await update(ended({ rematchId: 'efgh5678' }));
    expect(find<HTMLAnchorElement>('.follow-up a.glowing').getAttribute('href')).toBe('/efgh5678');
  });

  it('leads back to the Arena after an Arena game', async () => {
    await openGame(ended({ arena: 'arena123' }));
    expect(find<HTMLAnchorElement>('.follow-up a.glowing').getAttribute('href')).toBe('/arena/arena123');
  });

  it('leads back to the Swiss after a Swiss game, with no rematch', async () => {
    await openGame(ended({ swiss: 'swiss123' }));
    expect(find<HTMLAnchorElement>('.follow-up a.glowing').getAttribute('href')).toBe('/swiss/swiss123');
    expect(find<HTMLAnchorElement>('.follow-up a.glowing').textContent).toBe('Back to the Swiss');
    expect(find<HTMLAnchorElement>('.ligungi-game-info__arena').getAttribute('href')).toBe('/swiss/swiss123');
  });
});

describe('the other commands', () => {
  it('aborts a game before it really started', async () => {
    await openGame(gameView());
    await click(find('button.abort'));
    expect(server.sent('abort')).toEqual([{ t: 'abort', game: 'abcd1234' }]);
  });

  it('claims victory when the opponent left, goes berserk in the Arena and gives the opponent time', async () => {
    await openGame(
      beginner({
        moves: ['d1d2', 'f9f8'],
        canClaimVictory: true,
        canBerserk: true,
        canGiveTime: true,
        arena: 'arena123',
        clock: { white: 200_000, black: 200_000, running: 'white' },
      }),
    );
    await click(findAll('.suggestion button').find((button) => button.textContent === 'Claim victory'));
    expect(server.sent('claim')).toEqual([{ t: 'claim', game: 'abcd1234' }]);
    await click(find('button.ligungi-berserk'));
    expect(server.sent('berserk')).toEqual([{ t: 'berserk', game: 'abcd1234' }]);
    await click(find('button[title="Give your opponent 15 seconds"]'));
    expect(server.sent('moretime')).toEqual([{ t: 'moretime', game: 'abcd1234' }]);
  });
});

describe("the page's fair play signals", () => {
  const live = () => beginner({ moves: ['d1d2', 'f9f8'], clock: { white: 200_000, black: 200_000, running: 'white' } });
  const square = (name: string) => find(`.gg-sq[data-square="${parseSquare(name)}"]`);

  it('counts leaving the page once per time away during the own turn, sent right before the move', async () => {
    let now = Date.UTC(2026, 11, 23, 12);
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await openGame(gameView({ moves: ['M*e1', 'M*e9'], canAbort: false, clock: { white: 200_000, black: 200_000, running: 'white' } }));
    focused.mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('blur'));
    now += 4_000;
    focused.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    focused.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('blur'));
    now += 1_500;
    focused.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(server.sent('signals')).toEqual([]);

    await click(find('button.ligungi-done'));
    expect(server.sent().filter((m) => m.t === 'signals' || m.t === 'move')).toEqual([
      { t: 'signals', game: 'abcd1234', leaves: 2, awayMs: 5_500, untrusted: 0 },
      { t: 'move', game: 'abcd1234', move: 'done', ply: 2 },
    ]);
    expect(server.sent('blur')).toEqual([]);
  });

  it('sends only the exemption once a move is typed', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    updatePrefs({ keyboardMove: true });
    await openGame(live());
    window.dispatchEvent(new Event('blur'));
    await typeMove('d2d3');
    expect(server.sent().filter((m) => m.t === 'signals' || m.t === 'move')).toEqual([
      { t: 'signals', game: 'abcd1234', exempt: 'typed' },
      { t: 'move', game: 'abcd1234', move: 'd2d3=', ply: 2 },
    ]);
  });

  it('says at once that a script pressed the board, which ignores it, and then at most once a second', async () => {
    await openGame(live());
    const press = () => square('e2').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    press();
    press();
    expect(server.sent('signals')).toEqual([{ t: 'signals', game: 'abcd1234', leaves: 0, awayMs: 0, untrusted: 1 }]);
  });

  it('counts nothing of a turn whose move another page played, and goes on after the page loads again', async () => {
    let now = Date.UTC(2026, 11, 23, 12);
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const draft = (moves: string[]) => gameView({ moves, canAbort: false, clock: { white: 200_000, black: 200_000, running: null } });
    const away = (ms: number) => {
      focused.mockReturnValue(false);
      window.dispatchEvent(new Event('blur'));
      now += ms;
      focused.mockReturnValue(true);
      window.dispatchEvent(new Event('focus'));
    };
    sessionStorage.setItem('ligungi.pageSignals', JSON.stringify({ game: 'abcd1234', leaves: 1, awayMs: 1_000, untrusted: 0 }));
    await openGame(draft(['M*e1', 'M*e9']));
    // Played in the game's other tab, while this one was away.
    away(60_000);
    await update(draft(['M*e1', 'M*e9', 'P*e3']));
    await update(draft(['M*e1', 'M*e9', 'P*e3', 'P*e7']));
    expect(server.sent('signals')).toEqual([]);
    away(2_000);
    await click(find('button.ligungi-done'));
    expect(server.sent('signals')).toEqual([{ t: 'signals', game: 'abcd1234', leaves: 2, awayMs: 3_000, untrusted: 0 }]);
    expect(JSON.parse(sessionStorage.getItem('ligungi.pageSignals')!)).toMatchObject({ leaves: 2, awayMs: 3_000 });
  });

  it('sends only the exemption in the screen reader mode, and nothing in casual games or to spectators', async () => {
    updatePrefs({ screenReader: true });
    await openGame(live());
    window.dispatchEvent(new Event('blur'));
    expect(server.sent('signals')).toEqual([{ t: 'signals', game: 'abcd1234', exempt: 'screenReader' }]);

    await resetSite();
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await openGame(beginner({ moves: ['d1d2', 'f9f8'], rated: false, clock: { white: 200_000, black: 200_000, running: 'white' } }));
    window.dispatchEvent(new Event('blur'));
    await resetSite();
    await openGame({ ...live(), you: null });
    window.dispatchEvent(new Event('blur'));
    expect(server.sent('signals')).toEqual([]);
  });
});

describe('the move list', () => {
  it('steps back through the moves and returns to the live position', async () => {
    await openGame(beginner({ moves: ['d1d2', 'f9f8'] }));
    const current = () => findAll('.rmoves z7yx').findIndex((cell) => cell.classList.contains('a1t'));
    expect(current()).toBe(1);
    await click(find('.rbuttons button[title="First"]'));
    expect(current()).toBe(-1);
    await click(findAll('.rmoves z7yx')[0]);
    expect(current()).toBe(0);
    await click(find('.rbuttons button[title="Last"]'));
    expect(current()).toBe(1);
  });
});

describe('the correspondence draft', () => {
  const drafting = (overrides: Partial<GameView> = {}) =>
    gameView({ moves: ['M*e1'], rated: false, timeControl: null, clock: null, daysPerMove: 3, deadlineIn: 86_400_000, canAbort: false, ...overrides });

  it("plans placements on the opponent's turn, then undoes, adds done and clears them", async () => {
    updatePrefs({ keyboardMove: true });
    await openGame(drafting());
    expect(find('.ligungi-move-queue').textContent).toContain('Planned placements');

    await typeMove('P*e2');
    expect(server.sent('queue')).toEqual([{ t: 'queue', game: 'abcd1234', moves: ['P*e2'], ply: 1 }]);

    await update(drafting({ draftQueue: ['P*e2'] }));
    expect(findAll('.ligungi-move-queue__list li')).toHaveLength(1);
    const button = (label: string) => findAll('.ligungi-move-queue__actions button').find((element) => element.textContent === label);
    await click(button('Then done'));
    expect(server.sent('queue').at(-1)).toEqual({ t: 'queue', game: 'abcd1234', moves: ['P*e2', 'done'], ply: 1 });
    await click(button('Undo last'));
    expect(server.sent('queue').at(-1)).toEqual({ t: 'queue', game: 'abcd1234', moves: ['P*e2'], ply: 1 });
    await click(button('Clear'));
    expect(server.sent('queue').at(-1)).toEqual({ t: 'queue', game: 'abcd1234', moves: [], ply: 1 });
  });
});

describe('beside the board', () => {
  it('shows the record between the two players', async () => {
    server.get('/api/crosstable/:a/:b', {
      users: [ALICE, BOB],
      wins: [3, 1],
      draws: 2,
      recent: [
        { id: 'old00001', winner: 0 },
        { id: 'old00002', winner: null },
      ],
    } satisfies Crosstable);
    await openGame(gameView());
    expect(server.callsTo('/api/crosstable/alice/bob')).toHaveLength(1);
    const card = find('.ligungi-crosstable');
    expect(card.textContent).toContain('Head to head');
    expect(findAll('.ligungi-crosstable__side strong').map((wins) => wins.textContent)).toEqual(['3', '1']);
    expect(findAll('.ligungi-crosstable__recent a').map((link) => link.getAttribute('href'))).toEqual(['/old00001', '/old00002']);
  });

  it('bookmarks the game with a private note, and removes the bookmark', async () => {
    server
      .get('/api/games/:id/bookmark', { bookmarked: false, note: '' } satisfies BookmarkView)
      .post('/api/games/:id/bookmark', (call) => ({ bookmarked: true, note: String((call.body as { note: string }).note).trim() }) satisfies BookmarkView)
      .delete('/api/games/:id/bookmark', { bookmarked: false, note: '' } satisfies BookmarkView);
    await openGame(gameView());

    await click(find('button.ligungi-bookmark__star'));
    expect(server.callsTo('/api/games/abcd1234/bookmark', 'POST')).toHaveLength(1);
    expect(find('button.ligungi-bookmark__star').getAttribute('aria-pressed')).toBe('true');

    await type(find<HTMLTextAreaElement>('.ligungi-bookmark__note textarea'), 'Great draft ');
    await submit(find('.ligungi-bookmark__note'));
    expect(server.callsTo('/api/games/abcd1234/bookmark', 'POST').at(-1)?.body).toEqual({ note: 'Great draft ' });
    expect(find('.ligungi-bookmark').textContent).toContain('Note saved.');

    await click(find('button.ligungi-bookmark__star'));
    expect(server.callsTo('/api/games/abcd1234/bookmark', 'DELETE')).toHaveLength(1);
    expect(document.querySelector('.ligungi-bookmark__note')).toBeNull();

    // Marked again, it starts without the note that was removed with it.
    await click(find('button.ligungi-bookmark__star'));
    expect(server.callsTo('/api/games/abcd1234/bookmark', 'POST').at(-1)?.body).toEqual({ note: '' });
  });

  it('saves a note once though the click on its button also leaves the field', async () => {
    server
      .get('/api/games/:id/bookmark', { bookmarked: true, note: '' } satisfies BookmarkView)
      .post('/api/games/:id/bookmark', (call) => ({ bookmarked: true, note: (call.body as { note: string }).note }) satisfies BookmarkView);
    await openGame(gameView());
    const field = find<HTMLTextAreaElement>('.ligungi-bookmark__note textarea');
    await type(field, 'Great draft');
    await act(() => {
      field.dispatchEvent(new FocusEvent('blur'));
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      find('.ligungi-bookmark__note').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(server.callsTo('/api/games/abcd1234/bookmark', 'POST')).toHaveLength(1);
  });

  it('says that the bookmark did not load, and asks again', async () => {
    server.get('/api/games/:id/bookmark', failure(502, 'internal'));
    await openGame(gameView());
    expect(document.querySelector('.ligungi-bookmark__star')).toBeNull();
    server.get('/api/games/:id/bookmark', { bookmarked: true, note: 'Kept' } satisfies BookmarkView);
    await click(find('.ligungi-load-error button'));
    expect(find<HTMLTextAreaElement>('.ligungi-bookmark__note textarea').value).toBe('Kept');
  });

  it('exports the game record to copy', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    server.get('/api/games/:id/export', text('[Mode "advanced"]\n1. M*e1 M*e9\n'));
    await openGame(gameView());
    await click(find('button.ligungi-export'));
    expect(find<HTMLTextAreaElement>('.ligungi-export__text').value).toBe('[Mode "advanced"]\n1. M*e1 M*e9\n');
    await click(findAll('.ligungi-export__actions button')[0]);
    expect(writeText).toHaveBeenCalledWith('[Mode "advanced"]\n1. M*e1 M*e9\n');
  });
});
