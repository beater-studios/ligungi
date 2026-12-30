// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { refusedForGood } from '../core/api.ts';
import { useT } from '../i18n/index.ts';

/** What failed to load, where it would be, with a button to ask again unless that would change nothing. */
export const LoadError = ({ error, onRetry }: { readonly error: Error; readonly onRetry: () => void }) => {
  const t = useT();
  return (
    <div class="ligungi-load-error" role="alert">
      <p class="error">{error.message}</p>
      {!refusedForGood(error) && (
        <button type="button" class="button button-empty" onClick={onRetry}>
          {t.connection.retry}
        </button>
      )}
    </div>
  );
};
