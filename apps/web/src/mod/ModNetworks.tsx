// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { NETWORK_DAYS, type ModNetworks as ModNetworksView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { formatDate, useT } from '../i18n/index.ts';

/** The accounts seen on a network the player also used: a hint for the moderators, never the network itself. */
export const ModNetworks = ({ name }: { name: string }) => {
  const t = useT();
  const n = t.mod.networks;
  const [view, setView] = useState<ModNetworksView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setView(null);
    setError(null);
    api
      .get<ModNetworksView>(`/api/mod/users/${encodeURIComponent(name)}/networks`)
      .then(setView)
      .catch((err: Error) => setError(err.message));
  }, [name]);

  return (
    <section class="ligungi-mod-networks" aria-labelledby="mod-networks-title">
      <h3 id="mod-networks-title">{n.title}</h3>
      <p class="ligungi-notice">{n.help(NETWORK_DAYS)}</p>
      {error && <p class="error">{error}</p>}
      {view && !view.configured && <p class="ligungi-notice">{n.off}</p>}
      {view &&
        (view.accounts.length === 0 ? (
          <p>{n.none(view.networks)}</p>
        ) : (
          <>
            <p>{n.count(view.networks)}</p>
            <ol class="ligungi-mod-log">
              {view.accounts.map(({ user, networks, firstShared, lastShared }) => (
                <li key={user.id}>
                  <span class="ligungi-mod-log__head">
                    <a href={`/@/${user.name}`}>{user.name}</a>
                  </span>
                  <span class="ligungi-mod-log__details">{n.shared(networks)}</span>
                  <small>{n.when(formatDate(t, firstShared), formatDate(t, lastShared))}</small>
                </li>
              ))}
            </ol>
          </>
        ))}
    </section>
  );
};
