// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from 'preact/hooks';

/** lila's one column layout (`mq-is-col1`): a phone held upright, where the side panel ends up below the game. */
export const ONE_COLUMN = '(max-width: 799.98px) and (orientation: portrait)';
/** The board across the page with two columns under it: a tablet held upright (`styles/ligungi/game/_upright.scss`). */
export const UPRIGHT = '(min-width: 800px) and (max-width: 1199.98px) and (orientation: portrait)';
/** The board and one column beside it: a tablet or a phone on its side, a small window (`styles/ligungi/game/_two-columns.scss`). */
export const TWO_COLUMNS = '(max-width: 1259.98px) and (orientation: landscape), (min-width: 1200px) and (max-width: 1259.98px)';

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
