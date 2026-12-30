// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, applyMove, initialPosition, legalMoves, moveToString, parseMove, toFen } from '@ligungi/engine';
import {
  DAY_MS,
  STUDIES_BYTES_MAX,
  STUDY_CHAPTERS_MAX,
  STUDY_NODES_MAX,
  type ModLogEntry,
  type ReportView,
  type StudyChapter,
  type StudyLikes,
  type StudyList,
  type StudyNode,
  type StudyView,
} from '@ligungi/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { Moderation, moderatorCommand } from '../src/moderation.ts';
import { Studies } from '../src/studies.ts';
import { Users } from '../src/users.ts';
import { Client, startServer, type TestServer, register } from './helpers.ts';

let server: TestServer | undefined;
let now = Date.now();
afterEach(async () => {
  await server?.close();
  server = undefined;
});

const start = async () => {
  now = Date.now();
  server = await startServer({ now: () => now });
};

const signup = async (name: string): Promise<Client> => {
  const c = new Client(server!.base);
  expect((await register(c, name, { password: 'segredo123', birthDate: '1990-01-01' })).status).toBe(200);
  return c;
};

const introFen = toFen(initialPosition('intro'));
const chapter = (extra: object = {}) => ({ name: 'Abertura', fen: introFen, orientation: 'white', ...extra });
const node = (move: string, extra: Partial<StudyNode> = {}): StudyNode => ({ move, comment: '', shapes: [], children: [], ...extra });

const createStudy = async (c: Client, visibility = 'unlisted', title = 'Defesa do Marechal') => {
  const res = await c.request<StudyView>('POST', '/api/studies', { title, description: 'Como proteger', visibility, chapter: chapter() });
  expect(res.status).toBe(200);
  return res.data;
};

