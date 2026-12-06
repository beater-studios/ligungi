// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Crosstable as CrosstableData } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useT } from '../i18n/index.ts';

/**
 * The record between two players: each one's wins under their name, the draws between them, a bar of the shares, and
 * the latest results as W, D and L from the first player's side (the viewer's, when they are one of the two).
 */
export const CrosstableView = ({ data, allHref }: { data: CrosstableData; allHref?: string }) => {
  const t = useT();
  const c = t.crosstable;
  const [first, second] = data.users;
  const total = data.wins[0] + data.wins[1] + data.draws;
  const side = (index: 0 | 1) => (
    <div class={`ligungi-crosstable__side${index === 1 ? ' ligungi-crosstable__side--end' : ''}`}>
      <a href={`/@/${data.users[index].name}`}>{data.users[index].name}</a>
      <strong>{data.wins[index]}</strong>
      <span>{c.winsLabel(data.wins[index])}</span>
    </div>
  );
  return (
    <section class="ligungi-card ligungi-crosstable">
      <div class="ligungi-crosstable__head">
        <h2>{c.title}</h2>
        <span>{c.games(total)}</span>
      </div>
      <div class="ligungi-crosstable__score">
        {side(0)}
        <span class="ligungi-crosstable__draws">{c.draws(data.draws)}</span>
        {side(1)}
      </div>
      <div class="ligungi-crosstable__bar" aria-hidden="true">
        {data.wins[0] > 0 && <span class="is-win" style={{ flexGrow: data.wins[0] }} />}
        {data.draws > 0 && <span class="is-draw" style={{ flexGrow: data.draws }} />}
        {data.wins[1] > 0 && <span class="is-loss" style={{ flexGrow: data.wins[1] }} />}
      </div>
      <p class="ligungi-crosstable__label" id={`crosstable-${first.id}-${second.id}`}>
        {c.recentOf(first.name)}
      </p>
      <ol class="ligungi-crosstable__recent" aria-labelledby={`crosstable-${first.id}-${second.id}`}>
        {data.recent.map((game) => {
          const result = game.winner === null ? 'draw' : game.winner === 0 ? 'win' : 'loss';
          const label = game.winner === null ? c.draw : c.win(data.users[game.winner].name);
          return (
            <li key={game.id}>
              <a class={`is-${result}`} href={`/${game.id}`} title={label} aria-label={label}>
                <span aria-hidden="true">{result === 'draw' ? c.drawShort : result === 'win' ? c.winShort : c.lossShort}</span>
              </a>
            </li>
          );
        })}
      </ol>
      {allHref && (
        <a class="ligungi-crosstable__all" href={allHref}>
          {c.all}
        </a>
      )}
    </section>
  );
};

/**
 * Loads and shows the record between two players, from `a`'s side; nothing while they never finished a game together.
 * `version` reloads it, so a game page shows the new result once the game ends.
 */
export const Crosstable = ({ a, b, version, allHref }: { a: string; b: string; version?: string; allHref?: string }) => {
  const pair = `${a}/${b}`;
  const [loaded, setLoaded] = useState<{ pair: string; data: CrosstableData } | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .get<CrosstableData>(`/api/crosstable/${encodeURIComponent(a)}/${encodeURIComponent(b)}`)
      .then((data) => alive && setLoaded({ pair, data }))
      .catch(() => alive && setLoaded(null));
    return () => {
      alive = false;
    };
  }, [pair, version]);
  // Another pair's record never shows while this one loads (moving from one game or profile to the next).
  const data = loaded?.pair === pair ? loaded.data : null;
  if (!data || data.wins[0] + data.wins[1] + data.draws === 0) return null;
  return <CrosstableView data={data} {...(allHref ? { allHref } : {})} />;
};
