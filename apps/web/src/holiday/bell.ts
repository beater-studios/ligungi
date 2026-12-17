// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** The partials of a small bell, as multiples of its pitch, with how loud each is and how long it rings. */
const PARTIALS = [
  [1, 0.5, 0.9],
  [2.76, 0.32, 0.55],
  [5.4, 0.16, 0.3],
] as const;
const PITCH = 2350;

let context: AudioContext | null = null;

/** Two quick strikes. */
const strike = (audio: AudioContext): void => {
  const start = audio.currentTime + 0.02;
  for (const [delay, pitch] of [
    [0, PITCH],
    [0.09, PITCH * 1.12],
  ] as const) {
    for (const [ratio, loudness, seconds] of PARTIALS) {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      const at = start + delay;
      tone.frequency.value = pitch * ratio;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(loudness * 0.16, at + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + seconds + 0.02);
    }
  }
};

/** How late a ring may still come after its move. */
const LATE_MS = 400;

/**
 * A small bell, made by the browser, so there is no file to download. Until the first click on a page the browser holds
 * every sound back: the rings of the moves played meanwhile are dropped, or they would all come at once with that click.
 */
export const ringBell = (): void => {
  try {
    const audio = (context ??= new AudioContext());
    const asked = performance.now();
    audio.resume().then(
      () => {
        if (performance.now() - asked < LATE_MS) strike(audio);
      },
      () => undefined,
    );
  } catch {
    /* Audio unavailable: the move keeps its own sound. */
  }
};
