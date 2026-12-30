// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { saveFile } from '../../core/saveFile.ts';
import { session } from '../../core/session.ts';
import { useStore } from '../../core/store.ts';
import { useT } from '../../i18n/index.ts';

/** Downloads the copy of the account's data. Fetched by the page, so a refusal is told instead of saved as the file. */
export const DataDownload = () => {
  const t = useT();
  const { user } = useStore(session);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      saveFile(await api.file('/api/account/export'), `ligungi-${user?.name ?? 'account'}.json`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" class="button button-empty ligungi-account__download" disabled={busy} onClick={() => void download()}>
        {t.account.dataDownload}
      </button>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
};
