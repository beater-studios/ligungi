// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { acceptedLang, matchLang } from '../src/index.ts';

const OFFERED = [
  { code: 'en' },
  { code: 'pt', locale: 'pt-BR' },
  { code: 'pt-PT', locale: 'pt-PT' },
  { code: 'zh-Hans', locale: 'zh-CN' },
  { code: 'zh-Hant', locale: 'zh-TW' },
];

describe('the language offered for a tag', () => {
  it('is the one with that code or that tag, before any other of the same base', () => {
    const pick = (tag: string) => matchLang(tag, OFFERED)?.code;
    expect(['pt-br', 'PT-pt', 'pt', 'pt-AO', 'zh-TW', 'zh-hant', 'zh', 'en-GB'].map(pick)).toEqual([
      'pt',
      'pt-PT',
      'pt',
      'pt',
      'zh-Hant',
      'zh-Hant',
      'zh-Hans',
      'en',
    ]);
    expect(pick('de')).toBeUndefined();
  });

  it('follows the order and the weights of the browser', () => {
    const pick = (header: string | undefined) => acceptedLang(header, OFFERED)?.code;
    expect(pick('en;q=0.5, zh-TW;q=0.9, pt;q=0.7')).toBe('zh-Hant');
    expect(pick('de, pt-PT, en')).toBe('pt-PT');
    expect(pick('pt;q=0, *, en;q=0.1')).toBe('en');
    expect(pick('de')).toBeUndefined();
    expect(pick(undefined)).toBeUndefined();
  });
});
