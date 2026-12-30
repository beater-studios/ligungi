// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED, wrappedFeatured } from '@ligungi/protocol';
import { useEffect } from 'preact/hooks';
import { navigate } from '../core/router.ts';
import { serverNow } from '../core/serverClock.ts';
import { errorText, useT } from '../i18n/index.ts';
import { markWrappedSeen } from '../wrapped/seen.ts';
import { buildSlides } from '../wrapped/slides.tsx';
import { Story } from '../wrapped/Story.tsx';
import { useWrapped } from '../wrapped/wrapped.ts';

/** `/wrapped`: the year in review, the player's own, or the community's for a visitor and whoever has few games. */
export const WrappedPage = () => {
  const t = useT();
  const state = useWrapped();
  const open = state !== null && 'view' in state;
  useEffect(() => {
    // A moderator's look before it opens does not count: the home page still invites them on the day.
    if (open && wrappedFeatured(serverNow())) markWrappedSeen();
  }, [open]);
  const close = () => navigate('/');
  if (state && 'view' in state) return <Story slides={buildSlides(state.view)} onClose={close} />;
  const closed = state && 'error' in state && state.error === 'wrappedClosed';
  const date = new Date(WRAPPED.from).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return (
    <main class="page-small box box-pad page ligungi-wrapped-page">
      <h1 class="box__top">{t.wrapped.title(WRAPPED.year)}</h1>
      <p role="status">{!state ? t.wrapped.loading : closed ? t.wrapped.closed(date) : errorText(t, 'error' in state ? state.error : null)}</p>
    </main>
  );
};
