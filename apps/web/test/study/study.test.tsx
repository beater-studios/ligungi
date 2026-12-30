// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, initialPosition, legalMoves, moveToString, toFen } from '@ligungi/engine';
import type { StudyChapter, StudyLikes, StudyList, StudyRoot, StudyView } from '@ligungi/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';

// The board refuses presses a script makes, so the stand-in in support/board.ts takes its place.
vi.mock('../../src/components/BoardView.tsx', async (importOriginal) => (await import('../support/board.ts')).stubBoardView(await importOriginal()));

const { board, drawOnBoard, playOnBoard } = await import('../support/board.ts');
const { click, find, findAll, openSite, pageText, resetSite, server, settle, submit, type } = await import('../support/site.tsx');
const { ALICE, BOB } = await import('../support/fixtures.ts');
const { socket } = await import('../../src/core/socket.ts');
const { ENGLISH } = await import('../../src/i18n/index.ts');
const { failure, unreachable } = await import('../support/server.ts');

beforeEach(resetSite);

const START = initialPosition('beginner');
const FIRST = 'd1d2';
/** Another first move for White, to start a variation. */
const OTHER = moveToString(legalMoves(START).find((move) => moveToString(move) !== FIRST)!);

const study = (overrides: Partial<StudyView> = {}): StudyView => ({
  id: 'study001',
  title: 'Beginner openings',
  description: 'How to start a Beginner game.',
  visibility: 'public',
  owner: BOB,
  hidden: false,
  createdAt: Date.UTC(2026, 10, 1),
  updatedAt: Date.UTC(2026, 11, 1),
  chapters: [
    { id: 'chap0001', name: 'The general' },
    { id: 'chap0002', name: 'The archer' },
  ],
  mine: false,
  likes: 2,
  liked: false,
  topics: ['draft'],
  modes: ['beginner'],
  listedFrom: null,
  ...overrides,
});

/** The first chapter: an introduction, then FIRST (with a comment) and the reply f9f8. */
const ROOT: StudyRoot = {
  comment: 'Start here.',
  shapes: [],
  children: [{ move: FIRST, comment: 'The general steps up.', shapes: [], children: [{ move: 'f9f8', comment: '', shapes: [], children: [] }] }],
};

const chapter = (overrides: Partial<StudyChapter> = {}): StudyChapter => ({
  id: 'chap0001',
  name: 'The general',
  fen: toFen(START),
  orientation: 'white',
  root: ROOT,
  ...overrides,
});

/** The study served as `view`, its chapters with `root`; saves are kept in `saved`. */
const serve = (view: StudyView, root: StudyRoot = ROOT) => {
  const saved: StudyRoot[] = [];
  server
    .get('/api/studies/:id', view)
    .get(
      '/api/studies/:id/chapters/:chapter',
      (_, { chapter: id = '' }) => chapter({ id, name: view.chapters.find((c) => c.id === id)?.name ?? '', root }) satisfies StudyChapter,
    )
    .post('/api/studies/:id/chapters/:chapter', (call) => {
      const body = call.body as { root?: StudyRoot };
      if (body.root) saved.push(body.root);
      return { ok: true };
    });
  return saved;
};

/** Waits out the editor's save delay. */
const waitForSave = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  await settle();
};

const moves = () => findAll('.tview2 move:not(.empty)');
/** A button by its visible text or, for the short ones, by the name a screen reader gives it. */
const button = (label: string) =>
  findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label || element.getAttribute('aria-label') === label);

