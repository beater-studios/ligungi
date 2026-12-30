// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';

let locks = 0;
let before = '';

/** Keeps the page behind from scrolling while something covers it; with one dialog over another, until the last closes. */
export const useScrollLock = (): void => {
  useEffect(() => {
    const { style } = document.documentElement;
    if (locks++ === 0) {
      before = style.overflow;
      style.overflow = 'hidden';
    }
    return () => {
      if (--locks === 0) style.overflow = before;
    };
  }, []);
};
