// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Game, formatGameRecord, moveToString, parseFen, toFen } from '@ligungi/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { act } from 'preact/test-utils';
import { click, find, findAll, openSite, pageText, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE } from '../support/fixtures.ts';
import { failure } from '../support/server.ts';
import { ENGLISH } from '../../src/i18n/messages.ts';

beforeEach(resetSite);

/** Picks the option labelled `label` in the group of radio buttons `name`. */
const choose = async (name: string, label: string) => {
  const input = findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label));
  await click(input);
};

/** Picks `value` in a select, as the player would. */
const pick = async (select: HTMLSelectElement, value: string) => {
  await act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};

const openCreate = async (button: 'Create a game' | 'Play with a friend', account = ALICE as typeof ALICE | null) => {
  await openSite('/', { account });
  await click(findAll('.ligungi-home__actions button').find((element) => element.textContent?.includes(button)));
  return find('form.ligungi-create');
};

describe('creating a game', () => {
  it('seeks a rated 10+5 Advanced game by default, then opens the game once paired', async () => {
    server.post('/api/seeks', { gameId: 'newgame1' });
    const form = await openCreate('Create a game');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toEqual({
      mode: 'advanced',
      rated: true,
      timeControl: { initial: 600, increment: 5 },
      daysPerMove: null,
      color: 'random',
      freeDraft: false,
      doneWithLast: false,
      fullDraft: false,
      afterDraft: 'first',
      blindDraft: false,
      partialBetrayal: false,
      randomFirst: false,
    });
    expect(window.location.pathname).toBe('/newgame1');
  });

  it('sends a byo-yomi clock, a correspondence game or no clock as chosen', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    let form = await openCreate('Create a game');
    await choose('cg-clock', 'Byo-yomi');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST').at(-1)?.body).toMatchObject({ timeControl: { initial: 600, increment: 0, byoyomi: 30, periods: 1 } });

    form = await openCreate('Create a game');
    await choose('cg-speed', 'Correspondence');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST').at(-1)?.body).toMatchObject({ timeControl: null, daysPerMove: 3 });

    form = await openCreate('Create a game');
    await choose('cg-speed', 'No clock');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST').at(-1)?.body).toMatchObject({ timeControl: null, daysPerMove: null, rated: false });
  });

  it('lets a visitor without an account create only casual live games', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game', null);
    const option = (name: string, label: string) =>
      findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label));
    expect(option('cg-rated', 'Rated')?.disabled).toBe(true);
    expect(option('cg-speed', 'Correspondence')?.disabled).toBe(true);
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ rated: false });
  });

  it('offers the unofficial rules, the free draft among them, only for a casual game', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game');
    expect(document.querySelector('.ligungi-disclosure')).toBeNull();
    await choose('cg-rated', 'Casual');
    const rules = find('.ligungi-disclosure');
    expect(rules.querySelector('.ligungi-disclosure__badge')).toBeNull();
    await pick(find<HTMLSelectElement>('#cg-draft'), 'free');
    expect(rules.querySelector('.ligungi-disclosure__badge')?.textContent).toBe('1 on');
    expect(rules.querySelector('.ligungi-disclosure__note')?.textContent).toBe('free draft');
    // Rated games follow the rulebook: going rated turns the free draft off, and back to casual it stays off.
    await choose('cg-rated', 'Rated');
    expect(document.querySelector('.ligungi-disclosure')).toBeNull();
    await choose('cg-rated', 'Casual');
    expect(find<HTMLSelectElement>('#cg-draft').value).toBe('book');
    await pick(find<HTMLSelectElement>('#cg-draft'), 'free');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ rated: false, freeDraft: true });
  });

  it('sets a free draft back to the rulebook with one button', async () => {
    await openCreate('Create a game', null);
    await pick(find<HTMLSelectElement>('#cg-draft'), 'free');
    await click(findAll('.ligungi-create__reset')[0]);
    expect(find<HTMLSelectElement>('#cg-draft').value).toBe('book');
    expect(document.querySelector('.ligungi-create__reset')).toBeNull();
  });

  it('declares done with the last piece when asked, in the draft modes only', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game', null);
    await pick(find<HTMLSelectElement>('#cg-done'), 'true');
    expect(find('.ligungi-disclosure__note').textContent).toBe('done with the last piece');
    expect(pageText()).toContain('You declare done together with your last piece');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ doneWithLast: true, freeDraft: false });
  });

  it('offers the full draft, which needs no done, and who moves first after the draft', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game', null);
    expect(document.querySelector('#cg-done')).not.toBeNull();
    await pick(find<HTMLSelectElement>('#cg-draft'), 'full');
    expect(document.querySelector('#cg-done')).toBeNull();
    expect(pageText()).toContain('Each player places all 25 pieces');
    await pick(find<HTMLSelectElement>('#cg-after'), 'finishedLast');
    expect(pageText()).toContain('whoever finished it last makes the first move');
    expect(find('.ligungi-disclosure__note').textContent).toBe('full draft · who finished last moves first');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ fullDraft: true, freeDraft: false, doneWithLast: false, afterDraft: 'finishedLast' });
  });

  it('offers the blind draft only without a live clock, started by the first or the second player', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game', null);
    const blind = () => findAll<HTMLOptionElement>('#cg-draft option').find((option) => option.value === 'blind')!;
    expect(blind().disabled).toBe(true);
    await choose('cg-speed', 'No clock');
    expect(blind().disabled).toBe(false);
    await pick(find<HTMLSelectElement>('#cg-draft'), 'blind');
    expect(document.querySelector('#cg-done')).toBeNull();
    expect(findAll<HTMLOptionElement>('#cg-after option').map((option) => option.value)).toEqual(['first', 'second']);
    expect(find('.ligungi-disclosure__note').textContent).toBe('blind draft');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ blindDraft: true, freeDraft: false, timeControl: null });
  });

  it('offers partial betrayal in the advanced mode, as a tag and in the settings sent', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game', null);
    expect(pageText()).toContain('every enemy piece of the tower or none');
    await pick(find<HTMLSelectElement>('#cg-betrayal'), 'true');
    expect(find('.ligungi-disclosure__note').textContent).toBe('partial betrayal');
    expect(pageText()).toContain('may swap only some of the enemy pieces');
    await choose('cg-mode', 'Intermediate');
    expect(document.querySelector('#cg-betrayal')).toBeNull();
    expect(document.querySelector('.ligungi-disclosure__note')).toBeNull();
    await choose('cg-mode', 'Advanced');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ partialBetrayal: true });
  });

  it('offers in the modes with a fixed setup only the rules that apply there', async () => {
    await openCreate('Create a game', null);
    await choose('cg-mode', 'Beginner');
    expect(document.querySelector('#cg-draft')).toBeNull();
    expect(document.querySelector('#cg-done')).toBeNull();
    expect(document.querySelector('#cg-after')).toBeNull();
    expect(document.querySelector('#cg-betrayal')).toBeNull();
    expect(document.querySelector('#cg-first')).not.toBeNull();
  });

  it('draws who starts when asked, says so under the color, and never in a rated game', async () => {
    server.post('/api/seeks', { seekId: 'seek1' });
    const form = await openCreate('Create a game');
    await choose('cg-rated', 'Casual');
    expect(pageText()).toContain('White moves first.');
    await pick(find<HTMLSelectElement>('#cg-first'), 'true');
    expect(find('.ligungi-disclosure__badge').textContent).toBe('1 on');
    expect(find('.ligungi-disclosure__note').textContent).toBe('first player drawn');
    expect(pageText()).toContain('Who starts is drawn when the game starts.');
    await pick(find<HTMLSelectElement>('#cg-draft'), 'free');
    expect(find('.ligungi-disclosure__badge').textContent).toBe('2 on');
    expect(find('.ligungi-disclosure__note').textContent).toBe('free draft · first player drawn');
    // Going rated sets both back to the rulebook.
    await choose('cg-rated', 'Rated');
    expect(pageText()).toContain('White moves first.');
    await choose('cg-rated', 'Casual');
    expect(find<HTMLSelectElement>('#cg-first').value).toBe('false');
    expect(find<HTMLSelectElement>('#cg-draft').value).toBe('book');
    await pick(find<HTMLSelectElement>('#cg-first'), 'true');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ rated: false, freeDraft: false, randomFirst: true });
  });

  it('makes a challenge link for a friend and opens it', async () => {
    server.post('/api/challenges', { id: 'chal1234' });
    const form = await openCreate('Play with a friend');
    await submit(form);
    expect(server.callsTo('/api/challenges', 'POST')).toHaveLength(1);
    expect(window.location.pathname).toBe('/challenge/chal1234');
  });

  it("shows the server's refusal and keeps the form open", async () => {
    server.post('/api/seeks', failure(429, 'tooManySeeks', 'Too many open games'));
    const form = await openCreate('Create a game');
    await submit(form);
    expect(find('form.ligungi-create').textContent).toContain('You already have too many open seeks.');
  });
});

