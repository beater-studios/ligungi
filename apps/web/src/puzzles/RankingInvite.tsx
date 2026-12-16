// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountSettings } from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useT } from '../i18n/index.ts';

/**
 * Asked once, after solving a puzzle that puts the player among the first: whether they want to be on the puzzle
 * ranking. Either answer is kept on the account, so the question does not come back.
 */
export const RankingInvite = ({ place }: { readonly place: number }) => {
  const t = useT();
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = async (puzzleRanking: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setAnswer((await api.post<AccountSettings>('/api/account/settings', { puzzleRanking })).puzzleRanking);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (answer === false) return null;
  return (
    <div class="ligungi-puzzle__invite" role="status">
      {answer ? (
        <p>
          {t.puzzleRanking.joinedNow} <a href="/ranking/puzzles">{t.puzzleRanking.see}</a>
        </p>
      ) : (
        <>
          <p>{t.puzzleRanking.invite(place)}</p>
          <button type="button" class="button" disabled={busy} onClick={() => void choose(true)}>
            {t.puzzleRanking.join}
          </button>
          <button type="button" class="button button-empty" disabled={busy} onClick={() => void choose(false)}>
            {t.puzzleRanking.decline}
          </button>
        </>
      )}
      {error && <p class="error">{error}</p>}
    </div>
  );
};
