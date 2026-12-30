// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  defaultEmblem,
  EMBLEM_PARTS,
  PROFILE_BIO_MAX,
  PROFILE_SITES,
  unlockedBy,
  type AccountLook,
  type AchievementId,
  type Emblem,
  type EmblemPart,
  type ProfileDetails,
} from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { OptionCards, SaveBar, TabPanel, Tabs } from '../../components/ui.tsx';
import { api } from '../../core/api.ts';
import { EmblemPicture } from '../../emblems/Emblem.tsx';
import { useT } from '../../i18n/index.ts';
import { ACHIEVEMENT_PICTURES } from '../../players/Achievement.tsx';
import { AboutFields, aboutDirty, aboutOf, bioLength, invalidLink, LinkFields, shownLinks, type AboutDraft } from './profile/fields.tsx';
import { ProfileCard, type EditorTab } from './profile/ProfileCard.tsx';
import { PARTS, partName, Wardrobe, wardrobeRules } from './profile/Wardrobe.tsx';

const same = (a: Emblem, b: Emblem): boolean => (Object.keys(EMBLEM_PARTS) as EmblemPart[]).every((part) => a[part] === b[part]);
const NONE = 'none';

/**
 * The whole profile in one form: the emblem, the title, the bio and country, and the links, in tabs beside the profile's
 * card, which shows every change as it is made and asks for what is still empty. One button saves it all.
 */
