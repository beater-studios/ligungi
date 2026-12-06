// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h, render } from 'preact';
import { describe, expect, it } from 'vitest';
import { withJapanese } from '../../src/components/Japanese.tsx';

const html = (text: string) => {
  const root = document.createElement('p');
  render(h('span', null, withJapanese(text)), root);
  return root.firstElementChild!.innerHTML;
};

describe('Japanese inside a page in another language', () => {
  it('marks each run of kanji or kana, and leaves the rest as it is', () => {
    expect(html('5-4-2 侍')).toBe('5-4-2 <span lang="ja">侍</span>');
    expect(html('帥 Marshal, 小将 and ひらがな')).toBe('<span lang="ja">帥</span> Marshal, <span lang="ja">小将</span> and <span lang="ja">ひらがな</span>');
    expect(html('e2e3')).toBe('e2e3');
  });
});
