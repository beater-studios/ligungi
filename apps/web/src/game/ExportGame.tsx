// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from 'preact/hooks';
import { inActivity, openExternal } from '../discord/activity.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { SITE_URL } from '../source.ts';
import { Modal } from '../components/Modal.tsx';
import { useCopy } from '../core/hooks.ts';

/**
 * Where the record comes from: a game kept by the server, or one played in the browser (against the computer, on the
 * analysis board), written when the dialog opens.
 */
export type ExportSource = { readonly gameId: string } | { readonly record: () => string; readonly fileName: string };

/** The game record in a dialog, to copy or save as a file, instead of a raw text page in a new tab. */
export const ExportGame = (source: ExportSource) => {
  const t = useT();
  const g = t.game;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { copied, copy, reset } = useCopy();
  const path = 'gameId' in source ? `/api/games/${source.gameId}/export` : null;
  const fileName = 'gameId' in source ? `ligungi-${source.gameId}.txt` : source.fileName;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setText(null);
    setFailed(false);
    reset();
    if (!path) {
      if (!('gameId' in source)) setText(source.record());
      return;
    }
    fetch(path)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((record) => live && setText(record))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [open, path]);


  const download = () => {
    // Discord's frame cannot save files, so inside the Activity a server game's record opens in the player's browser.
    if (inActivity) return path ? openExternal(`${SITE_URL}${path}`) : undefined;
    if (text === null) return;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <button type="button" class="button button-empty text ligungi-export" data-icon={icons.Download} onClick={() => setOpen(true)}>
        {g.export}
      </button>
      {open && (
        <Modal title={g.exportTitle} onClose={() => setOpen(false)}>
          <p class="ligungi-export__help">{g.exportHelp}</p>
          {failed ? (
            <p class="error" role="alert">
              {t.genericError}
            </p>
          ) : (
            <textarea
              class="form-control ligungi-export__text"
              readOnly
              rows={12}
              spellcheck={false}
              aria-label={g.exportTitle}
              value={text ?? t.common.loading}
              onFocus={(event) => (event.target as HTMLTextAreaElement).select()}
            />
          )}
          <div class="ligungi-export__actions">
            <button type="button" class="button" disabled={text === null} onClick={() => text !== null && void copy(text)}>
              {copied ? g.exportCopied : g.exportCopy}
            </button>
            <button
              type="button"
              class="button button-empty text"
              disabled={inActivity ? !path : text === null}
              data-icon={icons.Download}
              onClick={download}
            >
              {g.exportDownload}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
};
