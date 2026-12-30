// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { CHAT_TEXT_MAX, cleanLine, cleanLines, parseChatText } from '../src/index.ts';

describe('text written by players', () => {
  it('drops the characters that show nothing or reorder what is around them', () => {
    // Direction marks and overrides, zero-width characters, the soft hyphen, tags and the blank fillers.
    for (const hidden of [
      '\u061C',
      '\u200B',
      '\u200E',
      '\u202E',
      '\u2066',
      '\u2060',
      '\uFEFF',
      '\u00AD',
      '\u{E0041}',
      '\u115F',
      '\u3164',
      '\uFFA0',
      '\u2800',
    ]) {
      expect(cleanLine(`bom${hidden} jogo`), hidden.codePointAt(0)!.toString(16)).toBe('bom jogo');
      expect(cleanLines(`bom${hidden}\njogo`)).toBe('bom\njogo');
      expect(cleanLine(hidden)).toBe('');
      expect(parseChatText(hidden)).toBeNull();
    }
    expect(cleanLine('\u200D\u200C')).toBe('');
    expect(cleanLines(' \n\u200D\n ')).toBe('');
  });

  it('keeps emoji, flags and the scripts that need joiners', () => {
    for (const text of ['👩‍👩‍👧', '🇧🇷 x 🇯🇵', '❤️', 'می‌خواهم', '軍儀', 'क्‍ष', '¡Olé!']) {
      expect(cleanLine(text)).toBe(text);
      expect(parseChatText(text)).toBe(text);
    }
  });

  it('writes one line, or keeps the breaks where there are several', () => {
    expect(cleanLine(' um\r\n\tdois\u0000 ')).toBe('um dois');
    expect(cleanLines(' um\r\ndois\rtrês\u0000 ')).toBe('um\ndois\ntrês');
    // What separates words, as a tab in pasted text, still does.
    expect(cleanLines('um\tdois\u2028três\u000Bquatro')).toBe('um dois\ntrês quatro');
    expect(parseChatText('a'.repeat(CHAT_TEXT_MAX + 1))).toBeNull();
    expect(parseChatText(7)).toBeNull();
  });
});
