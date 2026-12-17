// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { away } from './notify.ts';
import { prefs, type SoundSet } from './prefs/prefs.ts';
import { ringBell } from './holiday/bell.ts';
import { holiday } from './holiday/holiday.ts';

/**
 * Sounds from lila's "sfx", "piano", "futuristic" and "nes" sets by Enigmahack (AGPLv3+, see lila's COPYING.md), one
 * folder per set in src/assets/sound, bundled so they get content-hashed names and long-lived caching. Only the chosen
 * set is ever downloaded, sound by sound as it plays. lila's default "standard" set is not free, so it is not used,
 * and neither is its error sound, which the free sets only link to.
 */
const URLS = import.meta.glob<string>('./assets/sound/*/*.{ogg,mp3}', { query: '?url', import: 'default', eager: true });
const FILES = {
  move: 'Move',
  capture: 'Capture',
  notify: 'GenericNotify',
  lowtime: 'LowTime',
  error: 'GenericNotify',
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
  challenge: 'NewChallenge',
  check: 'Check',
} as const;

export type SoundName = keyof typeof FILES;

const extension = (() => {
  try {
    return new Audio().canPlayType('audio/ogg; codecs=vorbis') ? 'ogg' : 'mp3';
  } catch {
    return 'mp3';
  }
})();

/** A file of the chosen set, or of the default one should a set lack it. */
const urlOf = (set: SoundSet, file: string): string | undefined =>
  URLS[`./assets/sound/${set}/${file}.${extension}`] ?? URLS[`./assets/sound/sfx/${file}.${extension}`];

const cache = new Map<string, HTMLAudioElement>();

const playFile = (file: string): void => {
  if (!prefs.get().sound) return;
  try {
    const set = prefs.get().soundSet;
    const key = `${set}/${file}`;
    let audio = cache.get(key);
    if (!audio) {
      const url = urlOf(set, file);
      if (!url) return;
      audio = new Audio(url);
      audio.preload = 'auto';
      cache.set(key, audio);
    }
    const instance = audio.paused ? audio : (audio.cloneNode() as HTMLAudioElement);
    instance.currentTime = 0;
    void instance.play().catch(() => undefined);
  } catch {
    /* Audio unavailable (e.g. blocked autoplay): ignore. */
  }
};

/** What the voice is saying or about to say, so a queued text knows how far behind it would start. */
const voiced = new Set<SpeechSynthesisUtterance>();

/** Texts kept in line at most, counting the one being said: beyond it, a fast game would leave the voice behind the board. */
export const SPEECH_QUEUE = 3;

/**
 * Says a short text with the browser's own voice (Web Speech API), in `locale`, when sounds are on; silent where
 * unsupported. `replace` cuts off whatever is being said, as a countdown wants; `queue` waits for it, so two moves in a
 * row are both heard, unless the line is already full, which a fast game reaches: then it starts over with this text.
 */
export const speak = (text: string, locale: string, mode: 'replace' | 'queue' = 'replace'): void => {
  if (!prefs.get().sound) return;
  try {
    if (typeof speechSynthesis === 'undefined') return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    utterance.rate = 1.2;
    if (mode === 'replace' || voiced.size >= SPEECH_QUEUE) {
      speechSynthesis.cancel();
      voiced.clear();
    }
    const done = () => voiced.delete(utterance);
    utterance.onend = done;
    utterance.onerror = done;
    voiced.add(utterance);
    speechSynthesis.speak(utterance);
  } catch {
    /* Speech unavailable: ignore. */
  }
};

const MOVES: ReadonlySet<SoundName> = new Set(['move', 'capture', 'check']);

export const playSound = (name: SoundName): void => {
  playFile(FILES[name]);
  if (MOVES.has(name) && holiday.get() && prefs.get().holidayBell && prefs.get().sound) ringBell();
};

/** How long the turn chime waits, so it follows the opponent's move sound instead of covering it. */
export const TURN_SOUND_DELAY_MS = 250;

/** The chime of "Sound on your turn", when the player turned it on: always, or only while away from the site. */
export const playTurnSound = (): void => {
  const { turnSound } = prefs.get();
  if (turnSound === 'off' || (turnSound === 'background' && !away())) return;
  setTimeout(() => playSound('notify'), TURN_SOUND_DELAY_MS);
};

/**
 * One second of the countdown of the chosen set, from 10 down to 0. The "nes" set has one beat for 10 to 6 and a faster
 * one for 5 to 1, as lila links them.
 */
export const playCountdown = (second: number): void => {
  const n = Math.max(0, Math.min(10, Math.round(second)));
  if (prefs.get().soundSet === 'nes' && n > 0) playFile(n > 5 ? 'CountDownSlow' : 'CountDownFast');
  else playFile(`CountDown${n}`);
};
