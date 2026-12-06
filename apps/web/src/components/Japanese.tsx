// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ComponentChildren } from 'preact';

/** Kanji, hiragana and katakana: the Japanese in piece names and the rulebook notation. */
const JAPANESE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+/g;

/**
 * `text` with each run of Japanese marked `lang="ja"`, so a screen reader reads it as Japanese inside a page in another
 * language (WCAG 3.1.2, language of parts).
 */
export const withJapanese = (text: string): ComponentChildren => {
  const parts: ComponentChildren[] = [];
  let last = 0;
  for (const match of text.matchAll(JAPANESE)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(<span lang="ja">{match[0]}</span>);
    last = match.index + match[0].length;
  }
  if (last === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return parts.map((part, index) => <Fragment key={index}>{part}</Fragment>);
};
