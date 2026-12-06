// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPEECH_QUEUE, speak } from '../../src/sound.ts';

class Utterance {
  readonly text: string;
  lang = '';
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

let voice: { cancel: ReturnType<typeof vi.fn>; speak: ReturnType<typeof vi.fn>; said: Utterance[] };

beforeEach(() => {
  const said: Utterance[] = [];
  voice = { cancel: vi.fn(() => said.splice(0)), speak: vi.fn((utterance: Utterance) => said.push(utterance)), said };
  vi.stubGlobal('speechSynthesis', voice);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  // Empties the module's line, left by the previous test, then starts from a quiet voice.
  speak('reset', 'en');
  for (const utterance of said) utterance.onend?.();
  voice.cancel.mockClear();
  said.splice(0);
});

afterEach(() => vi.unstubAllGlobals());

describe('the voice', () => {
  it('says two moves in a row in full, the second waiting for the first', () => {
    speak('Samurai, 6, 6.', 'en', 'queue');
    speak('Lancer, 4, 7.', 'en', 'queue');
    expect(voice.cancel).not.toHaveBeenCalled();
    expect(voice.said.map((u) => u.text)).toEqual(['Samurai, 6, 6.', 'Lancer, 4, 7.']);
  });

  it('starts over when the line is full, so a fast game does not leave the voice behind', () => {
    for (let i = 0; i < SPEECH_QUEUE; i++) speak(`move ${i}`, 'en', 'queue');
    expect(voice.cancel).not.toHaveBeenCalled();
    speak('latest', 'en', 'queue');
    expect(voice.cancel).toHaveBeenCalledTimes(1);
    expect(voice.said.map((u) => u.text)).toEqual(['latest']);
  });

  it('frees a place in the line once a text is said', () => {
    speak('first', 'en', 'queue');
    for (const utterance of [...voice.said]) utterance.onend?.();
    for (let i = 0; i < SPEECH_QUEUE - 1; i++) speak(`move ${i}`, 'en', 'queue');
    expect(voice.cancel).not.toHaveBeenCalled();
  });

  it('cuts off what is being said for a countdown', () => {
    speak('10', 'en');
    voice.cancel.mockClear();
    speak('9', 'en');
    expect(voice.cancel).toHaveBeenCalledTimes(1);
    expect(voice.said.map((u) => u.text)).toEqual(['9']);
  });
});
