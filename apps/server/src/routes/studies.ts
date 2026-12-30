// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AppDeps } from '../app.ts';
import {
  isOrientation,
  STUDIES_BYTES_MAX,
  STUDIES_MAX,
  STUDY_CHAPTER_NAME_MAX,
  STUDY_CHAPTERS_MAX,
  STUDY_QUERY_MAX,
  studyStart,
  studyName,
  studyNotes,
  STUDY_DESCRIPTION_MAX,
  STUDY_TITLE_MAX,
  emptyRoot,
  isStudyTopic,
  isStudyVisibility,
  parseStudyRoot,
  parseStudyTopics,
  STUDY_SORTS,
  type StudyList,
  type StudyRoot,
} from '@ligungi/protocol';
import { MODES, parseFen, toFen } from '@ligungi/engine';
import { HttpError, intParam, sendJson, type Router, type Context } from '../http.ts';
import { requireUser } from './guards.ts';
import type { ChapterChanges, ChapterInput, StudyRecord } from '../studies.ts';

const checkedRoot = (start: Parameters<typeof parseStudyRoot>[0], value: unknown): StudyRoot => {
  const root = value === undefined ? emptyRoot() : parseStudyRoot(start, value);
  if (root === 'tooLarge') throw new HttpError('chapterTooLarge');
  if (!root) throw new HttpError('invalidChapter');
  return root;
};

const treeBytes = (root: StudyRoot): number => Buffer.byteLength(JSON.stringify(root));

const chapterInput = (value: unknown): ChapterInput => {
  if (typeof value !== 'object' || value === null) throw new HttpError('invalidChapter');
  const { name, fen, orientation, root } = value as Record<string, unknown>;
  const text = studyName(name, STUDY_CHAPTER_NAME_MAX);
  const start = studyStart(fen);
  if (text === null || !start || !isOrientation(orientation)) throw new HttpError('invalidChapter');
  return { name: text, fen: toFen(start), orientation, root: checkedRoot(start, root) };
};

