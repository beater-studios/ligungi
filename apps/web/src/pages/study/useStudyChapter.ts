// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parseFen, type Color } from '@ligungi/engine';
import { chapterFits, type StudyChapter, type StudyRoot, type StudyView } from '@ligungi/protocol';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { useLoad } from '../../core/load.ts';
import { useStore } from '../../core/store.ts';
import { errorText, useT } from '../../i18n/index.ts';
import { forgetEdit, saveNow, saveSoon, saveState, unsavedRoot } from '../../study/chapterSaves.ts';
import { nodeAt, positionAt, type Path } from '../../study/studyTree.ts';

/**
 * A study and its open chapter (`wanted`, or the first one): loading them, the point of the chapter shown, and the
 * author's edits, saved shortly after the last change (`chapterSaves.ts`). `onNotice` tells that an edit does not fit.
 */
export const useStudyChapter = (id: string, wanted: string | null, onNotice: (text: string) => void) => {
  const t = useT();
  const { data: study, error: failed, reload, set } = useLoad(id, () => api.get<StudyView>(`/api/studies/${id}`));
  const setStudy = (next: StudyView) => set(() => next);
  const [chapter, setChapter] = useState<StudyChapter | null>(null);
  const [root, setRoot] = useState<StudyRoot | null>(null);
  const [path, setPath] = useState<Path>([]);
  const [orientation, setOrientation] = useState<Color>('white');

  const chapterId = study ? (study.chapters.find((c) => c.id === wanted) ?? study.chapters[0])?.id : undefined;
  const editable = study?.mine === true;
  const chapterPath = `/api/studies/${id}/chapters/${chapterId}`;
  const loaded = useLoad(chapterId ? chapterPath : null, async () => {
    // An edit saved while the chapter was on its way may be missing from the answer.
    const unsaved = unsavedRoot(chapterPath);
    const opened = await api.get<StudyChapter>(chapterPath);
    return { ...opened, root: unsavedRoot(chapterPath) ?? unsaved ?? opened.root };
  });

  useEffect(() => {
    if (!chapterId) return;
    // Leaving a chapter, or the study, saves it at once.
    return () => void saveNow();
  }, [id, chapterId]);

  useEffect(() => {
    const opened = loaded.data;
    if (!opened) return;
    setChapter(opened);
    setRoot(opened.root);
    // A link can open the chapter at a move (`?move=0.1.0`), as a moderator's link to a report does.
    const move = (new URLSearchParams(window.location.search).get('move') ?? '').split('.').filter(Boolean).map(Number);
    setPath(move.length > 0 && move.every(Number.isInteger) && nodeAt(opened.root, move) ? move : []);
    setOrientation(opened.orientation);
  }, [loaded.data]);

  const start = useMemo(() => (chapter ? parseFen(chapter.fen) : null), [chapter]);
  const tree = chapter?.id === chapterId ? root : null;
  const position = useMemo(() => (start && tree ? positionAt(start, tree, path) : null), [start, tree, path]);
  const node = tree ? (nodeAt(tree, path) ?? tree) : null;

  /** Applies an edit of the author and saves it shortly after, unless it would make the chapter too big. */
  const edit = (next: StudyRoot, nextPath: Path = path) => {
    if (!chapter || !study) return;
    if (!chapterFits(next)) return onNotice(errorText(t, 'chapterTooLarge'));
    setRoot(next);
    setPath(nextPath);
    saveSoon(`/api/studies/${study.id}/chapters/${chapter.id}`, next);
  };

  return {
    study,
    setStudy,
    failed: study ? null : failed,
    reload,
    /** Why the open chapter is not on the page. */
    chapterFailed: loaded.data ? null : loaded.error,
    reloadChapter: loaded.reload,
    chapterId,
    chapter,
    setChapter,
    root,
    setRoot,
    path,
    setPath,
    orientation,
    setOrientation,
    saveState: useStore(saveState),
    editable,
    start,
    tree,
    position,
    node,
    edit,
    editTo: (next: { root: StudyRoot; path: Path }) => edit(next.root, next.path),
    /** Forgets the unsaved edit, for a chapter that no longer exists. */
    discard: () => forgetEdit(chapterPath),
  };
};
