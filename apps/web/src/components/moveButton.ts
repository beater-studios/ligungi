// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';

/**
 * What makes a `<move>` of lila's lists a button: Enter or Space goes to it, and only one move of the list (`stop`) takes
 * Tab, since a game has a hundred; from there the page's arrows walk through the others.
 */
export const moveButton = (active: boolean, stop: boolean, onSelect: () => void) => ({
  role: 'button' as const,
  tabIndex: stop ? 0 : -1,
  'aria-current': active ? ('true' as const) : undefined,
  onClick: onSelect,
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect();
  },
});

/** Keeps the focus, once it is in the list, on the move the board shows. */
export const useMoveFocus = (list: RefObject<HTMLElement | null>, current: unknown): void => {
  useEffect(() => {
    if (document.activeElement?.closest('move') && list.current?.contains(document.activeElement))
      list.current.querySelector<HTMLElement>('move[tabindex="0"]')?.focus({ preventScroll: true });
  }, [current]);
};
