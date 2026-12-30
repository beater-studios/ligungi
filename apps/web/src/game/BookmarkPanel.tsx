// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BOOKMARK_NOTE_MAX, type BookmarkView } from '@ligungi/protocol';
import { useRef, useState } from 'preact/hooks';
import { LoadError } from '../components/LoadError.tsx';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { errorText, useT } from '../i18n/index.ts';
import { Field } from '../components/ui.tsx';

/**
 * The viewer's bookmark on a game (signed in only): a star that keeps it in their bookmarks, and once bookmarked a
 * private note, saved with its button or when the field loses focus.
 */
export const BookmarkPanel = ({ gameId }: { gameId: string }) => {
  const { data, error, reload } = useLoad(`bookmark ${gameId}`, () => api.get<BookmarkView>(`/api/games/${gameId}/bookmark`));
  if (error) return <LoadError error={error} onRetry={reload} />;
  return data && <Bookmark key={gameId} gameId={gameId} initial={data} />;
};

const Bookmark = ({ gameId, initial }: { gameId: string; initial: BookmarkView }) => {
  const t = useT();
  const [view, setView] = useState(initial);
  const [note, setNote] = useState(initial.note);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What the server has now. The requests follow one another, each starting from what the one before left. */
  const kept = useRef(initial);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const toggling = useRef(false);

  const send = (request: () => Promise<BookmarkView> | null, done: (answer: BookmarkView) => void): Promise<void> => {
    queue.current = queue.current.then(async () => {
      try {
        const answer = await request();
        if (!answer) return;
        kept.current = answer;
        setView(answer);
        setError(null);
        done(answer);
      } catch (err) {
        setError((err as Error).message);
      }
    });
    return queue.current;
  };

  const toggle = () => {
    if (toggling.current) return;
    toggling.current = true;
    setSaved(false);
    const path = `/api/games/${gameId}/bookmark`;
    void send(
      () => (kept.current.bookmarked ? api.delete<BookmarkView>(path) : api.post<BookmarkView>(path, { note })),
      (answer) => setNote(answer.note),
    ).then(() => {
      toggling.current = false;
    });
  };

  // Clicking the button also takes the focus from the field: the second save finds nothing left to send.
  const save = () =>
    void send(
      () => (kept.current.bookmarked && note.trim() !== kept.current.note ? api.post<BookmarkView>(`/api/games/${gameId}/bookmark`, { note }) : null),
      (answer) => {
        setNote((current) => (current === note ? answer.note : current));
        setSaved(true);
      },
    );

  const tooLong = note.length > BOOKMARK_NOTE_MAX;
  return (
    <div class="ligungi-bookmark">
      <button
        type="button"
        class={`button button-empty text ligungi-bookmark__star${view.bookmarked ? ' is-on' : ''}`}
        aria-pressed={view.bookmarked}
        title={view.bookmarked ? t.game.bookmarkRemove : t.game.bookmark}
        onClick={toggle}
      >
        <span aria-hidden="true">{view.bookmarked ? '★' : '☆'}</span> {view.bookmarked ? t.game.bookmarked : t.game.bookmark}
      </button>
      {view.bookmarked && (
        <form
          class="form3 ligungi-bookmark__note"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Field
            label={t.game.noteLabel}
            htmlFor={`note-${gameId}`}
            {...(tooLong ? { help: <span class="error">{errorText(t, 'invalidBookmarkNote')}</span> } : saved ? { help: t.game.noteSaved } : {})}
          >
            <textarea
              id={`note-${gameId}`}
              class="form-control"
              rows={3}
              placeholder={t.game.notePlaceholder}
              aria-invalid={tooLong}
              value={note}
              onInput={(event) => {
                setNote((event.target as HTMLTextAreaElement).value);
                setSaved(false);
              }}
              onBlur={() => !tooLong && save()}
            />
          </Field>
          {note.trim() !== view.note && (
            <button type="submit" class="button button-empty" disabled={tooLong}>
              {t.game.noteSave}
            </button>
          )}
        </form>
      )}
      {error && <p class="error">{error}</p>}
    </div>
  );
};
