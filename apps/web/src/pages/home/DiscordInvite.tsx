// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DiscordLinkView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { useStore } from '../../core/store.ts';
import { session } from '../../core/session.ts';
import { inActivity } from '../../discord/activity.ts';
import { LINKS } from '../../i18n/content/shared.tsx';
import { useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';
import { DISCORD_ICON } from '../../layout/SocialLinks.tsx';

export const DISCORD_INVITE_KEY = 'ligungi.discordInvite';

const dismissed = (): boolean => {
  try {
    return localStorage.getItem(DISCORD_INVITE_KEY) === 'dismissed';
  } catch {
    return false;
  }
};

const Logo = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={DISCORD_ICON} />
  </svg>
);

/** The card itself, also shown on the design page. */
export const DiscordInviteCard = ({ onClose }: { onClose: () => void }) => {
  const d = useT().home.discord;
  return (
    <section class="ligungi-card ligungi-home__discord" aria-labelledby="home-discord-title">
      <button type="button" class="ligungi-home__discord-close" aria-label={d.close} title={d.close} data-icon={icons.X} onClick={onClose} />
      <div class="ligungi-home__discord-head">
        <Logo />
        <h2 id="home-discord-title">{d.title}</h2>
      </div>
      <p>{d.text}</p>
      <a class="ligungi-home__discord-join" href={LINKS.discordHome} target="_blank" rel="noopener noreferrer">
        <Logo />
        {d.join}
      </a>
    </section>
  );
};

/**
 * Invites to the Discord server, which many players never notice in the menus. Hidden inside the Discord Activity,
 * for accounts already linked to Discord, and once closed in this browser. It waits for the session, and for an
 * account's link, so it never flashes up for someone who should not see it.
 */
export const DiscordInvite = () => {
  const { loaded, user } = useStore(session);
  const [hidden, setHidden] = useState(() => inActivity || dismissed());
  // null while an account's link is unknown; false when the account has none (or the lookup failed).
  const [linked, setLinked] = useState<boolean | null>(null);

  useEffect(() => {
    setLinked(null);
    if (!user || hidden) return;
    let live = true;
    api
      .get<DiscordLinkView>('/api/account/discord')
      .then((view) => live && setLinked(view.link !== null))
      .catch(() => live && setLinked(false));
    return () => {
      live = false;
    };
  }, [user?.id]);

  if (hidden || !loaded || (user && linked !== false)) return null;
  const close = () => {
    try {
      localStorage.setItem(DISCORD_INVITE_KEY, 'dismissed');
    } catch {}
    setHidden(true);
  };
  return <DiscordInviteCard onClose={close} />;
};