describe('studies', () => {
  it('creates a study, saves a chapter with variations, comments and drawings, and keeps it to its author', async () => {
    await start();
    const author = await signup('Kite');
    const other = await signup('Palm');
    const study = await createStudy(author);
    expect(study).toMatchObject({ title: 'Defesa do Marechal', visibility: 'unlisted', owner: { name: 'Kite' }, mine: true, hidden: false });
    expect(study.chapters).toHaveLength(1);
    const chapterId = study.chapters[0]!.id;

    const root = {
      comment: 'O plano das brancas',
      shapes: [{ kind: 'square', square: 40, color: 'green' }],
      children: [
        node('e3e4', { comment: 'O lance principal', shapes: [{ kind: 'arrow', from: 22, to: 31, color: 'red' }], children: [node('e7e6')] }),
        node('c3c4'),
      ],
    };
    const legal = await author.request('POST', `/api/studies/${study.id}/chapters/${chapterId}`, { root });
    expect(legal.status).toBe(200);
    const saved = (await other.request<StudyChapter>('GET', `/api/studies/${study.id}/chapters/${chapterId}`)).data;
    expect(saved.root).toEqual(root);
    expect((await other.request<StudyView>('GET', `/api/studies/${study.id}`)).data.mine).toBe(false);

    // Only the author writes, and only legal, well-formed trees.
    expect((await other.request('POST', `/api/studies/${study.id}/chapters/${chapterId}`, { root })).data).toMatchObject({ code: 'notStudyOwner' });
    expect((await new Client(server!.base).request('POST', `/api/studies/${study.id}`, { title: 'x', visibility: 'private' })).status).toBe(401);
    const illegal = { comment: '', shapes: [], children: [node('e3e9')] };
    expect((await author.request('POST', `/api/studies/${study.id}/chapters/${chapterId}`, { root: illegal })).data).toMatchObject({ code: 'invalidChapter' });
    const twice = { comment: '', shapes: [], children: [node('e3e4'), node('e3e4')] };
    expect((await author.request('POST', `/api/studies/${study.id}/chapters/${chapterId}`, { root: twice })).data).toMatchObject({ code: 'invalidChapter' });
  });

  it('starts chapters from the start of every mode, the draft modes included, and from a position in the middle of a draft', async () => {
    await start();
    const author = await signup('Kite');
    const study = await createStudy(author);
    for (const mode of MODES) {
      const res = await author.request<StudyChapter>('POST', `/api/studies/${study.id}/chapters`, chapter({ name: mode, fen: toFen(initialPosition(mode)) }));
      expect(res.status).toBe(200);
    }
    // A draft played a few placements in, with variations, and its position used as the start of another chapter.
    const draft = initialPosition('advanced');
    const [first, second] = legalMoves(draft).map(moveToString);
    const afterFirst = applyMove(draft, parseMove(first!)!);
    const reply = moveToString(legalMoves(afterFirst)[0]!);
    const root = { comment: '', shapes: [], children: [node(first!, { children: [node(reply)] }), node(second!)] };
    const advanced = (await author.request<StudyChapter>('POST', `/api/studies/${study.id}/chapters`, chapter({ fen: toFen(draft), root }))).data;
    expect(advanced.root).toEqual(root);
    expect((await author.request('POST', `/api/studies/${study.id}/chapters`, chapter({ fen: toFen(afterFirst) }))).status).toBe(200);
    // The editor's check still applies to the rest: two Marshals of one side are never a start.
    const twoMarshals = toFen(initialPosition('intro')).replace('3GML3', '3GMM3');
    expect((await author.request('POST', `/api/studies/${study.id}/chapters`, chapter({ fen: twoMarshals }))).data).toMatchObject({ code: 'invalidChapter' });
  });

  it('allows eight arrows and eight painted squares per move, checked by the server', async () => {
    await start();
    const author = await signup('Kite');
    const study = await createStudy(author);
    const path = `/api/studies/${study.id}/chapters/${study.chapters[0]!.id}`;
    const squares = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'square', square: i, color: 'blue' }));
    const arrows = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'arrow', from: i, to: i + 9, color: 'orange' }));
    const save = (shapes: object[]) => author.request('POST', path, { root: { comment: '', shapes, children: [] } });
    expect((await save([...squares(8), ...arrows(8)])).status).toBe(200);
    expect((await save(squares(9))).data).toMatchObject({ code: 'invalidChapter' });
    expect((await save(arrows(9))).data).toMatchObject({ code: 'invalidChapter' });
    expect((await save([{ kind: 'square', square: 3, color: 'pink' }])).data).toMatchObject({ code: 'invalidChapter' });
    expect((await save([{ kind: 'arrow', from: 3, to: 3, color: 'red' }])).data).toMatchObject({ code: 'invalidChapter' });
    expect((await save([{ kind: 'square', square: 81, color: 'red' }])).data).toMatchObject({ code: 'invalidChapter' });
    expect((await save([...squares(1), ...squares(1)])).data).toMatchObject({ code: 'invalidChapter' });
  });

  it('refuses a chapter with too many moves', async () => {
    await start();
    const author = await signup('Kite');
    const study = await createStudy(author);
    // Moving the same piece back and forth makes a long legal line.
    let line: StudyNode | null = null;
    const moves = ['e3e4', 'e7e6', 'e4e3', 'e6e7'];
    for (let i = STUDY_NODES_MAX; i >= 0; i--) line = node(moves[i % 4]!, { children: line ? [line] : [] });
    const res = await author.request('POST', `/api/studies/${study.id}/chapters/${study.chapters[0]!.id}`, {
      root: { comment: '', shapes: [], children: [line] },
    });
    expect(res.data).toMatchObject({ code: 'chapterTooLarge' });
  });

  it('adds, reorders and deletes chapters, but never the last one', async () => {
    await start();
    const author = await signup('Kite');
    const study = await createStudy(author);
    const added = (await author.request<StudyChapter>('POST', `/api/studies/${study.id}/chapters`, chapter({ name: 'Meio-jogo', orientation: 'black' }))).data;
    expect(added).toMatchObject({ name: 'Meio-jogo', orientation: 'black', root: { children: [] } });
    expect((await author.request('POST', `/api/studies/${study.id}/chapters`, chapter({ fen: 'nonsense' }))).data).toMatchObject({ code: 'invalidChapter' });
    const moved = (await author.request<StudyView>('POST', `/api/studies/${study.id}/chapters/${added.id}/move`, { index: 0 })).data;
    expect(moved.chapters.map((c) => c.name)).toEqual(['Meio-jogo', 'Abertura']);
    const left = (await author.request<StudyView>('DELETE', `/api/studies/${study.id}/chapters/${added.id}`)).data;
    expect(left.chapters.map((c) => c.name)).toEqual(['Abertura']);
    expect((await author.request('DELETE', `/api/studies/${study.id}/chapters/${left.chapters[0]!.id}`)).data).toMatchObject({ code: 'lastChapter' });
  });

  it("lists public studies to everyone, keeps private ones to the author and lists a new account's public studies after a week", async () => {
    await start();
    const author = await signup('Kite');
    const anonymous = new Client(server!.base);
    // A week-old account's public study shows on its profile at once, and in the public list only once the week is over.
    const early = await createStudy(author, 'public', 'Cedo');
    // Only the author is told when it joins the list, since the date gives away how old the account is.
    expect(early.listedFrom).toBeGreaterThan(now + 6 * DAY_MS);
    expect((await anonymous.request<StudyView>('GET', `/api/studies/${early.id}`)).data.listedFrom).toBeNull();
    expect((await author.request<StudyList>('GET', '/api/studies?list=mine')).data.studies[0]!.listedFrom).toBe(early.listedFrom);
    expect((await anonymous.request<StudyList>('GET', '/api/studies')).data.studies).toEqual([]);
    expect((await anonymous.request<StudyList>('GET', '/api/studies?author=kite')).data.studies.map((s) => s.title)).toEqual(['Cedo']);
    expect((await author.request<StudyView>('POST', `/api/studies/${early.id}`, { title: 'Cedo', visibility: 'private' })).status).toBe(200);
    const hidden = await createStudy(author, 'private', 'Rascunho');
    const unlisted = await createStudy(author, 'unlisted', 'Pelo link');
    now += 7 * DAY_MS;
    const listed = await createStudy(author, 'public', 'Finais com o General');

    const list = (await anonymous.request<StudyList>('GET', '/api/studies')).data;
    expect(list.studies.map((s) => s.title)).toEqual(['Finais com o General']);
    expect((await anonymous.request<StudyList>('GET', '/api/studies?q=GENERAL')).data.studies).toHaveLength(1);
    expect((await anonymous.request<StudyList>('GET', '/api/studies?q=torre')).data.studies).toHaveLength(0);
    expect((await anonymous.request('GET', `/api/studies/${unlisted.id}`)).status).toBe(200);
    expect((await anonymous.request('GET', `/api/studies/${hidden.id}`)).data).toMatchObject({ code: 'studyNotFound' });
    expect((await anonymous.request('GET', `/api/studies/${hidden.id}/chapters/${hidden.chapters[0]!.id}`)).status).toBe(404);
    expect((await anonymous.request('GET', '/api/studies?list=mine')).status).toBe(401);

    const mine = (await author.request<StudyList>('GET', '/api/studies?list=mine')).data.studies;
    expect(mine.map((s) => s.title)).toEqual(['Finais com o General', 'Pelo link', 'Rascunho', 'Cedo']);
    expect(
      (await author.request<StudyView>('POST', `/api/studies/${listed.id}`, { title: 'Finais', description: '', visibility: 'private' })).data.visibility,
    ).toBe('private');
    expect((await anonymous.request<StudyList>('GET', '/api/studies')).data.studies).toEqual([]);
  });

  it('filters the public studies by the mode of their chapters, by topic and by author, and refuses unknown topics', async () => {
    await start();
    const kite = await signup('Kite');
    const palm = await signup('Palm');
    now += 7 * DAY_MS;
    const advancedFen = toFen(initialPosition('advanced'));
    const post = (c: Client, body: object) => c.request<StudyView>('POST', '/api/studies', { visibility: 'public', chapter: chapter(), ...body });
    const drafts = (await post(kite, { title: 'Drafts', topics: ['strategy', 'draft'], chapter: chapter({ fen: advancedFen }) })).data;
    expect(drafts).toMatchObject({ topics: ['draft', 'strategy'], modes: ['advanced'] });
    await post(kite, { title: 'Partida comentada', topics: ['games'] });
    await post(palm, { title: 'Regras', topics: ['rules'] });
    expect((await post(palm, { title: 'Demais', topics: ['games', 'draft', 'strategy', 'tactics'] })).data).toMatchObject({ code: 'invalidStudy' });
    expect((await post(palm, { title: 'Inventado', topics: ['memes'] })).data).toMatchObject({ code: 'invalidStudy' });

    const titles = async (query: string) =>
      (await new Client(server!.base).request<StudyList>('GET', `/api/studies?${query}`)).data.studies.map((s) => s.title).sort();
    expect(await titles('mode=advanced')).toEqual(['Drafts']);
    expect(await titles('mode=intro')).toEqual(['Partida comentada', 'Regras']);
    expect(await titles('topic=draft')).toEqual(['Drafts']);
    expect(await titles('author=kite')).toEqual(['Drafts', 'Partida comentada']);
    expect(await titles('author=kite&topic=games')).toEqual(['Partida comentada']);
    expect(await titles('author=nobody')).toEqual([]);

    expect(
      (await kite.request<StudyView>('POST', `/api/studies/${drafts.id}`, { title: 'Drafts', visibility: 'public', topics: ['tactics'] })).data,
    ).toMatchObject({
      topics: ['tactics'],
    });
    expect(await titles('topic=draft')).toEqual([]);
  });

  it('takes reports about a study and lets moderators hide or delete it, with a log entry', async () => {
    await start();
    const author = await signup('Kite');
    const reader = await signup('Palm');
    const mod = await signup('Netero');
    moderatorCommand(new Moderation(server!.app.db, Date.now), new Users(server!.app.db, Date.now), ['moderator', 'add', 'Netero']);
    const study = await createStudy(author);

    expect((await author.request('POST', '/api/reports', { studyId: study.id, reason: 'content', details: '' })).data).toMatchObject({
      code: 'cannotReportSelf',
    });
    expect((await reader.request('POST', '/api/reports', { studyId: 'missing1', reason: 'content', details: '' })).data).toMatchObject({
      code: 'studyNotFound',
    });
    expect((await reader.request('POST', '/api/reports', { studyId: study.id, reason: 'content', details: 'Desenho ofensivo' })).status).toBe(200);
    // A report about the study does not block a report about its author, and the other way round.
    expect((await reader.request('POST', '/api/reports', { username: 'Kite', reason: 'behavior', details: '' })).status).toBe(200);
    expect((await reader.request('POST', '/api/reports', { studyId: study.id, reason: 'content', details: '' })).data).toMatchObject({
      code: 'alreadyReported',
    });
    // A report on a chapter keeps the chapter and the move; a chapter of another study, or a made-up path, is dropped.
    const chapterId = study.chapters[0]!.id;
    expect((await reader.request('POST', '/api/reports', { studyId: study.id, chapterId, chapterPath: '0.1', reason: 'content', details: '' })).status).toBe(
      200,
    );
    expect(
      (await reader.request('POST', '/api/reports', { studyId: study.id, chapterId, chapterPath: '0.1', reason: 'content', details: '' })).data,
    ).toMatchObject({
      code: 'alreadyReported',
    });
    const other = await signup('Gon');
    const otherStudy = await createStudy(author);
    expect(
      (await other.request('POST', '/api/reports', { studyId: otherStudy.id, chapterId, chapterPath: 'x;drop', reason: 'content', details: '' })).status,
    ).toBe(200);
    const reports = (await mod.request<ReportView[]>('GET', '/api/mod/reports')).data;
    expect(reports.map((report) => [report.target.name, report.studyId, report.chapterId, report.chapterPath, report.reason])).toEqual([
      ['Kite', study.id, null, null, 'content'],
      ['Kite', null, null, null, 'behavior'],
      ['Kite', study.id, chapterId, '0.1', 'content'],
      ['Kite', otherStudy.id, null, null, 'content'],
    ]);

    expect((await reader.request('POST', `/api/mod/studies/${study.id}/hide`, { reason: 'x' })).status).toBe(403);
    expect((await mod.request('POST', `/api/mod/studies/${study.id}/hide`, { reason: 'Desenho ofensivo' })).status).toBe(200);
    expect((await reader.request('GET', `/api/studies/${study.id}`)).status).toBe(404);
    expect((await author.request<StudyView>('GET', `/api/studies/${study.id}`)).data.hidden).toBe(true);
    expect((await mod.request('GET', `/api/studies/${study.id}`)).status).toBe(200);
    expect((await mod.request('POST', `/api/mod/studies/${study.id}/hide`, { hidden: false, reason: 'Revisado' })).status).toBe(200);
    expect((await reader.request('GET', `/api/studies/${study.id}`)).status).toBe(200);

    // A private study stays with its author, even for the moderators.
    const own = await createStudy(author, 'private', 'Rascunho');
    expect((await mod.request('GET', `/api/studies/${own.id}`)).status).toBe(404);

    // Clearing a chapter's drawings keeps its moves and comments, tells the author and is logged.
    const drawn = `/api/studies/${study.id}/chapters/${chapterId}`;
    const shaped = {
      comment: 'Veja',
      shapes: [{ kind: 'square', square: 40, color: 'red' }],
      children: [node('e3e4', { shapes: [{ kind: 'arrow', from: 22, to: 31, color: 'red' }] })],
    };
    expect((await author.request('POST', drawn, { root: shaped })).status).toBe(200);
    expect((await reader.request('POST', `${drawn.replace('/api/studies', '/api/mod/studies')}/clear-drawings`, { reason: 'x' })).status).toBe(403);
    expect((await mod.request('POST', `/api/mod/studies/${study.id}/chapters/nothere1/clear-drawings`, { reason: 'x' })).status).toBe(404);
    expect((await mod.request('POST', `/api/mod/studies/${study.id}/chapters/${chapterId}/clear-drawings`, { reason: '' })).data).toMatchObject({
      code: 'reasonRequired',
    });
    expect((await mod.request('POST', `/api/mod/studies/${study.id}/chapters/${chapterId}/clear-drawings`, { reason: 'Desenho obsceno' })).status).toBe(200);
    const cleared = (await reader.request<StudyChapter>('GET', drawn)).data.root;
    expect(cleared).toMatchObject({ comment: 'Veja', shapes: [], children: [{ move: 'e3e4', shapes: [] }] });
    expect(server!.app.db.prepare("select subject from notices where kind = 'studyDrawingsCleared'").all()).toEqual([{ subject: study.title }]);

    expect((await mod.request('POST', `/api/mod/studies/${study.id}/delete`, { reason: 'Reincidente' })).status).toBe(200);
    expect((await author.request('GET', `/api/studies/${study.id}`)).status).toBe(404);
    const log = (await mod.request<ModLogEntry[]>('GET', '/api/mod/log')).data;
    expect(log.slice(0, 4).map((entry) => [entry.action, entry.target])).toEqual([
      ['deleteStudy', 'Kite'],
      ['clearDrawings', 'Kite'],
      ['unhideStudy', 'Kite'],
      ['hideStudy', 'Kite'],
    ]);
  });

  it("leaves a moderator's own study to the others, who can moderate it as any other", async () => {
    await start();
    const [mod, other] = [await signup('Netero'), await signup('Botobai')];
    const db = server!.app.db;
    for (const name of ['Netero', 'Botobai']) moderatorCommand(new Moderation(db, Date.now), new Users(db, Date.now), ['moderator', 'add', name]);
    const study = await createStudy(mod);
    const act = (c: Client, action: string) => c.request('POST', `/api/mod/studies/${study.id}/${action}`, { reason: 'Desenho' });
    const clear = `chapters/${study.chapters[0]!.id}/clear-drawings`;
    expect((await act(other, 'hide')).status).toBe(200);
    for (const action of ['hide', clear, 'delete']) expect((await act(mod, action)).data, action).toMatchObject({ code: 'ownCase' });
    expect((await mod.request('POST', `/api/mod/studies/${study.id}/hide`, { hidden: false, reason: 'x' })).data).toMatchObject({ code: 'ownCase' });
    for (const action of [clear, 'delete']) expect((await act(other, action)).status, action).toBe(200);
  });

  it('stores the start of a chapter one way, however it was written, so the filters by mode find it', async () => {
    await start();
    const kite = await signup('Kite');
    now += 8 * DAY_MS;
    const fields = introFen.split(' ');
    const written = [fields.join('\t'), `  ${fields.join('  ')} `];
    for (const [index, fen] of written.entries()) {
      const made = await kite.request<StudyView>('POST', '/api/studies', { title: `Um ${index}`, visibility: 'public', chapter: chapter({ fen }) });
      const { id, chapters, modes } = made.data;
      expect(modes).toEqual(['intro']);
      expect((await kite.request<StudyChapter>('GET', `/api/studies/${id}/chapters/${chapters[0]!.id}`)).data.fen).toBe(introFen);
    }
    const listed = async (mode: string) => (await kite.request<StudyList>('GET', `/api/studies?mode=${mode}`)).data.studies.length;
    expect([await listed('intro'), await listed('advanced')]).toEqual([2, 0]);
    // Anything after the position is not one.
    const more = { title: 'Um', visibility: 'public', chapter: chapter({ fen: `${introFen}  advanced |x` }) };
    expect(await kite.request('POST', '/api/studies', more)).toMatchObject({ status: 400, data: { code: 'invalidChapter' } });
  });

  it('finds titles whatever their case and accents, in every list', async () => {
    await start();
    const kite = await signup('Kite');
    now += 8 * DAY_MS;
    const study = await createStudy(kite, 'public', 'Início Rápido');
    await createStudy(kite, 'public', 'Finais');
    await kite.request('POST', `/api/studies/${study.id}/like`);
    const titles = async (query: string) => (await kite.request<StudyList>('GET', `/api/studies?${query}`)).data.studies.map(({ title }) => title);
    for (const list of ['', 'list=mine&', 'list=liked&'])
      for (const q of ['INÍCIO', 'inicio rap', 'íNiCiO']) expect(await titles(`${list}q=${encodeURIComponent(q)}`), `${list}${q}`).toEqual(['Início Rápido']);
    await kite.request('POST', `/api/studies/${study.id}`, { title: 'Ângulo', visibility: 'public' });
    expect(await titles('q=angulo')).toEqual(['Ângulo']);
    expect(await titles('q=inicio')).toEqual([]);
  });

  it('changes only what a request brings of a chapter, and adds none past the limit, however many arrive together', async () => {
    await start();
    const kite = await signup('Kite');
    const study = await createStudy(kite);
    const path = `/api/studies/${study.id}/chapters/${study.chapters[0]!.id}`;
    const root = { comment: '', shapes: [], children: [node('e3e4')] };
    await Promise.all([
      kite.request('POST', path, { root }),
      kite.request('POST', path, { name: 'Novo nome' }),
      kite.request('POST', path, { orientation: 'black' }),
    ]);
    expect((await kite.request<StudyChapter>('GET', path)).data).toMatchObject({ name: 'Novo nome', orientation: 'black', root });
    const added = await Promise.all(Array.from({ length: STUDY_CHAPTERS_MAX + 3 }, () => kite.request('POST', `/api/studies/${study.id}/chapters`, chapter())));
    expect(added.filter(({ status }) => status === 200)).toHaveLength(STUDY_CHAPTERS_MAX - 1);
    expect(added.filter(({ status }) => status === 409)).toHaveLength(4);
  });

  it("bounds the size of an account's chapters together, always letting one shrink", async () => {
    await start();
    const kite = await signup('Kite');
    const palm = await signup('Palm');
    const study = await createStudy(kite);
    const full = study.chapters[0]!.id;
    const big = (length: number) => JSON.stringify({ comment: 'x'.repeat(length), shapes: [], children: [] });
    const { db } = server!.app;
    // Filled in the database: through the site it takes hundreds of chapters.
    db.prepare('update study_chapters set tree = ? where id = ?').run(big(STUDIES_BYTES_MAX - 200), full);
    const root = { comment: 'y'.repeat(500), shapes: [], children: [] };

    const added = await kite.request('POST', `/api/studies/${study.id}/chapters`, chapter({ root }));
    expect(added).toMatchObject({ status: 409, data: { code: 'studiesFull' } });
    const another = { title: 'Outro', description: '', visibility: 'private', chapter: chapter({ root }) };
    expect(await kite.request('POST', '/api/studies', another)).toMatchObject({ status: 409, data: { code: 'studiesFull' } });
    expect((await palm.request('POST', '/api/studies', another)).status).toBe(200);

    // A small one still fits; growing it does not, and what is over the limit can always be made smaller.
    const small = (await kite.request<StudyChapter>('POST', `/api/studies/${study.id}/chapters`, chapter())).data;
    expect(await kite.request('POST', `/api/studies/${study.id}/chapters/${small.id}`, { root })).toMatchObject({ status: 409 });
    expect((await kite.request('POST', `/api/studies/${study.id}/chapters/${small.id}`, { name: 'Novo nome' })).status).toBe(200);
    db.prepare('update study_chapters set tree = ? where id = ?').run(big(STUDIES_BYTES_MAX + 1000), full);
    expect((await kite.request('POST', `/api/studies/${study.id}/chapters/${full}`, { root })).status).toBe(200);
    expect((await kite.request('POST', `/api/studies/${study.id}/chapters/${small.id}`, { root })).status).toBe(200);
  });

  it('stores titles and comments without control or hidden characters', async () => {
    await start();
    const kite = await signup('Kite');
    const study = await createStudy(kite, 'public', 'Torre\u202E alta\u0000');
    expect(study.title).toBe('Torre alta');
    const blank = { title: '\u3164\u200B', description: '', visibility: 'public', chapter: chapter() };
    expect(await kite.request('POST', '/api/studies', blank)).toMatchObject({ status: 400, data: { code: 'invalidStudy' } });
    const path = `/api/studies/${study.id}/chapters/${study.chapters[0]!.id}`;
    expect((await kite.request('POST', path, { root: { comment: 'Um\u2066a\nlinha', shapes: [], children: [] } })).status).toBe(200);
    expect((await kite.request<StudyChapter>('GET', path)).data.root.comment).toBe('Uma\nlinha');
  });

  it('reads the public list along its indexes', async () => {
    await start();
    const { db } = server!.app;
    const asked: string[] = [];
    const prepare = db.prepare.bind(db);
    db.prepare = (sql) => {
      asked.push(sql);
      return prepare(sql);
    };
    const studies = new Studies(db, () => now);
    studies.listed('', 1, 'updated');
    studies.listed('a', 1, 'liked', { mode: 'intro' });
    db.prepare = prepare;
    const plans = asked
      .filter((sql) => sql.startsWith('select studies.id'))
      .map((sql) => (prepare(`explain query plan ${sql}`).all() as Array<{ detail: string }>).map((step) => step.detail).join('; '));
    expect(plans).toHaveLength(2);
    expect(plans[0]).toContain('USING INDEX studies_listed');
    expect(plans[1]).toContain('USING INDEX studies_liked');
    for (const plan of plans) expect(plan).not.toContain('TEMP B-TREE');
  });

  it('exports the studies with the account data and deletes them with the account', async () => {
    await start();
    const author = await signup('Kite');
    const study = await createStudy(author);
    const exported = (await author.request<{ studies: Array<{ id: string; chapters: StudyChapter[] }> }>('GET', '/api/account/export')).data.studies;
    expect(exported.map((s) => [s.id, s.chapters.length])).toEqual([[study.id, 1]]);
    expect((await author.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    const left = server!.app.db.prepare('select (select count(*) from studies) as studies, (select count(*) from study_chapters) as chapters').get();
    expect(left).toEqual({ studies: 0, chapters: 0 });
  });
});

