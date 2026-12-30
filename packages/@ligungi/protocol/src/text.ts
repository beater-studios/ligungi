// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// Characters that show nothing, or that reorder the text around them: the format characters (direction marks, zero-width
// ones, tags) and the blank fillers. The zero-width joiner (U+200D) and non-joiner stay, since emoji and some scripts
// need them.
const HIDDEN = /(?![\u200C\u200D])[\p{Cf}\u115F\u1160\u2800\u3164\uFFA0]/gu;

const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** One line of text as it is stored: trimmed, without control or hidden characters; empty when it would show nothing. */
export const cleanLine = (text: string): string => {
  const clean = text
    .replace(HIDDEN, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
  return VISIBLE.test(clean) ? clean : '';
};

/** The same for text of several lines, whose line breaks are kept. */
export const cleanLines = (text: string): string => {
  const clean = text
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\t\v\f]/g, ' ')
    .replace(HIDDEN, '')
    .replace(/(?!\n)\p{Cc}/gu, '')
    .trim();
  return VISIBLE.test(clean) ? clean : '';
};
