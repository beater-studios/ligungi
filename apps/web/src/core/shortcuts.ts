// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Whether the keys go to a field: what is typed there is never a shortcut of the page. */
export const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

/**
 * Whether an arrow, Home or End is left to what has the focus or to the browser, instead of moving through the game: with
 * a modifier it is the browser's (Alt and the left arrow goes back), a chat scrolls with it, and a dialog covers the board.
 * `shift` is for a page that gives Shift and an arrow a meaning of its own.
 */
export const isTaken = (event: KeyboardEvent, { shift = false } = {}): boolean =>
  event.defaultPrevented ||
  event.altKey ||
  event.ctrlKey ||
  event.metaKey ||
  (event.shiftKey && !shift) ||
  isTyping(event.target) ||
  (event.target instanceof Element && event.target.closest('[role="log"]') !== null) ||
  document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
