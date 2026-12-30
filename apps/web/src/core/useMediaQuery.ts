// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from 'preact/hooks';

/** lila's one column layout (`mq-is-col1`): a phone held upright, where the side panel ends up below the game. */
export const ONE_COLUMN = '(max-width: 799.98px) and (orientation: portrait)';

const matches = (query: string): boolean => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);

/** Whether a CSS media query matches, kept up to date as the window changes; false where `matchMedia` is missing (prerender). */
export const useMediaQuery = (query: string): boolean => {
  const [match, setMatch] = useState(() => matches(query));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const update = () => setMatch(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return match;
};
