// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import 'preact';

/**
 * Custom tag names used by lila's round and analysis styles (round/css/_constants.scss).
 * The vendored CSS targets these tags, so the markup has to use them too.
 */
declare module 'preact' {
  namespace JSX {
    interface IntrinsicElements {
      i5d: HTMLAttributes<HTMLElement>;
      bo3: HTMLAttributes<HTMLElement>;
      app: HTMLAttributes<HTMLElement>;
      z7yx: HTMLAttributes<HTMLElement>;
      qzm: HTMLAttributes<HTMLElement>;
      name: HTMLAttributes<HTMLElement>;
      rating: HTMLAttributes<HTMLElement>;
      signal: HTMLAttributes<HTMLElement>;
      line: HTMLAttributes<HTMLElement>;
      move: HTMLAttributes<HTMLElement>;
      glyph: HTMLAttributes<HTMLElement>;
      index: HTMLAttributes<HTMLElement>;
      group: HTMLAttributes<HTMLElement>;
      interrupt: HTMLAttributes<HTMLElement>;
      lines: HTMLAttributes<HTMLElement>;
      branch: HTMLAttributes<HTMLElement>;
      comment: HTMLAttributes<HTMLElement>;
      inline: HTMLAttributes<HTMLElement>;
      shapes: HTMLAttributes<HTMLElement>;
    }
  }
}
