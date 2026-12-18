// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ACHIEVEMENTS,
  defaultEmblem,
  EMBLEM_PARTS,
  isSeasonal,
  mayWear,
  unlockedBy,
  type AccountLook,
  type AchievementId,
  type Emblem,
  type EmblemPart,
} from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { Field, SaveBar, Select, Swatches } from '../../components/ui.tsx';
import { api } from '../../core/api.ts';
import { EmblemPicture } from '../../emblems/Emblem.tsx';
import { useT, type Messages } from '../../i18n/index.ts';

/** What an emblem part is called: "Fox", "Indigo", "Waves", "Plain". */
const partName = <P extends EmblemPart>(t: Messages, part: P, value: Emblem[P]): string => {
  const names = { symbol: t.emblem.symbols, color: t.emblem.colors, pattern: t.emblem.patterns, frame: t.emblem.frames }[part];
  return (names as Readonly<Record<string, string>>)[value]!;
};

const same = (a: Emblem, b: Emblem): boolean => (Object.keys(EMBLEM_PARTS) as EmblemPart[]).every((part) => a[part] === b[part]);

/** The player's emblem, built part by part, and the title shown beside their name. Locked parts say how to get them. */
export const LookForm = ({ name, saved, onSaved }: { readonly name: string; readonly saved: AccountLook; readonly onSaved: (look: AccountLook) => void }) => {
  const t = useT();
  const words = t.emblem;
  const first = defaultEmblem(name);
  const current = saved.emblem ?? first;
  const [emblem, setEmblem] = useState<Emblem>(current);
  const [title, setTitle] = useState<AchievementId | null>(saved.title);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const earned = new Set(saved.achievements.map(({ id }) => id));
  const dirty = !same(emblem, current) || title !== saved.title;
  const change = (parts: Partial<Emblem>) => {
    setEmblem((built) => ({ ...built, ...parts }));
    setMessage(null);
  };

  const may = <P extends EmblemPart>(part: P, value: Emblem[P]): boolean => mayWear(part, value, earned, saved.champion, saved.holidays);
  /** Once the holidays are over their parts can no longer be had, so only those who earned one see it. */
  const offered = <P extends EmblemPart>(part: P): readonly Emblem[P][] =>
    EMBLEM_PARTS[part].filter((value) => {
      const from = unlockedBy(part, value);
      const festive = isSeasonal(part, value) || (from !== null && !(ACHIEVEMENTS as readonly AchievementId[]).includes(from));
      return !festive || saved.holidays || may(part, value);
    });

  const swatches = <P extends EmblemPart>(part: P, legend: string) => (
    <Swatches<Emblem[P]>
      name={`emblem-${part}`}
      legend={legend}
      value={emblem[part]}
      options={offered(part).map((value) => {
        const label = partName(t, part, value);
        const locked = !may(part, value);
        // Each part is drawn on the emblem being built, with nothing else in the way of what changes.
        const drawn: Emblem =
          part === 'symbol' ? { ...emblem, pattern: 'plain', frame: 'plain', symbol: value as Emblem['symbol'] } : { ...emblem, [part]: value };
        return {
          value,
          label: locked ? words.locked(label, t.achievements.list[unlockedBy(part, value)!].how) : label,
          swatch: <EmblemPicture emblem={drawn} size={44} levels={saved.levels} />,
          locked,
        };
      })}
      onChange={(value) => change({ [part]: value })}
    />
  );

  const shuffle = () => {
    const pick = <P extends EmblemPart>(part: P): Emblem[P] => {
      const open = EMBLEM_PARTS[part].filter((value) => may(part, value));
      return open[Math.floor(Math.random() * open.length)]!;
    };
    change({ symbol: pick('symbol'), color: pick('color'), pattern: pick('pattern') });
  };

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const look = await api.post<AccountLook>('/api/account/look', { emblem: same(emblem, first) ? null : emblem, title });
      setEmblem(look.emblem ?? first);
      setTitle(look.title);
      onSaved(look);
      setMessage({ ok: true, text: words.saved });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form class="form3 ligungi-look" onSubmit={submit}>
      <section class="ligungi-card ligungi-settings__card">
        <h2>{words.title}</h2>
        <div class="ligungi-look__top">
          <EmblemPicture emblem={emblem} size={128} levels={saved.levels} />
          <div class="ligungi-look__who">
            <strong>{name}</strong>
            {title && <span class="ligungi-title">{t.achievements.list[title].title}</span>}
            <p>{words.intro}</p>
            <div class="ligungi-look__actions">
              <button type="button" class="button button-empty" onClick={shuffle}>
                {words.shuffle}
              </button>
              <button type="button" class="button button-empty" disabled={same(emblem, first)} onClick={() => change(first)}>
                {words.reset}
              </button>
            </div>
          </div>
        </div>
        {swatches('symbol', words.symbol)}
        {swatches('color', words.color)}
        {swatches('pattern', words.pattern)}
        {swatches('frame', words.frame)}
        <div class="ligungi-look__title">
          <Field label={words.titleLabel} htmlFor="acc-title" help={saved.achievements.length === 0 ? words.titleHelp : undefined}>
            <Select<AchievementId | null>
              id="acc-title"
              value={title}
              options={[{ value: null, label: words.noTitle }, ...saved.achievements.map(({ id }) => ({ value: id, label: t.achievements.list[id].title }))]}
              onChange={(next) => {
                setTitle(next);
                setMessage(null);
              }}
            />
          </Field>
        </div>
        <p>
          <a href="/achievements">{words.seeAchievements}</a>
        </p>
      </section>
      <SaveBar
        dirty={dirty}
        busy={busy}
        status={
          message && !message.ok ? (
            <span class="error">{message.text}</span>
          ) : dirty ? (
            t.account.unsaved
          ) : message ? (
            <span class="ligungi-success">{message.text}</span>
          ) : (
            ''
          )
        }
        saveLabel={words.save}
        discardLabel={t.account.discard}
        onDiscard={() => {
          setEmblem(current);
          setTitle(saved.title);
          setMessage(null);
        }}
      />
    </form>
  );
};