describe('reading a study', () => {
  it('opens the first chapter at its start, with the introduction, the moves and the chapters', async () => {
    serve(study());
    await openSite('/study/study001', { account: ALICE });
    expect(find('.ligungi-study__meta h1').textContent).toBe('Beginner openings');
    expect(find('.ligungi-study__chapters').textContent).toContain('The archer');
    expect(moves()).toHaveLength(2);
    expect(find('.ligungi-study__comment').textContent).toBe('Start here.');
    // A reader has nothing to edit.
    expect(document.querySelector('#study-comment')).toBeNull();
    expect(board.onDraw).toBeNull();
  });

  it("follows the moves with a click and the arrow keys, showing each move's comment", async () => {
    serve(study());
    await openSite('/study/study001', { account: ALICE });
    await click(moves()[0]);
    expect(find('.ligungi-study__comment').textContent).toBe('The general steps up.');
    const key = async (name: string) => {
      await act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      });
      await settle();
    };
    await key('ArrowRight');
    expect(moves()[1]!.classList.contains('active')).toBe(true);
    await key('ArrowLeft');
    await key('ArrowLeft');
    expect(find('.ligungi-study__comment').textContent).toBe('Start here.');
  });

  it('is read whole with the keyboard: Tab stops at one move, and Shift with an arrow goes to the other variations', async () => {
    serve(study(), {
      ...ROOT,
      children: [...ROOT.children, { move: OTHER, comment: 'Another way.', shapes: [], children: [] }],
    });
    await openSite('/study/study001', { account: ALICE });
    expect(pageText()).toContain('Shift with the up or down arrow goes to another variation.');
    const stops = () => moves().filter((move) => move.tabIndex === 0);
    expect(moves().every((move) => move.getAttribute('role') === 'button')).toBe(true);
    expect(stops()).toEqual([moves()[0]]);
    const key = async (name: string, shiftKey = false) => {
      await act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true })));
      await settle();
    };
    act(() => moves()[0]!.focus());
    await key('Enter');
    expect(find('.ligungi-study__comment').textContent).toBe('The general steps up.');
    // The focus goes with the move on the board, so the next key and Tab go on from there.
    await key('ArrowRight');
    expect(document.activeElement).toBe(find('move.active'));
    expect(stops()).toEqual([find('move.active')]);
    await key('ArrowDown', true);
    expect(find('.ligungi-study__comment').textContent).toBe('Another way.');
    expect(document.activeElement).toBe(find('move.active'));
    await key('ArrowUp', true);
    expect(find('.ligungi-study__comment').textContent).toBe('The general steps up.');
  });

  it('opens the chapter and the move a link asks for', async () => {
    serve(study());
    await openSite('/study/study001?chapter=chap0002&move=0', { account: ALICE });
    expect(server.callsTo('/api/studies/study001/chapters/chap0002')).toHaveLength(1);
    expect(moves()[0]!.classList.contains('active')).toBe(true);
  });

  it('likes the study and takes the like back', async () => {
    serve(study());
    server
      .post('/api/studies/:id/like', { likes: 3, liked: true } satisfies StudyLikes)
      .delete('/api/studies/:id/like', { likes: 2, liked: false } satisfies StudyLikes);
    await openSite('/study/study001', { account: ALICE });
    await click(find('button.ligungi-study__like'));
    expect(find('button.ligungi-study__like').getAttribute('aria-pressed')).toBe('true');
    expect(find('button.ligungi-study__like').textContent).toContain('3');
    await click(find('button.ligungi-study__like'));
    expect(server.callsTo('/api/studies/study001/like', 'DELETE')).toHaveLength(1);
  });

  it('says so when the study cannot be opened', async () => {
    server.get('/api/studies/:id', failure(404, 'studyNotFound', 'Study not found'));
    await openSite('/study/nostudy1', { account: ALICE });
    expect(find('main a[href="/study"]').textContent).toBe('Back to studies');
  });
});

