// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  COUNTRIES,
  PROFILE_BIO_MAX,
  PROFILE_LINKS,
  PROFILE_SITES,
  profileLinkName,
  type Country,
  type PlayerLook,
  type ProfileDetails,
  type ProfileSite,
} from '@ligungi/protocol';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { session } from '../../core/session.ts';
import { useStore } from '../../core/store.ts';
import { Avatar, PlayerTitle } from '../../players/Avatar.tsx';
import { Flag } from '../../players/Flag.tsx';
import { SiteIcon } from '../../players/ProfileAbout.tsx';
import { Field, SaveBar, Select } from '../../components/ui.tsx';
import { countryName, errorText, useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';
import { SITE_NAMES } from '../../players/profileLinks.ts';

type LinkDrafts = Record<ProfileSite, string>;

const drafts = (details: ProfileDetails): LinkDrafts => Object.fromEntries(PROFILE_SITES.map((site) => [site, details.links[site] ?? ''])) as LinkDrafts;

/** What the profile's card will show, redrawn as the player types. Decoration: the form says the same in words. */
const Preview = ({
  name,
  look,
  bio,
  country,
  sites,
}: {
  name: string;
  look: PlayerLook;
  bio: string;
  country: Country | null;
  sites: readonly ProfileSite[];
}) => {
  const t = useT();
  return (
    <div class="ligungi-profile-form__preview" aria-hidden="true">
      <p class="ligungi-profile-form__preview-title">{t.account.previewTitle}</p>
      <div class="ligungi-card">
        <div class="ligungi-profile-form__preview-who">
          <Avatar name={name} look={look} size="large" />
          <strong>
            {name} <Flag country={country} />
          </strong>
          <PlayerTitle look={look} />
          {country && <span>{countryName(t, country)}</span>}
        </div>
        <div class="ligungi-profile-form__preview-about">
          <p class={bio.trim() ? '' : 'is-empty'}>{bio.trim() || t.account.bioPreview}</p>
          {sites.length > 0 && (
            <ul>
              {sites.map((site) => (
                <li key={site}>
                  <SiteIcon site={site} /> {SITE_NAMES[site]}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Bio, country and linked profiles, with a preview of the profile's card. Only the sites in use are listed, and
 * another is added from a list; each link is only the name on that site, typed after the fixed part of its address,
 * so a profile can only point to the listed sites.
 */
export const ProfileForm = ({ look }: { readonly look: PlayerLook }) => {
  const t = useT();
  const { user } = useStore(session);
  const [saved, setSaved] = useState<ProfileDetails | null>(null);
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState<Country | null>(null);
  const [links, setLinks] = useState<LinkDrafts | null>(null);
  const [shown, setShown] = useState<readonly ProfileSite[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // The control to focus once the list of links has changed: a link just added, or the list to add another.
  const focusNext = useRef<string | null>(null);
  const countries = useMemo(() => [...COUNTRIES].sort((a, b) => countryName(t, a).localeCompare(countryName(t, b), t.locale)), [t.locale]);
  const fill = (details: ProfileDetails) => {
    setSaved(details);
    setBio(details.bio);
    setCountry(details.country);
    setLinks(drafts(details));
    setShown(PROFILE_SITES.filter((site) => details.links[site]));
  };
  useEffect(() => {
    api
      .get<ProfileDetails>('/api/account/profile')
      .then(fill)
      .catch((err: Error) => setMessage({ ok: false, text: err.message }));
  }, []);
  useEffect(() => {
    if (!focusNext.current) return;
    form.current?.querySelector<HTMLElement>(`#${focusNext.current}`)?.focus();
    focusNext.current = null;
  }, [shown]);

  if (!links || !saved)
    return message ? (
      <section class="ligungi-card ligungi-settings__card">
        <p class="error">{message.text}</p>
      </section>
    ) : null;
  const invalid = (site: ProfileSite) => links[site].trim() !== '' && profileLinkName(site, links[site]) === null;
  const used = [...bio].length;
  const dirty = bio !== saved.bio || country !== saved.country || PROFILE_SITES.some((site) => links[site].trim() !== (saved.links[site] ?? ''));
  const gameNames: Partial<Record<ProfileSite, string>> = t.account.gameNames;
  const siteLabel = (site: ProfileSite) => (gameNames[site] ? `${gameNames[site]} (${SITE_NAMES[site]})` : SITE_NAMES[site]);
  const free = PROFILE_SITES.filter((site) => !shown.includes(site));

  const submit = async (event: Event) => {
    event.preventDefault();
    if (PROFILE_SITES.some(invalid) || used > PROFILE_BIO_MAX) return;
    setBusy(true);
    setMessage(null);
    try {
      fill(await api.post<ProfileDetails>('/api/account/profile', { bio, country, links }));
      setMessage({ ok: true, text: t.account.profileSaved });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const add = (site: ProfileSite | null) => {
    if (!site) return;
    focusNext.current = `acc-link-${site}`;
    setShown(PROFILE_SITES.filter((s) => s === site || shown.includes(s)));
  };
  const remove = (site: ProfileSite) => {
    focusNext.current = 'acc-link-add';
    setLinks({ ...links, [site]: '' });
    setShown(shown.filter((s) => s !== site));
  };
  const discard = () => {
    fill(saved);
    setMessage(null);
  };

  return (
    <form class="form3 ligungi-profile-form" onSubmit={submit} ref={form}>
      <div class="ligungi-profile-form__main">
        <section class="ligungi-card ligungi-settings__card">
          <h2>{t.account.aboutTitle}</h2>
          <p class="ligungi-profile-form__help">{t.account.profileText}</p>
          <Field
            label={t.account.bio}
            htmlFor="acc-bio"
            help={used > PROFILE_BIO_MAX ? <span class="error">{errorText(t, 'bioTooLong')}</span> : t.account.bioHelp(used, PROFILE_BIO_MAX)}
          >
            <textarea
              id="acc-bio"
              class="form-control"
              rows={4}
              aria-invalid={used > PROFILE_BIO_MAX}
              value={bio}
              onInput={(e) => setBio((e.target as HTMLTextAreaElement).value)}
            />
          </Field>
          <div class="ligungi-profile-form__country">
            <Field label={t.account.country} htmlFor="acc-country">
              <Select
                id="acc-country"
                value={country}
                options={[{ value: null, label: t.account.noCountry }, ...countries.map((code) => ({ value: code, label: countryName(t, code) }))]}
                onChange={setCountry}
              />
            </Field>
          </div>
        </section>

        <section class="ligungi-card ligungi-settings__card">
          <h2>{t.account.linksTitle}</h2>
          <p class="ligungi-profile-form__help">{t.account.linksHelp}</p>
          {shown.length > 0 && (
            <ul class="ligungi-profile-form__links">
              {shown.map((site) => (
                <li key={site}>
                  <Field
                    label={
                      <>
                        <SiteIcon site={site} /> {siteLabel(site)}
                      </>
                    }
                    htmlFor={`acc-link-${site}`}
                    help={invalid(site) ? <span class="error">{t.account.linkInvalid}</span> : undefined}
                  >
                    <div class="ligungi-profile-form__link">
                      <div class="ligungi-prefixed">
                        <span class="ligungi-prefixed__prefix" aria-hidden="true">
                          {PROFILE_LINKS[site].prefix}
                        </span>
                        <input
                          id={`acc-link-${site}`}
                          class="form-control"
                          autocomplete="off"
                          spellcheck={false}
                          maxLength={300}
                          aria-invalid={invalid(site)}
                          value={links[site]}
                          onInput={(e) => setLinks({ ...links, [site]: (e.target as HTMLInputElement).value })}
                        />
                      </div>
                      <button
                        type="button"
                        class="button button-empty ligungi-profile-form__remove"
                        data-icon={icons.X}
                        aria-label={t.account.linkRemove(SITE_NAMES[site])}
                        title={t.account.linkRemove(SITE_NAMES[site])}
                        onClick={() => remove(site)}
                      />
                    </div>
                  </Field>
                </li>
              ))}
            </ul>
          )}
          {free.length > 0 && (
            <div class="ligungi-profile-form__add">
              <Field label={t.account.linkAdd} htmlFor="acc-link-add">
                <Select<ProfileSite | null>
                  id="acc-link-add"
                  value={null}
                  options={[{ value: null, label: t.account.linkAddChoose }, ...free.map((site) => ({ value: site, label: siteLabel(site) }))]}
                  onChange={add}
                />
              </Field>
            </div>
          )}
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
          saveLabel={t.account.profileSave}
          discardLabel={t.account.discard}
          onDiscard={discard}
        />
      </div>

      {user && <Preview name={user.name} look={look} bio={bio} country={country} sites={shown.filter((site) => links[site].trim() && !invalid(site))} />}
    </form>
  );
};
