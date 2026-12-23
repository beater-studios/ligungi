// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountLook, PlayerLook } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useT } from '../i18n/index.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { SettingsShell, type SettingsSection } from '../prefs/SettingsShell.tsx';
import { DeleteForm } from './account/DeleteForm.tsx';
import { DiscordLink } from './account/DiscordLink.tsx';
import { BlockedPlayers, PrivacySettings } from './account/Privacy.tsx';
import { ProfileEditor } from './account/ProfileEditor.tsx';
import { PasswordForm, Sessions, TwoFactorSettings } from './account/Security.tsx';
import { EmailInvite } from './account/EmailGate.tsx';
import { EmailSettings } from './account/EmailSettings.tsx';

export type AccountSection = Exclude<SettingsSection, 'settings'>;

const NO_LOOK: PlayerLook = { emblem: null, title: null };

/** The account's sections, one page each: profile, privacy, security, and the data and deletion of the account. */
export const AccountPage = ({ section }: { section: AccountSection }) => {
  const t = useT();
  const m = t.account.menu;
  const { user, loaded } = useStore(session);
  // Bumped to reload the list of devices after two-step setup signs the others out.
  const [sessionsVersion, setSessionsVersion] = useState(0);
  const [look, setLook] = useState<AccountLook | null>(null);
  useEffect(() => {
    if (section !== 'profile' || !user) return;
    api
      .get<AccountLook>('/api/account/look')
      .then(setLook)
      // Without the look the profile can still be edited, from the emblem the name gives.
      .catch(() => setLook({ ...NO_LOOK, achievements: [], champion: false, holidays: false }));
  }, [section, user?.id]);
  const title = { profile: m.profile, privacy: m.privacy, security: m.security, data: m.data }[section];
  const aside =
    section === 'profile' && user ? (
      <a class="ligungi-settings__aside" href={`/@/${user.name}`}>
        {t.account.viewProfile}
      </a>
    ) : undefined;
  return (
    <SettingsShell active={section} title={title} aside={aside}>
      {loaded && !user ? (
        <section class="ligungi-card ligungi-settings__card">
          <p>
            {t.account.loginNeeded} <a href="/login">{t.nav.signIn}</a>
          </p>
        </section>
      ) : section === 'profile' ? (
        <>
          <EmailInvite />
          {user && look && <ProfileEditor name={user.name} saved={look} onSaved={setLook} />}
          <DiscordLink />
        </>
      ) : section === 'privacy' ? (
        <>
          <section class="ligungi-card ligungi-settings__card">
            <PrivacySettings />
          </section>
          <section class="ligungi-card ligungi-settings__card">
            <BlockedPlayers />
          </section>
        </>
      ) : section === 'security' ? (
        <>
          <section id="email" class="ligungi-card ligungi-settings__card">
            <h2>{t.email.title}</h2>
            <EmailSettings />
          </section>
          <section class="ligungi-card ligungi-settings__card">
            <h2>{t.account.passwordTitle}</h2>
            <PasswordForm />
          </section>
          <section class="ligungi-card ligungi-settings__card">
            <h2>{t.account.twoFactorTitle}</h2>
            <TwoFactorSettings onSignedOutOthers={() => setSessionsVersion((n) => n + 1)} />
          </section>
          <section class="ligungi-card ligungi-settings__card">
            <h2>{t.account.sessionsTitle}</h2>
            <Sessions key={sessionsVersion} />
          </section>
        </>
      ) : (
        <>
          <section class="ligungi-card ligungi-settings__card">
            <h2>{t.account.dataTitle}</h2>
            <p>{t.account.dataText}</p>
            <a class="button button-empty ligungi-account__download" href="/api/account/export" download>
              {t.account.dataDownload}
            </a>
          </section>
          <section class="ligungi-card ligungi-settings__card ligungi-danger-zone">
            <h2>{t.account.deleteTitle}</h2>
            <DeleteForm />
          </section>
        </>
      )}
    </SettingsShell>
  );
};
