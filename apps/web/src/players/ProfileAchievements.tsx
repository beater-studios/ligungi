// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ACHIEVEMENTS, type AchievementId, type UserProfile } from '@ligungi/protocol';
import { Disclosure } from '../components/ui.tsx';
import { useT } from '../i18n/index.ts';
import { Achievement } from './Achievement.tsx';

/**
 * A player's achievements, each with its picture. On one's own profile the ones still to earn are folded below, with how
 * to get them; on someone else's, only what they have.
 */
export const ProfileAchievements = ({ profile, own }: { readonly profile: Pick<UserProfile, 'achievements'>; readonly own: boolean }) => {
  const t = useT();
  const words = t.achievements;
  const { achievements } = profile;
  if (!own && achievements.length === 0) return null;
  const usual = achievements.filter(({ id }) => (ACHIEVEMENTS as readonly AchievementId[]).includes(id));
  const left = ACHIEVEMENTS.filter((id) => !achievements.some((entry) => entry.id === id));
  return (
    <section class="ligungi-card ligungi-achievements">
      <div class="ligungi-achievements__head">
        <h2>{words.title}</h2>
        <span>
          {words.count(usual.length, ACHIEVEMENTS.length)} · <a href="/achievements">{words.seeAll}</a>
        </span>
      </div>
      {own && (
        <p>
          {words.intro} <a href="/account">{words.choose}</a>
        </p>
      )}
      {achievements.length > 0 && (
        <ul>
          {achievements.map((entry) => (
            <Achievement key={entry.id} id={entry.id} entry={entry} reward={own} />
          ))}
        </ul>
      )}
      {own && left.length > 0 && (
        <Disclosure title={words.toEarn} badge={left.length}>
          <ul>
            {left.map((id) => (
              <Achievement key={id} id={id} entry={null} reward dimmed />
            ))}
          </ul>
        </Disclosure>
      )}
    </section>
  );
};
