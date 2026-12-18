// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  COUNTRIES,
  PROFILE_BIO_MAX,
  PROFILE_LINKS,
  PROFILE_SITES,
  profileLinkName,
  type Country,
  type ProfileDetails,
  type ProfileSite,
} from '@ligungi/protocol';
import { useMemo } from 'preact/hooks';
import { Field, Select } from '../../../components/ui.tsx';
import { countryName, errorText, useT } from '../../../i18n/index.ts';
import { icons } from '../../../icons.ts';
import { SiteIcon } from '../../../players/ProfileAbout.tsx';
import { SITE_NAMES } from '../../../players/profileLinks.ts';

export type LinkDrafts = Record<ProfileSite, string>;

/** What the player is writing: the bio, the country, each link's name and the sites listed. */
export interface AboutDraft {
  readonly bio: string;
  readonly country: Country | null;
  readonly links: LinkDrafts;
  readonly shown: readonly ProfileSite[];
}

export const aboutOf = (details: ProfileDetails): AboutDraft => ({
  bio: details.bio,
  country: details.country,
  links: Object.fromEntries(PROFILE_SITES.map((site) => [site, details.links[site] ?? ''])) as LinkDrafts,
  shown: PROFILE_SITES.filter((site) => details.links[site]),
});

export const invalidLink = (draft: AboutDraft, site: ProfileSite): boolean =>
  draft.links[site].trim() !== '' && profileLinkName(site, draft.links[site]) === null;
export const bioLength = (draft: AboutDraft): number => [...draft.bio].length;
export const aboutDirty = (draft: AboutDraft, saved: ProfileDetails): boolean =>
  draft.bio !== saved.bio || draft.country !== saved.country || PROFILE_SITES.some((site) => draft.links[site].trim() !== (saved.links[site] ?? ''));
/** The links that would show on the profile: filled in and valid. */
export const shownLinks = (draft: AboutDraft): ProfileSite[] => draft.shown.filter((site) => draft.links[site].trim() && !invalidLink(draft, site));

/** The bio and the country. */
export const AboutFields = ({ draft, onChange }: { readonly draft: AboutDraft; readonly onChange: (draft: AboutDraft) => void }) => {
  const t = useT();
  const used = bioLength(draft);
  const countries = useMemo(() => [...COUNTRIES].sort((a, b) => countryName(t, a).localeCompare(countryName(t, b), t.locale)), [t.locale]);
  return (
    <>
      <p class="ligungi-profile-editor__help">{t.account.profileText}</p>
      <div class="ligungi-profile-editor__narrow">
        <Field label={t.account.country} htmlFor="acc-country">
          <Select
            id="acc-country"
            value={draft.country}
            options={[{ value: null, label: t.account.noCountry }, ...countries.map((code) => ({ value: code, label: countryName(t, code) }))]}
            onChange={(country) => onChange({ ...draft, country })}
          />
        </Field>
      </div>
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
          value={draft.bio}
          onInput={(event) => onChange({ ...draft, bio: (event.target as HTMLTextAreaElement).value })}
        />
      </Field>
    </>
  );
};

/**
 * The linked profiles. Only the sites in use are listed, and another is added from a list; each link is only the name on
 * that site, typed after the fixed part of its address, so a profile can only point to the listed sites. `focus`: the id
 * of the control to focus next, when the list changes.
 */
export const LinkFields = ({
  draft,
  onChange,
  focus,
}: {
  readonly draft: AboutDraft;
  readonly onChange: (draft: AboutDraft) => void;
  readonly focus: (id: string) => void;
}) => {
  const t = useT();
  const gameNames: Partial<Record<ProfileSite, string>> = t.account.gameNames;
  const siteLabel = (site: ProfileSite) => (gameNames[site] ? `${gameNames[site]} (${SITE_NAMES[site]})` : SITE_NAMES[site]);
  const free = PROFILE_SITES.filter((site) => !draft.shown.includes(site));
  return (
    <>
      <p class="ligungi-profile-editor__help">{t.account.linksHelp}</p>
      {draft.shown.length > 0 && (
        <ul class="ligungi-profile-editor__links">
          {draft.shown.map((site) => (
            <li key={site}>
              <Field
                label={
                  <>
                    <SiteIcon site={site} /> {siteLabel(site)}
                  </>
                }
                htmlFor={`acc-link-${site}`}
                help={invalidLink(draft, site) ? <span class="error">{t.account.linkInvalid}</span> : undefined}
              >
                <div class="ligungi-profile-editor__link">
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
                      aria-invalid={invalidLink(draft, site)}
                      value={draft.links[site]}
                      onInput={(event) => onChange({ ...draft, links: { ...draft.links, [site]: (event.target as HTMLInputElement).value } })}
                    />
                  </div>
                  <button
                    type="button"
                    class="button button-empty ligungi-profile-editor__remove"
                    data-icon={icons.X}
                    aria-label={t.account.linkRemove(SITE_NAMES[site])}
                    title={t.account.linkRemove(SITE_NAMES[site])}
                    onClick={() => {
                      focus('acc-link-add');
                      onChange({ ...draft, links: { ...draft.links, [site]: '' }, shown: draft.shown.filter((one) => one !== site) });
                    }}
                  />
                </div>
              </Field>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (
        <div class="ligungi-profile-editor__narrow">
          <Field label={t.account.linkAdd} htmlFor="acc-link-add">
            <Select<ProfileSite | null>
              id="acc-link-add"
              value={null}
              options={[{ value: null, label: t.account.linkAddChoose }, ...free.map((site) => ({ value: site, label: siteLabel(site) }))]}
              onChange={(site) => {
                if (!site) return;
                focus(`acc-link-${site}`);
                onChange({ ...draft, shown: PROFILE_SITES.filter((one) => one === site || draft.shown.includes(one)) });
              }}
            />
          </Field>
        </div>
      )}
    </>
  );
};
