// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PlayerLook, ProfileSite } from '@ligungi/protocol';
import { EmblemPicture } from '../../../emblems/Emblem.tsx';
import { countryName, useT } from '../../../i18n/index.ts';
import { PlayerTitle } from '../../../players/Avatar.tsx';
import { Flag } from '../../../players/Flag.tsx';
import { SiteIcon } from '../../../players/ProfileAbout.tsx';
import { SITE_NAMES } from '../../../players/profileLinks.ts';
import type { AboutDraft } from './fields.tsx';

export type EditorTab = 'emblem' | 'title' | 'about' | 'links';

/**
 * The profile's card as it will show, redrawn at each change, with a button for each part still empty. Decoration for
 * screen readers, which have the form: only the buttons are read.
 */
export const ProfileCard = ({
  name,
  look,
  about,
  links,
  done,
  total,
  onAdd,
}: {
  readonly name: string;
  readonly look: PlayerLook & { readonly emblem: NonNullable<PlayerLook['emblem']> };
  readonly about: AboutDraft;
  readonly links: readonly ProfileSite[];
  readonly done: number;
  readonly total: number;
  readonly onAdd: (tab: EditorTab, field: string) => void;
}) => {
  const t = useT();
  const e = t.profileEditor;
  const bio = about.bio.trim();
  const add = (label: string, tab: EditorTab, field: string) => (
    <button type="button" class="ligungi-profile-card__add" onClick={() => onAdd(tab, field)}>
      + {label}
    </button>
  );
  return (
    <aside class="ligungi-profile-card">
      <p class="ligungi-profile-card__eyebrow">{t.account.previewTitle}</p>
      <div class="ligungi-card ligungi-profile-card__card">
        <div aria-hidden="true">
          <EmblemPicture emblem={look.emblem} size={112} levels={look.levels} />
        </div>
        <div class="ligungi-profile-card__who">
          <strong aria-hidden="true">
            {name} <Flag country={about.country} />
          </strong>
          <span aria-hidden="true">
            <PlayerTitle look={look} />
          </span>
          {about.country ? (
            <span class="ligungi-profile-card__dim" aria-hidden="true">
              {countryName(t, about.country)}
            </span>
          ) : (
            add(e.addCountry, 'about', 'acc-country')
          )}
          {bio ? (
            <p class="ligungi-profile-card__bio" aria-hidden="true">
              {bio}
            </p>
          ) : (
            add(e.addBio, 'about', 'acc-bio')
          )}
          {links.length > 0 ? (
            <ul class="ligungi-profile-card__links" aria-hidden="true">
              {links.map((site) => (
                <li key={site}>
                  <SiteIcon site={site} /> {SITE_NAMES[site]}
                </li>
              ))}
            </ul>
          ) : (
            add(e.addLinks, 'links', 'acc-link-add')
          )}
        </div>
      </div>
      <p class="ligungi-profile-card__progress">
        {e.progress(done, total)}
        <i aria-hidden="true" style={{ '--done': done / total }} />
      </p>
    </aside>
  );
};