describe('importing a game', () => {
  const openImport = async () => {
    await openSite('/analysis?import');
    return find('form.ligungi-import');
  };

  it('opens a typed game in the analysis, every move checked first', async () => {
    const form = await openImport();
    // Moves share a line only when it is numbered; unnumbered, one per line.
    await type(find<HTMLTextAreaElement>('#import-text'), 'M*e1\nM*e9\ndone\ndone');
    await submit(form);
    expect(window.location.pathname).toBe('/analysis');
    const params = new URLSearchParams(window.location.search);
    expect(params.get('mode')).toBe('advanced');
    expect(params.get('moves')).toBe('M*e1,M*e9,done,done');
  });

  it('keeps the rule options of the record, partial betrayal among them', async () => {
    const form = await openImport();
    await type(find<HTMLTextAreaElement>('#import-text'), '[Mode "advanced"]\n[Betrayal "partial"]\n\nM*e1');
    await submit(form);
    expect(new URLSearchParams(window.location.search).get('betrayal')).toBe('partial');
  });

  it('says which line it could not read, and opens nothing', async () => {
    const form = await openImport();
    await type(find<HTMLTextAreaElement>('#import-text'), 'M*e1\nhello');
    await submit(form);
    expect(find('form.ligungi-import .error').textContent).toBe('Line 2: could not read "hello".');
    expect(window.location.search).toBe('?import');
  });

  it('opens a game from a set-up position on that position, with its moves, and back out as the same text', async () => {
    const start = parseFen('4m4/9/9/9/4P4/9/9/9/4M4 w - beginner p w');
    const game = new Game(start);
    for (let i = 0; i < 4; i++) game.play(game.legalMoves().find((move) => move.kind === 'move')!);
    const text = formatGameRecord({ start, moves: game.moves, result: '?', tags: [['Mode', 'beginner']] });
    const form = await openImport();
    await type(find<HTMLTextAreaElement>('#import-text'), text);
    await submit(form);
    const params = new URLSearchParams(window.location.search);
    expect([params.get('fen'), params.get('moves')]).toEqual([toFen(start), game.moves.map(moveToString).join(',')]);
    expect(findAll('.tview2 move')).toHaveLength(4);

    // The analysis exports the line from the same start, so it can be imported again.
    await click(findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === 'Export'));
    const exported = find<HTMLTextAreaElement>('.ligungi-export__text').value;
    expect(exported).toContain(`[FEN "${toFen(start)}"]`);
    expect(exported.split('\n').filter((line) => /^\d+\. /.test(line))).toEqual(text.split('\n').filter((line) => /^\d+\. /.test(line)));
  });

  it('says when the starting position of a game is not one a game can reach', async () => {
    const form = await openImport();
    await type(find<HTMLTextAreaElement>('#import-text'), '[Mode "beginner"]\n[FEN "nonsense"]\n\n1. e1e2');
    await submit(form);
    expect(find('form.ligungi-import .error').textContent).toBe('Line 2: "nonsense" is not a starting position a game can reach.');
  });

  it('refuses a text too large to be a game, before reading it', async () => {
    const form = await openImport();
    const refused = 'The text is too large to be a game.';
    await type(find<HTMLTextAreaElement>('#import-text'), 'M*e1\n'.repeat(50_000));
    await submit(form);
    expect(find('form.ligungi-import .error').textContent).toBe(refused);
    expect(window.location.search).toBe('?import');
  });

  it('says when the file could not be read', async () => {
    await openImport();
    const input = find<HTMLInputElement>('form.ligungi-import input[type="file"]');
    const file = Object.assign(new File(['M*e1'], 'game.txt'), { text: () => Promise.reject(new Error('NotReadableError')) });
    Object.defineProperty(input, 'files', { value: [file] });
    await act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await settle();
    expect(find('form.ligungi-import .error').textContent).toBe(ENGLISH.analysis.importErrors.badFile);
  });

  it('refuses a move the rules do not allow', async () => {
    const form = await openImport();
    await type(find<HTMLTextAreaElement>('#import-text'), 'M*e5');
    await submit(form);
    expect(find('form.ligungi-import .error').textContent).toMatch(/is not allowed in that position/);
  });
});
