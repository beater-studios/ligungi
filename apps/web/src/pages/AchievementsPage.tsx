// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ACHIEVEMENTS, type AchievementsView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';
import { Achievement } from '../players/Achievement.tsx';
import { CommunityNav } from '../players/CommunityNav.tsx';

/** Every achievement, for anyone: how to get it, what it unlocks and how many players have it, with the viewer's own marked. */
export const AchievementsPage = () => {
  const t = useT();
  const words = t.achievements;
  const { user, loaded } = useStore(session);
  const [view, setView] = useState<AchievementsView | null>(null);
  // The list itself needs nothing from the server: without it, only the numbers are missing.
  useEffect(() => {
    api
      .get<AchievementsView>('/api/achievements')
      .then(setView)
      .catch(() => {});
  }, [user?.id]);
  return (
    <main class="ligungi-page">
      <CommunityNav active="achievements" />
      <section class="ligungi-card ligungi-achievements">
        <div class="ligungi-achievements__head">
          <h1>{words.title}</h1>
          {view?.yours && <span>{words.count(view.yours.length, ACHIEVEMENTS.length)}</span>}
        </div>
        <p>
          {words.intro} {loaded && (user ? <a href="/account">{words.choose}</a> : words.signIn)}
        </p>
        <ul>
          {ACHIEVEMENTS.map((id) => (
            <Achievement
              key={id}
              id={id}
              entry={view?.yours?.find((entry) => entry.id === id) ?? null}
              reward
              {...(view ? { players: view.players[id] } : {})}
            />
          ))}
        </ul>
      </section>
    </main>
  );
};
