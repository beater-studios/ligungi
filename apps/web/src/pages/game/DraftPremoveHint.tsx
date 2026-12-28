// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'preact/hooks';
import { useT } from '../../i18n/index.ts';

const KEY = 'ligungi.draftPremoveHint';

const dismissed = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'dismissed';
  } catch {
    return false;
  }
};

/** Under the board's controls while a placement is queued, until the player says they got it: what will happen to the piece. */
export const DraftPremoveHint = () => {
  const { premoveHint, premoveHintOk } = useT().game.queue;
  const [hidden, setHidden] = useState(dismissed);
  if (hidden) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, 'dismissed');
    } catch {}
    setHidden(true);
  };
  return (
    <section class="ligungi-draft-queue">
      <p class="ligungi-draft-queue__hint">{premoveHint}</p>
      <div class="ligungi-draft-queue__actions">
        <button type="button" class="button button-empty" onClick={close}>
          {premoveHintOk}
        </button>
      </div>
    </section>
  );
};
