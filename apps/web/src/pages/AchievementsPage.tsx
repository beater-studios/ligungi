// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ACHIEVEMENTS, HOLIDAY_ACHIEVEMENTS, HOLIDAYS, MILESTONE_ACHIEVEMENTS, type AchievementId, type AchievementsView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { serverNow } from '../core/serverClock.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { holiday } from '../holiday/holiday.ts';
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
  const items = (ids: readonly AchievementId[]) =>
    ids.map((id) => (
      <Achievement key={id} id={id} entry={view?.yours?.find((entry) => entry.id === id) ?? null} reward {...(view ? { players: view.players[id] } : {})} />
    ));
  // A surprise until the holidays begin; afterwards they stay listed, for those who earned them.
  const revealed = useStore(holiday) !== null || serverNow() >= HOLIDAYS.from;
  const usual = view?.yours?.filter(({ id }) => (ACHIEVEMENTS as readonly AchievementId[]).includes(id)) ?? [];
  return (
    <main class="ligungi-page">
      <CommunityNav active="achievements" />
      <section class="ligungi-card ligungi-achievements">
        <div class="ligungi-achievements__head">
          <h1>{words.title}</h1>
          {view?.yours && <span>{words.count(usual.length, ACHIEVEMENTS.length)}</span>}
        </div>
        <p>
          {words.intro} {loaded && (user ? <a href="/account">{words.choose}</a> : words.signIn)}
        </p>
        <ul>{items(ACHIEVEMENTS)}</ul>
        <h2>{words.milestones}</h2>
        <p>{words.milestonesNote}</p>
        <ul>{items(MILESTONE_ACHIEVEMENTS)}</ul>
        {revealed && (
          <>
            <h2>{t.holiday.achievements}</h2>
            <p>{t.holiday.achievementsNote}</p>
            <ul>{items(HOLIDAY_ACHIEVEMENTS)}</ul>
          </>
        )}
      </section>
    </main>
  );
};
