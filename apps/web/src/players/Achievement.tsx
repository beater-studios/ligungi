// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AchievementId, AchievementView, Emblem } from '@ligungi/protocol';
import { withJapanese } from '../components/Japanese.tsx';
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
  openedGift: { symbol: 'gift', color: 'berry', pattern: 'plain', frame: 'plain' },
  festiveSpirit: { symbol: 'tree', color: 'fir', pattern: 'plain', frame: 'lights' },
  snowman: { symbol: 'snowman', color: 'midnight', pattern: 'plain', frame: 'plain' },
  christmasArena: { symbol: 'deer', color: 'ginger', pattern: 'plain', frame: 'wreath' },
  firstSun: { symbol: 'sunrise', color: 'dawn', pattern: 'plain', frame: 'plain' },
  fireworks: { symbol: 'fireworks', color: 'midnight', pattern: 'plain', frame: 'plain' },
  yearOfTheSheep: { symbol: 'sheep', color: 'fir', pattern: 'plain', frame: 'plain' },
  allGifts: { symbol: 'mochi', color: 'vermilion', pattern: 'plain', frame: 'shimenawa' },
  twelvePuzzles: { symbol: 'candle', color: 'midnight', pattern: 'plain', frame: 'candy' },
  firstMate: { symbol: 'firstStar', color: 'midnight', pattern: 'plain', frame: 'plain' },
  christmasChampion: { symbol: 'tree', color: 'berry', pattern: 'plain', frame: 'gold' },
  newYearChampion: { symbol: 'kadomatsu', color: 'fir', pattern: 'plain', frame: 'gold' },
  pioneer: { symbol: 'sprout', color: 'fir', pattern: 'plain', frame: 'plain' },
  seasonZero: { symbol: 'torii', color: 'vermilion', pattern: 'plain', frame: 'plain' },
  veteran: { symbol: 'pine', color: 'indigo', pattern: 'plain', frame: 'veteran' },
  ligungiBirthday: { symbol: 'cake', color: 'rose', pattern: 'plain', frame: 'plain' },
  dayByDay: { symbol: 'paperCrane', color: 'indigo', pattern: 'plain', frame: 'plain' },
};

interface AchievementProps {
  readonly id: AchievementId;
  /** When and where the player earned it; `null` when they have not, or nobody in particular is meant. */
  readonly entry: AchievementView | null;
  /** Says what it unlocks for the emblem. */
  readonly reward?: boolean;
  /** In gray, for the ones the player still has to earn. */
  readonly dimmed?: boolean;
  /** How many players have it, where that is told. */
  readonly players?: number;
}

/** One achievement in a list: its picture, what it is for and what is known about it. */
export const Achievement = ({ id, entry, reward = false, dimmed = false, players }: AchievementProps) => {
  const t = useT();
  const words = t.achievements;
  const item = words.list[id];
  const levels = entry?.levels ?? [];
  const level = levels.length > 0 ? levels[levels.length - 1]!.level : null;
  // The levels before the one it is at, when each came.
  const history = levels.length > 1 ? levels.map(({ level: reached, at }) => words.levelOn(reached, formatDate(t, at))).join(' · ') : null;
  return (
    <li class={dimmed ? 'is-locked' : undefined}>
      <EmblemPicture emblem={ACHIEVEMENT_PICTURES[id]} size={56} levels={level === null ? undefined : { [id]: level }} />
      <span>
        <strong>
          {item.title}
          {level !== null && <span class="ligungi-tag ligungi-achievement__level">{words.level(level)}</span>}
        </strong>
        <span>{withJapanese(item.how)}</span>
        {reward && <small>{words.reward(item.reward)}</small>}
        {players !== undefined && <small>{words.players(players)}</small>}
        {entry && (
          <small>
            {players !== undefined ? <span class="ligungi-tag">{words.yours(formatDate(t, entry.at))}</span> : (history ?? formatDate(t, entry.at))}
            {entry.game && (
              <>
                {' · '}
                <a href={`/${entry.game}`}>{words.game}</a>
              </>
            )}
          </small>
        )}
      </span>
    </li>
  );
};