export const ProfileEditor = ({
  name,
  saved,
  onSaved,
}: {
  readonly name: string;
  readonly saved: AccountLook;
  readonly onSaved: (look: AccountLook) => void;
}) => {
  const t = useT();
  const e = t.profileEditor;
  const words = t.emblem;
  const first = defaultEmblem(name);
  const current = saved.emblem ?? first;
  const [tab, setTab] = useState<EditorTab>('emblem');
  const [emblem, setEmblem] = useState<Emblem>(current);
  const [title, setTitle] = useState<AchievementId | null>(saved.title);
  const [details, setDetails] = useState<ProfileDetails | null>(null);
  const [about, setAbout] = useState<AboutDraft | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // The control to focus once the tab it is in, or the list of links, has been drawn.
  const focusNext = useRef<string | null>(null);
  const { may } = wardrobeRules(saved);

  useEffect(() => {
    api
      .get<ProfileDetails>('/api/account/profile')
      .then((loaded) => {
        setDetails(loaded);
        setAbout(aboutOf(loaded));
      })
      .catch((err: Error) => setMessage({ ok: false, text: err.message }));
  }, []);
  const focusField = (id: string) => form.current?.querySelector<HTMLElement>(`#${id}`)?.focus();
  useEffect(() => {
    if (!focusNext.current) return;
    focusField(focusNext.current);
    focusNext.current = null;
  });

  if (!details || !about)
    return message ? (
      <section class="ligungi-card ligungi-settings__card">
        <p class="error">{message.text}</p>
      </section>
    ) : null;

  const change = (next: AboutDraft) => {
    setAbout(next);
    setMessage(null);
  };
  const dress = (parts: Partial<Emblem>) => {
    setEmblem((built) => ({ ...built, ...parts }));
    setMessage(null);
  };
  /** Parts only tried on, not unlocked yet: they cannot be saved. */
  const tried = PARTS.filter((part) => !may(part, emblem[part]));
  const lookDirty = !same(emblem, current) || title !== saved.title;
  const dirty = lookDirty || aboutDirty(about, details);
  const links = shownLinks(about);
  const steps = [!same(emblem, first), title !== null, about.country !== null, about.bio.trim() !== '', links.length > 0];
  const empty = {
    emblem: false,
    title: title === null && saved.achievements.length > 0,
    about: about.country === null || !about.bio.trim(),
    links: links.length === 0,
  };

  const shuffle = () => {
    const pick = <P extends EmblemPart>(part: P): Emblem[P] => {
      const open = EMBLEM_PARTS[part].filter((value) => may(part, value));
      return open[Math.floor(Math.random() * open.length)]!;
    };
    dress({ symbol: pick('symbol'), color: pick('color'), pattern: pick('pattern') });
  };
  const putBack = () => dress(Object.fromEntries(tried.map((part) => [part, may(part, current[part]) ? current[part] : first[part]])));

  const go = (next: EditorTab, field: string) => {
    if (next === tab) return focusField(field);
    focusNext.current = field;
    setTab(next);
  };

  const submit = async (event: Event) => {
    event.preventDefault();
    if (tried.length > 0) return;
    // What cannot be saved may be in a tab not shown: the player is taken to it, where the field says why.
    if (bioLength(about) > PROFILE_BIO_MAX) return go('about', 'acc-bio');
    const wrong = PROFILE_SITES.find((site) => invalidLink(about, site));
    if (wrong) return go('links', `acc-link-${wrong}`);
    setBusy(true);
    setMessage(null);
    try {
      if (lookDirty) {
        const look = await api.post<AccountLook>('/api/account/look', { emblem: same(emblem, first) ? null : emblem, title });
        setEmblem(look.emblem ?? first);
        setTitle(look.title);
        onSaved(look);
      }
      if (aboutDirty(about, details)) {
        const next = await api.post<ProfileDetails>('/api/account/profile', { bio: about.bio, country: about.country, links: about.links });
        setDetails(next);
        setAbout(aboutOf(next));
      }
      setMessage({ ok: true, text: t.account.profileSaved });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const discard = () => {
    setEmblem(current);
    setTitle(saved.title);
    setAbout(aboutOf(details));
    setMessage(null);
  };
  const tabLabel = (one: EditorTab) => (
    <>
      {e.tabs[one]}
      {one === 'title' && saved.achievements.length > 0 && <small> {saved.achievements.length}</small>}
      {empty[one] && (
        <>
          <i class="ligungi-profile-editor__dot" aria-hidden="true" />
          <span class="ligungi-sr-only">{e.toFill}</span>
        </>
      )}
    </>
  );

  return (
    <form class="form3 ligungi-profile-editor" onSubmit={submit} ref={form}>
      <ProfileCard
        name={name}
        look={{ emblem, title, ...(saved.levels ? { levels: saved.levels } : {}) }}
        about={about}
        links={links}
        done={steps.filter(Boolean).length}
        total={steps.length}
        onAdd={go}
      />
      <div class="ligungi-profile-editor__main">
        <section class="ligungi-card ligungi-profile-editor__card">
          <Tabs<EditorTab>
            id="profile"
            label={t.account.menu.profile}
            value={tab}
            options={(['emblem', 'title', 'about', 'links'] as const).map((one) => ({ value: one, label: tabLabel(one) }))}
            onChange={setTab}
          />
          <TabPanel id="profile" value={tab}>
            {tab === 'emblem' && (
              <>
                <div class="ligungi-profile-editor__actions">
                  <p class="ligungi-profile-editor__help">{words.intro}</p>
                  <button type="button" class="button button-empty" onClick={shuffle}>
                    {words.shuffle}
                  </button>
                  <button type="button" class="button button-empty" disabled={same(emblem, first)} onClick={() => dress(first)}>
                    {words.reset}
                  </button>
                </div>
                {tried.length > 0 && (
                  <div class="ligungi-profile-editor__trying" role="status">
                    <EmblemPicture emblem={emblem} size={44} levels={saved.levels} />
                    <p>{tried.map((part) => e.trying(partName(t, part, emblem[part]), t.achievements.list[unlockedBy(part, emblem[part])!].how)).join(' ')}</p>
                    <button type="button" class="button button-empty" onClick={putBack}>
                      {e.putBack}
                    </button>
                  </div>
                )}
                <Wardrobe name={name} saved={saved} emblem={emblem} onChange={dress} />
              </>
            )}
            {tab === 'title' && (
              <OptionCards<AchievementId | typeof NONE>
                name="acc-title"
                legend={words.titleLabel}
                hideLegend
                layout="row"
                value={title ?? NONE}
                help={saved.achievements.length === 0 ? words.titleHelp : undefined}
                options={[
                  { value: NONE, label: words.noTitle },
                  ...saved.achievements.map(({ id }) => ({
                    value: id,
                    label: t.achievements.list[id].title,
                    icon: <EmblemPicture emblem={ACHIEVEMENT_PICTURES[id]} size={36} />,
                  })),
                ]}
                onChange={(next) => {
                  setTitle(next === NONE ? null : next);
                  setMessage(null);
                }}
              />
            )}
            {tab === 'about' && <AboutFields draft={about} onChange={change} />}
            {tab === 'links' && <LinkFields draft={about} onChange={change} focus={(id) => (focusNext.current = id)} />}
            {(tab === 'emblem' || tab === 'title') && (
              <p>
                <a href="/achievements">{words.seeAchievements}</a>
              </p>
            )}
          </TabPanel>
        </section>
        <SaveBar
          dirty={dirty}
          busy={busy}
          blocked={tried.length > 0}
          status={
            message && !message.ok ? (
              <span class="error">{message.text}</span>
            ) : tried.length > 0 ? (
              e.tryingSave
            ) : dirty ? (
              t.account.unsaved
            ) : message ? (
              <span class="ligungi-success">{message.text}</span>
            ) : (
              ''
            )
          }
          saveLabel={t.account.profileSave}
          discardLabel={t.account.discard}
          onDiscard={discard}
        />
      </div>
    </form>
  );
};