describe('writing a study', () => {
  const mine = () => study({ owner: ALICE, mine: true });

  it('adds a move played on the board and saves the chapter shortly after', async () => {
    const saved = serve(mine(), { comment: '', shapes: [], children: [] });
    await openSite('/study/study001', { account: ALICE });
    expect(pageText()).toContain('Play on the board to write the chapter.');
    await playOnBoard(FIRST);
    expect(moves()).toHaveLength(1);
    expect(saved).toEqual([]);
    await waitForSave();
    expect(saved.at(-1)?.children.map((child) => child.move)).toEqual([FIRST]);
    expect(find('.ligungi-study__save').textContent).toBe('Saved');
  });

  it('declares done in the draft, as the analysis board does, so the chapter can reach the play phase', async () => {
    const saved = serve(mine(), { comment: '', shapes: [], children: [] });
    // A chapter in the Advanced draft, once done is a legal move (the Marshal placed).
    let draft = initialPosition('advanced');
    while (!legalMoves(draft).some((move) => move.kind === 'done')) draft = applyMove(draft, legalMoves(draft)[0]!);
    const fen = toFen(draft);
    server.get('/api/studies/:id/chapters/:chapter', chapter({ fen, root: { comment: '', shapes: [], children: [] } }));
    await openSite('/study/study001', { account: ALICE });
    await click(button('Done'));
    expect(moves()).toHaveLength(1);
    await waitForSave();
    expect(saved.at(-1)?.children.map((child) => child.move)).toEqual([moveToString({ kind: 'done' })]);

    // A reader cannot write in the chapter, so there is nothing to declare.
    await resetSite();
    serve(study(), { comment: '', shapes: [], children: [] });
    server.get('/api/studies/:id/chapters/:chapter', chapter({ fen, root: { comment: '', shapes: [], children: [] } }));
    await openSite('/study/study001', { account: ALICE });
    expect(button('Done')).toBeUndefined();
  });

  it('starts a variation with another move where the chapter already goes on, and makes it the main line', async () => {
    const saved = serve(mine());
    await openSite('/study/study001', { account: ALICE });
    await playOnBoard(OTHER);
    await waitForSave();
    expect(saved.at(-1)?.children.map((child) => child.move)).toEqual([FIRST, OTHER]);

    await click(button('Make main line'));
    await waitForSave();
    expect(saved.at(-1)?.children.map((child) => child.move)).toEqual([OTHER, FIRST]);
  });

  it('deletes a move and everything after it', async () => {
    const saved = serve(mine());
    await openSite('/study/study001', { account: ALICE });
    await click(moves()[0]);
    await click(button('Delete from here'));
    await waitForSave();
    expect(saved.at(-1)?.children).toEqual([]);
  });

  it('saves the comment written on a move', async () => {
    const saved = serve(mine());
    await openSite('/study/study001', { account: ALICE });
    await click(moves()[0]);
    await type(find<HTMLTextAreaElement>('#study-comment'), 'A calm first move.');
    await waitForSave();
    expect(saved.at(-1)?.children[0]?.comment).toBe('A calm first move.');
  });

  it('draws in the color picked, and clears the drawings', async () => {
    const saved = serve(mine());
    await openSite('/study/study001', { account: ALICE });
    await click(findAll('.ligungi-study__draw button')[1]);
    await drawOnBoard({ kind: 'arrow', from: 10, to: 19 });
    await waitForSave();
    expect(saved.at(-1)?.shapes).toEqual([{ kind: 'arrow', from: 10, to: 19, color: 'red' }]);

    await click(find('button.ligungi-study__clear'));
    await waitForSave();
    expect(saved.at(-1)?.shapes).toEqual([]);

    // A modifier key held while drawing picks the color over the one chosen.
    await drawOnBoard({ kind: 'square', square: 40, color: 'orange' });
    await waitForSave();
    expect(saved.at(-1)?.shapes).toEqual([{ kind: 'square', square: 40, color: 'orange' }]);
  });

  it('says when a change could not be saved', async () => {
    serve(mine(), { comment: '', shapes: [], children: [] });
    server.post('/api/studies/:id/chapters/:chapter', failure(500, 'internal', 'Server error'));
    await openSite('/study/study001', { account: ALICE });
    await playOnBoard(FIRST);
    await waitForSave();
    expect(find('.ligungi-study__save').textContent).toBe('Could not save. Check your connection.');
    // Nothing waits for the next test.
    server.post('/api/studies/:id/chapters/:chapter', { ok: true });
    await act(() => socket.reconnect());
    await settle();
  });

  it('keeps a change that could not be saved, over the chapter of the server too, and sends it when the connection returns', async () => {
    serve(mine(), { comment: '', shapes: [], children: [] });
    server.post('/api/studies/:id/chapters/:chapter', unreachable);
    await openSite('/study/study001', { account: ALICE });
    await playOnBoard(FIRST);
    await waitForSave();
    await openSite('/learn', { account: ALICE });
    await openSite('/study/study001', { account: ALICE });
    expect(moves()).toHaveLength(1);
    expect(find('.ligungi-study__save').textContent).toBe('Could not save. Check your connection.');

    const sent: unknown[] = [];
    server.post('/api/studies/:id/chapters/:chapter', (call) => {
      sent.push((call.body as { root: StudyRoot }).root.children.map((child) => child.move));
      return { ok: true };
    });
    await act(() => socket.reconnect());
    await settle();
    expect(sent).toEqual([[FIRST]]);
    expect(find('.ligungi-study__save').textContent).toBe('Saved');
  });

  it('sends what is still on its way again when the page closes', async () => {
    serve(mine(), { comment: '', shapes: [], children: [] });
    let answer: (value: unknown) => void = () => undefined;
    server.post('/api/studies/:id/chapters/:chapter', () => new Promise((resolve) => (answer = resolve)));
    await openSite('/study/study001', { account: ALICE });
    await playOnBoard(FIRST);
    await waitForSave();
    const posts = () => server.callsTo('/api/studies/study001/chapters/chap0001', 'POST').length;
    expect(posts()).toBe(1);
    const first = answer;
    window.dispatchEvent(new Event('pagehide'));
    expect(posts()).toBe(2);
    first({ ok: true });
    await settle();
    expect(find('.ligungi-study__save').textContent).toBe('Saved');
  });

  it('says why the server refused a change, and does not send it again', async () => {
    serve(mine(), { comment: '', shapes: [], children: [] });
    server.post('/api/studies/:id/chapters/:chapter', failure(400, 'chapterTooLarge'));
    await openSite('/study/study001', { account: ALICE });
    await playOnBoard(FIRST);
    await waitForSave();
    expect(find('.ligungi-study__save').textContent).toBe(ENGLISH.errors.chapterTooLarge);
    const posts = server.callsTo('/api/studies/study001/chapters/chap0001', 'POST').length;
    await act(() => socket.reconnect());
    await settle();
    expect(server.callsTo('/api/studies/study001/chapters/chap0001', 'POST')).toHaveLength(posts);
  });

  it('says when a chapter cannot be opened, keeping the study, and asks again', async () => {
    serve(mine());
    server.get('/api/studies/:id/chapters/:chapter', unreachable);
    await openSite('/study/study001', { account: ALICE });
    expect(pageText()).toContain('Beginner openings');
    server.get('/api/studies/:id/chapters/:chapter', (_, { chapter: id = '' }) => chapter({ id, root: ROOT }));
    await click(find('.ligungi-load-error button'));
    expect(moves()).toHaveLength(2);
  });
});