describe('study likes', () => {
  const like = (c: Client, id: string) => c.request<StudyLikes>('POST', `/api/studies/${id}/like`);
  const unlike = (c: Client, id: string) => c.request<StudyLikes>('DELETE', `/api/studies/${id}/like`);

  it('counts one like per player, takes it back, and asks for an account', async () => {
    await start();
    now -= 8 * DAY_MS;
    const author = await signup('Kite');
    const palm = await signup('Palm');
    now += 8 * DAY_MS;
    const study = await createStudy(author, 'public');
    expect(study).toMatchObject({ likes: 0, liked: false });

    expect((await like(palm, study.id)).data).toEqual({ likes: 1, liked: true });
    expect((await like(palm, study.id)).data).toEqual({ likes: 1, liked: true });
    expect((await like(author, study.id)).data).toEqual({ likes: 2, liked: true });
    expect((await palm.request<StudyView>('GET', `/api/studies/${study.id}`)).data).toMatchObject({ likes: 2, liked: true });
    expect((await unlike(palm, study.id)).data).toEqual({ likes: 1, liked: false });
    expect((await palm.request<StudyView>('GET', `/api/studies/${study.id}`)).data).toMatchObject({ likes: 1, liked: false });

    const anonymous = new Client(server!.base);
    expect((await anonymous.request<StudyView>('GET', `/api/studies/${study.id}`)).data).toMatchObject({ likes: 1, liked: false });
    expect((await like(anonymous, study.id)).status).toBe(401);
    expect((await anonymous.request('GET', '/api/studies?list=liked')).status).toBe(401);
  });

  it('lists the most liked first and keeps each player a list of the studies they like', async () => {
    await start();
    now -= 8 * DAY_MS;
    const author = await signup('Kite');
    const fans = [await signup('Palm'), await signup('Ikalgo'), await signup('Meleoron')];
    now += 8 * DAY_MS;
    const quiet = await createStudy(author, 'public', 'Pouco visto');
    const loved = await createStudy(author, 'public', 'Muito curtido');
    const liked = await createStudy(author, 'public', 'Curtido');
    now += 1000;
    const latest = await createStudy(author, 'public', 'Mais novo');
    for (const fan of fans) await like(fan, loved.id);
    await like(fans[0]!, liked.id);

    const titles = async (query: string, c: Client = author) => (await c.request<StudyList>('GET', `/api/studies${query}`)).data.studies.map((s) => s.title);
    expect(await titles('')).toEqual(['Mais novo', 'Curtido', 'Muito curtido', 'Pouco visto']);
    expect(await titles('?sort=liked')).toEqual(['Muito curtido', 'Curtido', 'Mais novo', 'Pouco visto']);
    expect(await titles('?sort=nonsense')).toEqual(await titles(''));
    expect((await author.request<StudyList>('GET', '/api/studies?sort=liked')).data.studies[0]).toMatchObject({ title: 'Muito curtido', likes: 3 });

    expect(await titles('?list=liked', fans[0])).toEqual(['Curtido', 'Muito curtido']);
    expect(await titles('?list=liked&q=muito', fans[0])).toEqual(['Muito curtido']);
    expect(await titles('?list=liked', fans[1])).toEqual(['Muito curtido']);
    expect(quiet.likes + latest.likes).toBe(0);
  });

  it('cannot like a study the player may not open, and leaves hidden ones out of the lists', async () => {
    await start();
    now -= 8 * DAY_MS;
    const author = await signup('Kite');
    const palm = await signup('Palm');
    now += 8 * DAY_MS;
    const draft = await createStudy(author, 'private', 'Rascunho');
    expect((await like(palm, draft.id)).data).toMatchObject({ code: 'studyNotFound' });
    const unlisted = await createStudy(author, 'unlisted', 'Pelo link');
    expect((await like(palm, unlisted.id)).data).toEqual({ likes: 1, liked: true });

    const study = await createStudy(author, 'public', 'Polêmico');
    await like(palm, study.id);
    server!.app.db.prepare('update studies set hidden = 1 where id = ?').run(study.id);
    expect((await palm.request<StudyList>('GET', '/api/studies?sort=liked')).data.studies).toEqual([]);
    expect((await palm.request<StudyList>('GET', '/api/studies?list=liked')).data.studies.map((s) => s.title)).toEqual(['Pelo link']);
    expect((await like(palm, study.id)).data).toMatchObject({ code: 'studyNotFound' });
  });

  it('exports the likes with the account and forgets them with the account or the study', async () => {
    await start();
    now -= 8 * DAY_MS;
    const author = await signup('Kite');
    const palm = await signup('Palm');
    const knuckle = await signup('Knuckle');
    now += 8 * DAY_MS;
    const study = await createStudy(author, 'public');
    const other = await createStudy(author, 'public', 'Outro');
    await like(palm, study.id);
    await like(knuckle, study.id);
    await like(knuckle, other.id);

    const data = (await palm.request<{ likedStudies: Array<{ study: string; likedAt: string }> }>('GET', '/api/account/export')).data;
    expect(data.likedStudies).toEqual([{ study: study.id, likedAt: new Date(now).toISOString() }]);

    expect((await palm.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
    expect((await author.request<StudyView>('GET', `/api/studies/${study.id}`)).data.likes).toBe(1);
    expect((await author.request('DELETE', `/api/studies/${other.id}`)).status).toBe(200);
    const left = server!.app.db.prepare('select count(*) as n from study_likes where study_id = ?').get(other.id) as { n: number };
    expect(left.n).toBe(0);
  });
});
