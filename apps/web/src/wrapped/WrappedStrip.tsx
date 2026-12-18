// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { WRAPPED, wrappedFeatured } from '@ligungi/protocol';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { useT } from '../i18n/index.ts';

/** On the home page while the year in review is new: an invitation to open it. */
export const WrappedStrip = () => {
  const t = useT();
  const { user } = useStore(session);
  if (!wrappedFeatured(Date.now())) return null;
  return (
    <section class="ligungi-card ligungi-live-strip ligungi-wrapped-strip">
      <span class="ligungi-live-strip__text">
        <strong>{user ? t.wrapped.strip(WRAPPED.year) : t.wrapped.title(WRAPPED.year)}</strong>
        <small class="ligungi-live-strip__deadline">{user ? t.wrapped.stripText : t.wrapped.stripGuest(WRAPPED.year)}</small>
      </span>
      <a class="button" href="/wrapped">
        {t.wrapped.open}
      </a>
    </section>
  );
};
