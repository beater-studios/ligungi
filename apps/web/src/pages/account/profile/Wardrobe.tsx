// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ACHIEVEMENTS,
  EMBLEM_GROUPS,
  EMBLEM_PARTS,
  HOLIDAY_ACHIEVEMENTS,
  isSeasonal,
  MILESTONE_ACHIEVEMENTS,
  mayWear,
  unlockedBy,
  type AccountLook,
  type AchievementId,
  type Emblem,
  type EmblemPart,
} from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { Checkbox, Swatches, TabPanel, Tabs } from '../../../components/ui.tsx';
import { EmblemPicture } from '../../../emblems/Emblem.tsx';
import { useT, type Messages } from '../../../i18n/index.ts';
import { markSeen, partKey, seenParts } from './newParts.ts';

export const PARTS: readonly EmblemPart[] = ['symbol', 'color', 'pattern', 'frame'];

type Group = 'animals' | 'nature' | 'masks' | 'objects' | 'free' | 'rewards' | 'holidays' | 'milestones';
const ORDER: readonly Group[] = ['animals', 'nature', 'masks', 'objects', 'free', 'rewards', 'holidays', 'milestones'];
const SYMBOL_GROUPS = new Map<string, Group>(Object.entries(EMBLEM_GROUPS).flatMap(([group, symbols]) => symbols.map((symbol) => [symbol, group as Group])));
const among = (list: readonly AchievementId[], id: AchievementId | null): boolean => id !== null && list.includes(id);

/** Symbols by kind; the other parts by how they are had: open to everyone, achievements, the holidays or the milestones. */
const groupOf = <P extends EmblemPart>(part: P, value: Emblem[P]): Group => {
  if (part === 'symbol') return SYMBOL_GROUPS.get(value as string) ?? 'free';
  const from = unlockedBy(part, value);
  if (isSeasonal(part, value) || among(HOLIDAY_ACHIEVEMENTS, from)) return 'holidays';
  if (among(MILESTONE_ACHIEVEMENTS, from)) return 'milestones';
  return from ? 'rewards' : 'free';
};

/** What an emblem part is called: "Fox", "Indigo", "Waves", "Plain". */
export const partName = <P extends EmblemPart>(t: Messages, part: P, value: Emblem[P]): string => {
  const names = { symbol: t.emblem.symbols, color: t.emblem.colors, pattern: t.emblem.patterns, frame: t.emblem.frames }[part];
  return (names as Readonly<Record<string, string>>)[value]!;
};

/** What the player may wear, and what they are offered at all: once the holidays are over, only who earned one of their parts sees them. */
export const wardrobeRules = (saved: AccountLook) => {
  const earned = new Set(saved.achievements.map(({ id }) => id));
  const may = <P extends EmblemPart>(part: P, value: Emblem[P]): boolean => mayWear(part, value, earned, saved.champion, saved.holidays);
  const offered = <P extends EmblemPart>(part: P): readonly Emblem[P][] =>
    EMBLEM_PARTS[part].filter((value) => {
      const from = unlockedBy(part, value);
      const festive = isSeasonal(part, value) || (from !== null && !(ACHIEVEMENTS as readonly AchievementId[]).includes(from));
      return !festive || saved.holidays || may(part, value);
    });
  /** Earned through an achievement, so it can be new. */
  const won = <P extends EmblemPart>(part: P, value: Emblem[P]): boolean => unlockedBy(part, value) !== null && may(part, value);
  return { may, offered, won };
};

/**
 * The emblem's parts in tabs, each grouped, with the count of what the player has. Locked ones can be tried on, and the
 * ones earned since the last visit are marked new until their tab is left.
 */
