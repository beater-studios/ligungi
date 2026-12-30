// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED, wrappedFeatured, type PlayerLook } from '@ligungi/protocol';
import { serverNow } from '../core/serverClock.ts';
import { session, wrappedInvite } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { PlayerEmblem } from '../emblems/Emblem.tsx';
import { useT } from '../i18n/index.ts';
import { Drift, Glyph, Orbit } from './pieces.tsx';
import { wrappedSeen } from './seen.ts';

/** `player`: whose year it is, or `null` for the community's, which visitors and players with few games see. */
export const WrappedBanner = ({ player }: { player: { readonly name: string; readonly look: PlayerLook } | null }) => {
  const { wrapped: w } = useT();
  return (
    <section class="ligungi-wrapped-banner">
      <Drift seed={5} />
      <div class="ligungi-wrapped-banner__hero" aria-hidden="true">
        <Orbit />
        {player ? <PlayerEmblem name={player.name} look={player.look} size={58} /> : <Glyph role="marshal" size={58} />}
      </div>
      <div class="ligungi-wrapped-banner__text">
        <p class="ligungi-wrapped-banner__kicker">{w.title(WRAPPED.year)}</p>
        <h2>{player ? w.strip(WRAPPED.year) : w.stripGuest(WRAPPED.year)}</h2>
        <p>{player ? w.stripText : w.stripGuestText}</p>
        <a class="ligungi-wrapped-banner__open" href="/wrapped">
          {player ? w.openMine : w.openGuest}
        </a>
      </div>
    </section>
  );
};

/** On the home page while the year in review is new: an invitation to open it, a plain line once this browser did. */
export const WrappedStrip = () => {
  const { wrapped: w } = useT();
  const { user } = useStore(session);
  const invite = useStore(wrappedInvite);
  if (!wrappedFeatured(serverNow())) return null;
  const player = user && invite?.own ? { name: user.name, look: invite.look } : null;
  if (!wrappedSeen()) return <WrappedBanner player={player} />;
  return (
    <section class="ligungi-card ligungi-live-strip ligungi-wrapped-strip">
      <span class="ligungi-live-strip__text">
        <strong>{player ? w.strip(WRAPPED.year) : w.stripGuest(WRAPPED.year)}</strong>
        <small class="ligungi-live-strip__deadline">{player ? w.stripText : w.stripGuestText}</small>
      </span>
      <a class="button" href="/wrapped">
        {w.open}
      </a>
    </section>
  );
};