/** Studies and their chapters. */
export const registerStudiesRoutes = (router: Router, deps: AppDeps): void => {
  const { moderation, statsIpLimiter, studies, studyLimiter, users } = deps;

  /** A study the viewer may open; one they may not is reported as missing, so its existence does not leak. */
  const readableStudy = (ctx: Context): StudyRecord => {
    const study = studies.get(ctx.params.id!);
    if (!study || !studies.canRead(study, ctx.session.userId, moderation.isModerator(ctx.session.userId))) throw new HttpError('studyNotFound');
    return study;
  };

  /**
   * A study the signed-in user wrote and is about to change. A route with a body reads it before this: the study may
   * change while it arrives.
   */
  const ownStudy = (ctx: Context): StudyRecord => {
    const userId = requireUser(ctx);
    if (!studyLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
    const study = readableStudy(ctx);
    if (study.ownerId !== userId) throw new HttpError('notStudyOwner');
    return study;
  };

  /** Refuses a tree that takes the account's chapters over their size together; one no bigger than it was always fits. */
  const checkRoom = (ownerId: string, root: StudyRoot, replaced?: StudyRoot): void => {
    const size = treeBytes(root);
    const before = replaced ? treeBytes(replaced) : 0;
    if (size > before && studies.bytes(ownerId) - before + size > STUDIES_BYTES_MAX) throw new HttpError('studiesFull');
  };

  /** Title, description, visibility and topics of a study. */
  const studyFields = (body: Record<string, unknown>) => {
    const title = studyName(body.title, STUDY_TITLE_MAX);
    const description = studyNotes(body.description ?? '', STUDY_DESCRIPTION_MAX);
    const topics = parseStudyTopics(body.topics ?? []);
    const { visibility } = body;
    if (title === null || description === null || topics === null || !isStudyVisibility(visibility)) throw new HttpError('invalidStudy');
    return { title, description, visibility, topics };
  };

  router
    .add('GET', '/api/studies', (ctx) => {
      if (!statsIpLimiter.allow(ctx.ipKey)) throw new HttpError('tooManyAttempts');
      const params = ctx.url.searchParams;
      const query = (params.get('q') ?? '').trim().slice(0, STUDY_QUERY_MAX);
      if (params.get('list') === 'mine') {
        const list: StudyList = { studies: studies.byOwner(requireUser(ctx), query), more: false };
        sendJson(ctx.res, 200, list);
        return;
      }
      if (params.get('list') === 'liked') {
        const list: StudyList = { studies: studies.likedBy(requireUser(ctx), query), more: false };
        sendJson(ctx.res, 200, list);
        return;
      }
      const page = intParam(params, 'page', 1, 1000, 1);
      const sort = STUDY_SORTS.find((value) => value === params.get('sort')) ?? 'updated';
      const mode = MODES.find((value) => value === params.get('mode'));
      const topic = params.get('topic');
      const authorName = params.get('author');
      const author = authorName ? users.findByName(authorName) : undefined;
      // An author that does not exist has no studies, rather than every study.
      if (authorName && !author) {
        sendJson(ctx.res, 200, { studies: [], more: false } satisfies StudyList);
        return;
      }
      const list: StudyList = studies.listed(query, page, sort, {
        ...(mode ? { mode } : {}),
        ...(isStudyTopic(topic) ? { topic } : {}),
        ...(author ? { ownerId: author.id } : {}),
      });
      sendJson(ctx.res, 200, list);
    })
    .add('POST', '/api/studies', async (ctx) => {
      const userId = requireUser(ctx);
      if (!studyLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      const body = (await ctx.body()) as Record<string, unknown>;
      const fields = studyFields(body);
      if (studies.count(userId) >= STUDIES_MAX) throw new HttpError('tooManyStudies');
      const chapter = chapterInput(body.chapter);
      checkRoom(userId, chapter.root);
      const id = studies.create(userId, fields.title, fields.description, fields.visibility, fields.topics, chapter);
      sendJson(ctx.res, 200, studies.view(studies.get(id)!, userId));
    })
    .add('GET', '/api/studies/:id', (ctx) => {
      sendJson(ctx.res, 200, studies.view(readableStudy(ctx), ctx.session.userId));
    })
    .add('POST', '/api/studies/:id', async (ctx) => {
      const body = (await ctx.body()) as Record<string, unknown>;
      const study = ownStudy(ctx);
      const fields = studyFields(body);
      studies.update(study.id, fields.title, fields.description, fields.visibility, fields.topics);
      sendJson(ctx.res, 200, studies.view(studies.get(study.id)!, study.ownerId));
    })
    .add('DELETE', '/api/studies/:id', (ctx) => {
      studies.delete(ownStudy(ctx).id);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/studies/:id/like', (ctx) => {
      const userId = requireUser(ctx);
      if (!studyLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      sendJson(ctx.res, 200, studies.setLiked(userId, readableStudy(ctx).id, true));
    })
    .add('DELETE', '/api/studies/:id/like', (ctx) => {
      const userId = requireUser(ctx);
      if (!studyLimiter.allow(userId)) throw new HttpError('tooManyAttempts');
      sendJson(ctx.res, 200, studies.setLiked(userId, readableStudy(ctx).id, false));
    })
    .add('GET', '/api/studies/:id/chapters/:chapter', (ctx) => {
      const chapter = studies.chapter(readableStudy(ctx).id, ctx.params.chapter!);
      if (!chapter) throw new HttpError('chapterNotFound');
      sendJson(ctx.res, 200, chapter);
    })
    .add('POST', '/api/studies/:id/chapters', async (ctx) => {
      const body = await ctx.body();
      const study = ownStudy(ctx);
      if (study.chapters >= STUDY_CHAPTERS_MAX) throw new HttpError('tooManyChapters');
      const chapter = chapterInput(body);
      checkRoom(study.ownerId, chapter.root);
      sendJson(ctx.res, 200, studies.addChapter(study.id, chapter));
    })
    .add('POST', '/api/studies/:id/chapters/:chapter', async (ctx) => {
      const { name, orientation, root } = (await ctx.body()) as Record<string, unknown>;
      const study = ownStudy(ctx);
      const current = studies.chapter(study.id, ctx.params.chapter!);
      if (!current) throw new HttpError('chapterNotFound');
      const text = name === undefined ? undefined : studyName(name, STUDY_CHAPTER_NAME_MAX);
      if (text === null || (orientation !== undefined && !isOrientation(orientation))) throw new HttpError('invalidChapter');
      const changes: ChapterChanges = {
        ...(text === undefined ? {} : { name: text }),
        ...(orientation === undefined ? {} : { orientation }),
        // The stored start was checked when the chapter was made; checks added since must not lock an older chapter.
        ...(root === undefined ? {} : { root: checkedRoot(parseFen(current.fen), root) }),
      };
      if (changes.root) checkRoom(study.ownerId, changes.root, current.root);
      studies.updateChapter(study.id, current.id, changes);
      sendJson(ctx.res, 200, { ok: true });
    })
    .add('POST', '/api/studies/:id/chapters/:chapter/move', async (ctx) => {
      const { index } = (await ctx.body()) as { index?: unknown };
      const study = ownStudy(ctx);
      if (!studies.chapter(study.id, ctx.params.chapter!)) throw new HttpError('chapterNotFound');
      if (!Number.isInteger(index)) throw new HttpError('invalidChapter');
      studies.moveChapter(study.id, ctx.params.chapter!, index as number);
      sendJson(ctx.res, 200, studies.view(studies.get(study.id)!, study.ownerId));
    })
    .add('DELETE', '/api/studies/:id/chapters/:chapter', (ctx) => {
      const study = ownStudy(ctx);
      if (!studies.chapter(study.id, ctx.params.chapter!)) throw new HttpError('chapterNotFound');
      if (study.chapters <= 1) throw new HttpError('lastChapter');
      studies.deleteChapter(study.id, ctx.params.chapter!);
      sendJson(ctx.res, 200, studies.view(studies.get(study.id)!, study.ownerId));
    });
};
