// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ACHIEVEMENTS, type AchievementId, type Emblem, type UserProfile } from '@ligungi/protocol';
import { EmblemPicture } from '../emblems/Emblem.tsx';
import { formatDate, useT } from '../i18n/index.ts';

/** Each achievement's own picture, the same for everyone, with what it unlocks in it. */
export const ACHIEVEMENT_PICTURES: Readonly<Record<AchievementId, Emblem>> = {
  arenaChampion: { symbol: 'tiger', color: 'gold', pattern: 'plain', frame: 'gold' },
  arenaSecond: { symbol: 'wave', color: 'teal', pattern: 'waves', frame: 'silver' },
  arenaThird: { symbol: 'owl', color: 'moss', pattern: 'stars', frame: 'bronze' },
  seasonChampion: { symbol: 'phoenix', color: 'carmine', pattern: 'waves', frame: 'plain' },
  unstoppable: { symbol: 'flame', color: 'saffron', pattern: 'plain', frame: 'plain' },
  dragon: { symbol: 'dragon', color: 'indigo', pattern: 'waves', frame: 'plain' },
  giantSlayer: { symbol: 'beetle', color: 'moss', pattern: 'plain', frame: 'plain' },
  traitor: { symbol: 'fox', color: 'plum', pattern: 'scales', frame: 'braided' },
  shadow: { symbol: 'moon', color: 'night', pattern: 'plain', frame: 'plain' },
  steady: { symbol: 'bamboo', color: 'sand', pattern: 'plain', frame: 'double' },
};

/**
 * A player's achievements, each with its picture. On one's own profile the ones still to
 * earn are listed too, with how to get them; on someone else's, only what they have.
 */
export const ProfileAchievements = ({ profile, own }: { readonly profile: Pick<UserProfile, 'achievements'>; readonly own: boolean }) => {
  const t = useT();
  const words = t.achievements;
  const { achievements } = profile;
  if (!own && achievements.length === 0) return null;
  const earned = new Map(achievements.map((entry) => [entry.id, entry]));
  const shown = [...ACHIEVEMENTS].filter((id) => own || earned.has(id)).sort((a, b) => Number(earned.has(b)) - Number(earned.has(a)));
  return (
    <section class="ligungi-card ligungi-achievements">
      <div class="ligungi-achievements__head">
        <h2>{words.title}</h2>
        <span>{words.count(achievements.length, ACHIEVEMENTS.length)}</span>
      </div>
      {own && (
        <p>
          {words.intro} <a href="/account">{words.choose}</a>
        </p>
      )}
      <ul>
        {shown.map((id) => {
          const entry = earned.get(id);
          const item = words.list[id];
          return (
            <li key={id} class={entry ? undefined : 'is-locked'}>
              <EmblemPicture emblem={ACHIEVEMENT_PICTURES[id]} size={56} />
              <span>
                <strong>{item.title}</strong>
                <span>{item.how}</span>
                {own && <small>{words.reward(item.reward)}</small>}
                {entry ? (
                  <small>
                    {formatDate(t, entry.at)}
                    {entry.game && (
                      <>
                        {' · '}
                        <a href={`/${entry.game}`}>{words.game}</a>
                      </>
                    )}
                  </small>
                ) : (
                  // The gray picture says it to whoever sees it.
                  <span class="ligungi-sr-only">{words.locked}</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