export const Wardrobe = ({
  name,
  saved,
  emblem,
  onChange,
}: {
  readonly name: string;
  readonly saved: AccountLook;
  readonly emblem: Emblem;
  readonly onChange: (parts: Partial<Emblem>) => void;
}) => {
  const t = useT();
  const words = t.emblem;
  const e = t.profileEditor;
  const { may, offered, won } = wardrobeRules(saved);
  const [part, setPart] = useState<EmblemPart>('symbol');
  const [group, setGroup] = useState<Group | 'all'>('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(() => {
    const stored = seenParts(name);
    if (stored) return stored;
    const all = PARTS.flatMap((one) =>
      offered(one)
        .filter((value) => won(one, value))
        .map((value) => partKey(one, value)),
    );
    markSeen(name, all);
    return new Set(all);
  });
  const isNew = <P extends EmblemPart>(one: P, value: Emblem[P]): boolean => won(one, value) && !seen.has(partKey(one, value));
  // What was new in a tab has been seen once the player leaves it, or the page.
  useEffect(
    () => () => {
      const keys = offered(part)
        .filter((value) => isNew(part, value))
        .map((value) => partKey(part, value));
      if (keys.length === 0) return;
      markSeen(name, keys);
      setSeen((before) => new Set([...before, ...keys]));
    },
    [part],
  );

  const values = offered(part);
  const groups = ORDER.filter((one) => values.some((value) => groupOf(part, value) === one));
  const visible = groups.filter((one) => group === 'all' || group === one);
  const shown = (one: Group) => values.filter((value) => groupOf(part, value) === one && (!onlyMine || may(part, value)));
  const tab = (one: EmblemPart) => {
    const all = offered(one);
    const fresh = all.filter((value) => isNew(one, value)).length;
    return (
      <>
        {words[one]} <small>{e.count(all.filter((value) => may(one, value)).length, all.length)}</small>
        {fresh > 0 && <span class="ligungi-profile-editor__new">{e.newCount(fresh)}</span>}
      </>
    );
  };

  return (
    <>
      <Tabs
        inner
        id="look-part"
        label={words.title}
        value={part}
        options={PARTS.map((one) => ({ value: one, label: tab(one) }))}
        onChange={(one) => {
          setPart(one);
          setGroup('all');
        }}
      />
      <TabPanel id="look-part" value={part}>
        <div class="ligungi-wardrobe__filters">
          {groups.length > 1 && (
            <div class="ligungi-chips" role="group" aria-label={e.groupsLabel}>
              {(['all', ...groups] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  class={`ligungi-chip${group === one ? ' active' : ''}`}
                  aria-pressed={group === one}
                  onClick={() => setGroup(one)}
                >
                  {e.groups[one]}
                </button>
              ))}
            </div>
          )}
          <Checkbox id="look-only-mine" checked={onlyMine} onChange={setOnlyMine} label={e.onlyMine} />
        </div>
        {visible.map((one) => {
          const list = shown(one);
          const all = values.filter((value) => groupOf(part, value) === one);
          const have = all.filter((value) => may(part, value)).length;
          if (list.length === 0) return null;
          return (
            <Swatches<Emblem[typeof part]>
              key={one}
              named
              tryLocked
              name={`emblem-${part}`}
              legend={
                <>
                  {e.groups[one]}
                  {have < all.length && (
                    <>
                      {' '}
                      <small>{e.groupCount(have, all.length)}</small>
                    </>
                  )}
                </>
              }
              value={emblem[part]}
              options={list.map((value) => {
                const label = partName(t, part, value);
                const locked = !may(part, value);
                // Each part is drawn on the emblem being built, with nothing else in the way of what changes.
                const drawn: Emblem =
                  part === 'symbol' ? { ...emblem, pattern: 'plain', frame: 'plain', symbol: value as Emblem['symbol'] } : { ...emblem, [part]: value };
                return {
                  value,
                  name: label,
                  label: locked ? words.locked(label, t.achievements.list[unlockedBy(part, value)!].how) : label,
                  swatch: <EmblemPicture emblem={drawn} size={48} levels={saved.levels} />,
                  locked,
                  ...(isNew(part, value) ? { badge: e.new } : {}),
                };
              })}
              onChange={(value) => onChange({ [part]: value })}
            />
          );
        })}
        {onlyMine && visible.every((one) => shown(one).length === 0) && <p class="ligungi-profile-editor__help">{e.noneYet}</p>}
      </TabPanel>
    </>
  );
};
