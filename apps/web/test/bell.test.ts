// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

/** The browser's audio, which starts when the test lets it, as after the first click on a page. */
const load = async (audio: { wake: () => Promise<void> }) => {
  const struck: number[] = [];
  const param = { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined, value: 0 };
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0;
      destination = {};
      resume = () => audio.wake();
      createGain = () => ({ gain: param, connect: () => undefined });
      createOscillator = () => ({ frequency: param, connect: (to: unknown) => to, start: (at: number) => struck.push(at), stop: () => undefined });
    },
  );
  vi.resetModules();
  const { ringBell } = await import('../src/holiday/bell.ts');
  return { ringBell, struck };
};

describe('the bell of the holidays', () => {
  it('strikes twice, three tones each', async () => {
    const { ringBell, struck } = await load({ wake: async () => undefined });
    ringBell();
    await Promise.resolve();
    expect(struck).toHaveLength(6);
    expect(new Set(struck).size).toBe(2);
  });

  it('drops the rings the browser held back, instead of playing them all at once', async () => {
    const waiting: Array<() => void> = [];
    const { ringBell, struck } = await load({ wake: () => new Promise((resolve) => waiting.push(resolve)) });
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    for (let i = 0; i < 5; i++) {
      ringBell();
      now += 3000;
    }
    ringBell();
    for (const wake of waiting) wake();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(struck).toHaveLength(6);
  });

  it('does nothing where there is no audio', async () => {
    const { ringBell } = await load({ wake: async () => undefined });
    vi.stubGlobal('AudioContext', undefined);
    expect(() => ringBell()).not.toThrow();
  });
});