describe("the study's settings and chapters", () => {
  const mine = () => study({ owner: ALICE, mine: true });

  it('says, only when Public is chosen, that a public study may be quoted with credit, linking to the terms', async () => {
    serve(mine());
    await openSite('/study/study001', { account: ALICE });
    await click(button('Edit study'));
    const choose = (label: string) =>
      click(findAll<HTMLInputElement>('input[name="study-visibility"]').find((radio) => radio.closest('label')?.textContent?.includes(label)));
    const help = () => find('fieldset .form-help');
    await choose('Public');
    expect(help().textContent).toContain('ligungi may quote excerpts of a public study');
    expect(help().querySelector('a[href="/terms"]')?.textContent).toBe('terms of use');
    await choose('Unlisted');
    expect(help().textContent).not.toContain('may quote');
  });

  it('saves the title and who can see it, and deletes the study only on a second click', async () => {
    serve(mine());
    server
      .post('/api/studies/:id', (call) => ({ ...mine(), ...(call.body as Partial<StudyView>) }) satisfies StudyView)
      .delete('/api/studies/:id', { ok: true });
    await openSite('/study/study001', { account: ALICE });
    await click(button('Edit study'));
    await type(find<HTMLInputElement>('#study-title'), 'Opening ideas');
    await click(findAll<HTMLInputElement>('input[name="study-visibility"]').find((radio) => radio.closest('label')?.textContent?.includes('Private')));
    await submit(find('form.ligungi-study-form'));
    expect(server.callsTo('/api/studies/study001', 'POST')[0]?.body).toMatchObject({ title: 'Opening ideas', visibility: 'private' });
    expect(find('.ligungi-study__meta h1').textContent).toBe('Opening ideas');

    await click(button('Edit study'));
    await click(button('Delete study'));
    expect(server.callsTo('/api/studies/study001', 'DELETE')).toEqual([]);
    await click(button('Click again to delete the whole study'));
    expect(server.callsTo('/api/studies/study001', 'DELETE')).toHaveLength(1);
    expect(window.location.pathname).not.toBe('/study/study001');
  });

  it('adds a chapter from the start of a mode and opens it', async () => {
    serve(mine());
    server.post(
      '/api/studies/:id/chapters',
      (call) =>
        chapter({ id: 'chap0003', name: String((call.body as { name: string }).name), root: { comment: '', shapes: [], children: [] } }) satisfies StudyChapter,
    );
    await openSite('/study/study001', { account: ALICE });
    await click(button('New chapter'));
    await type(find<HTMLInputElement>('#chapter-name'), 'The cannon');
    await submit(find('form.ligungi-study-form'));
    expect(server.callsTo('/api/studies/study001/chapters', 'POST')[0]?.body).toMatchObject({ name: 'The cannon' });
    expect(find('.ligungi-study__chapters').textContent).toContain('The cannon');
  });

  it('renames, moves and deletes a chapter', async () => {
    const view = mine();
    serve(view);
    server
      .post('/api/studies/:id/chapters/:chapter/move', { ...view, chapters: [view.chapters[1]!, view.chapters[0]!] } satisfies StudyView)
      .delete('/api/studies/:id/chapters/:chapter', { ...view, chapters: [view.chapters[1]!] } satisfies StudyView);
    await openSite('/study/study001', { account: ALICE });

    await click(button('Edit chapter'));
    await type(find<HTMLInputElement>('#chapter-rename'), 'The general, first steps');
    await submit(find('form.ligungi-study-form'));
    expect(server.callsTo('/api/studies/study001/chapters/chap0001', 'POST').at(-1)?.body).toEqual({ name: 'The general, first steps', orientation: 'white' });

    await click(button('Edit chapter'));
    await click(button('Move chapter down'));
    expect(server.callsTo('/api/studies/study001/chapters/chap0001/move', 'POST')[0]?.body).toEqual({ index: 1 });
    // The moved chapter stays open, though it is no longer the first one.
    expect(find('.ligungi-study__chapters a.active').textContent).toContain('The general');
    expect(new URLSearchParams(window.location.search).get('chapter')).toBe('chap0001');

    await click(button('Edit chapter'));
    await click(button('Delete chapter'));
    await click(button('Click again to delete the chapter'));
    expect(server.callsTo('/api/studies/study001/chapters/chap0001', 'DELETE')).toHaveLength(1);
    expect(find('.ligungi-study__chapters').textContent).not.toContain('The general');
  });
});

describe('the list of studies', () => {
  it('lists the public studies and creates a new one', async () => {
    server
      .get('/api/studies', {
        studies: [
          {
            id: 'study001',
            title: 'Beginner openings',
            description: '',
            owner: BOB,
            visibility: 'public',
            hidden: false,
            chapters: 2,
            likes: 2,
            updatedAt: Date.UTC(2026, 11, 1),
            topics: ['draft'],
            modes: ['beginner'],
            listedFrom: null,
          },
        ],
        more: false,
      } satisfies StudyList)
      .post('/api/studies', study({ id: 'study002', owner: ALICE, mine: true }));
    await openSite('/study', { account: ALICE });
    expect(find('a[href="/study/study001"]').textContent).toContain('Beginner openings');

    await click(findAll('button').find((element) => element.textContent?.includes('New study')));
    await type(find<HTMLInputElement>('#study-title'), 'My study');
    await submit(find('form.ligungi-study-form'));
    expect(server.callsTo('/api/studies', 'POST')[0]?.body).toMatchObject({ title: 'My study' });
    expect(window.location.pathname).toBe('/study/study002');
  });
});
