// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountSettings, PuzzleRankingRow, PuzzleRankingView, PuzzleStanding, RankingView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { CommunityNav } from '../players/CommunityNav.tsx';
import { Flag } from '../players/Flag.tsx';
import { RankingTabs } from './ranking/RankingTabs.tsx';

const accuracy = ({ solved, tries }: PuzzleRankingRow): number => Math.round((solved / tries) * 100);

/** One of the two tables: with the rating of each player, or only with what they solved. */
const Table = ({
  title,
  rows,
  me,
  rated = false,
}: {
  readonly title: string;
  readonly rows: readonly (PuzzleRankingRow & { readonly rating?: number })[];
  readonly me: string | null;
  readonly rated?: boolean;
}) => {
  const t = useT();
  const words = t.puzzleRanking;
  return (
    <section class="ligungi-card ligungi-ranking-page__table">
      <header class="ligungi-ranking-page__head">
        <h2>{title}</h2>
      </header>
      {rows.length === 0 ? (
        <p class="ligungi-notice ligungi-ranking-page__empty">{words.empty}</p>
      ) : (
        <ol class="ligungi-ranking-list">
          <li class="ligungi-ranking-row ligungi-ranking-row--head" aria-hidden="true">
            <span>#</span>
            <span>{t.ranking.player}</span>
            <span>{rated ? t.ranking.rating : words.solved}</span>
            <span>{rated ? words.solved : ''}</span>
            <span>{words.accuracy}</span>
          </li>
          {rows.map((row) => (
            <li key={row.user.id} class={`ligungi-ranking-row${row.user.id === me ? ' ligungi-ranking-row--me' : ''}`}>
              <span class={`ligungi-ranking-row__rank${row.rank <= 3 ? ` ligungi-ranking-row__rank--${row.rank}` : ''}`}>{row.rank}</span>
              <span class="ligungi-ranking-row__player">
                <a class="user-link" href={`/@/${row.user.name}`}>
                  {row.user.name}
                </a>
                <Flag country={row.country} />
                {row.user.id === me && <span class="ligungi-tag">{t.players.you}</span>}
              </span>
              <span class="ligungi-ranking-row__rating">
                <strong>{rated ? row.rating : row.solved}</strong>
              </span>
              <span class="ligungi-ranking-row__games">{rated ? row.solved : ''}</span>
              <span class="ligungi-ranking-row__record">{accuracy(row)}%</span>
              {/* Phones: the rest on one line under the name. */}
              <span class="ligungi-ranking-row__meta">{words.detail(row.solved, accuracy(row))}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

/** The viewer's own place, which only they see, and the button to be on the tables or leave them. */
const Yours = ({ you, onChange }: { readonly you: PuzzleStanding; readonly onChange: () => Promise<void> }) => {
  const t = useT();
  const words = t.puzzleRanking;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post<AccountSettings>('/api/account/settings', { puzzleRanking: !you.joined });
      await onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section class="ligungi-card ligungi-puzzle-ranking__yours">
      <h2>{words.yours}</h2>
      <p>{you.place !== null ? words.yourRating(you.joined, you.place, you.rating) : you.provisional ? words.provisional(you.rating) : words.away}</p>
      {you.solvedPlace !== null && <p>{words.yourSolved(you.joined, you.solvedPlace, you.solved)}</p>}
      <p class="ligungi-puzzle-ranking__note">{words.onlyYou}</p>
      <button type="button" class={`button${you.joined ? ' button-empty' : ''}`} disabled={busy} onClick={() => void choose()}>
        {you.joined ? words.leave : words.join}
      </button>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
};

/** The puzzle ranking: the ten best ratings and the ten who solved the most lately, among the players who chose to be on it. */
export const PuzzleRankingPage = () => {
  const t = useT();
  const words = t.puzzleRanking;
  const { user, loaded } = useStore(session);
  const [view, setView] = useState<PuzzleRankingView | null>(null);
  const [modes, setModes] = useState<RankingView['modes'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    api
      .get<PuzzleRankingView>('/api/ranking/puzzles')
      .then((next) => (setView(next), setError(null)))
      .catch((err: Error) => setError(err.message));

  useEffect(() => {
    void load();
    // Only for the numbers on the other tabs.
    api
      .get<RankingView>('/api/ranking')
      .then((ranking) => setModes(ranking.modes))
      .catch(() => {});
  }, [user?.id]);

  return (
    <main class="ligungi-page ligungi-ranking-page">
      <CommunityNav active="ranking" />
      <div class="ligungi-ranking-page__body">
        <RankingTabs active="puzzles" modes={modes} rule={words.rule} />
        <div class="ligungi-puzzle-ranking">
          <h1>{t.account.puzzleRankingTitle}</h1>
          {error && <p class="error">{error}</p>}
          {!view && !error && <p class="ligungi-notice">{t.common.loading}</p>}
          {view && (
            <>
              {view.you && <Yours you={view.you} onChange={load} />}
              {loaded && !user && <p class="ligungi-notice">{words.login}</p>}
              <Table title={words.byRating} rows={view.byRating} me={user?.id ?? null} rated />
              <Table title={words.bySolved} rows={view.bySolved} me={user?.id ?? null} />
            </>
          )}
        </div>
      </div>
    </main>
  );
};
