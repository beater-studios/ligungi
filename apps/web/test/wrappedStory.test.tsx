// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shared } from '../src/wrapped/capture.ts';
import type { Slide } from '../src/wrapped/slides.tsx';

const captured = vi.fn<(slide: HTMLElement) => Promise<Blob | null>>();
const shared = vi.fn<(files: readonly File[], text: string) => Promise<Shared>>();
vi.mock('../src/wrapped/capture.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  captureSlide: (slide: HTMLElement) => captured(slide),
  shareFiles: (files: readonly File[], text: string) => shared(files, text),
}));
const { Story } = await import('../src/wrapped/Story.tsx');

// jsdom knows no pointer to capture.
Element.prototype.setPointerCapture = () => undefined;

const root = document.createElement('div');
document.body.append(root);
const PICTURE = new Blob(['png']);
const slides: Slide[] = [
  { id: 'intro', tone: 'intro', body: <p>one</p> },
  { id: 'games', tone: 'games', body: <p>two</p> },
  { id: 'values', tone: 'values', body: <p>three</p>, share: false },
  { id: 'card', tone: 'card', body: <p>four</p> },
];
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const current = () => root.querySelector('.is-current')!.className.split(' ')[1];
const button = (text: string) => [...root.querySelectorAll<HTMLButtonElement>('.ligungi-wrapped__controls button')].find((b) => b.textContent === text);
const press = (type: string, button = 0) =>
  act(() => void root.querySelector('.ligungi-wrapped__stage')!.dispatchEvent(new MouseEvent(type, { bubbles: true, button, clientX: 200 })));
const key = (name: string) => act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: name })));
const paused = () => root.querySelector('.ligungi-wrapped')!.classList.contains('is-paused');

beforeEach(() => {
  vi.useFakeTimers();
  captured.mockReset().mockResolvedValue(PICTURE);
  shared.mockReset().mockResolvedValue('done');
  act(() => render(<Story slides={slides} onClose={() => undefined} />, root));
});
afterEach(() => {
  act(() => render(null, root));
  vi.useRealTimers();
});

describe('the story of the year', () => {
  it('goes on after a tap or a click, and stays paused when the player had paused it', () => {
    press('pointerdown');
    expect(paused()).toBe(true);
    press('pointerup');
    expect([current(), paused()]).toEqual(['is-games', false]);
    // The other buttons of a mouse are not a tap.
    press('pointerdown', 2);
    press('pointerup', 2);
    expect([current(), paused()]).toEqual(['is-games', false]);
    key(' ');
    press('pointerdown');
    press('pointerup');
    expect([current(), paused()]).toEqual(['is-values', true]);
    press('pointerdown');
    press('pointercancel');
    expect([current(), paused()]).toEqual(['is-values', true]);
  });

  it('offers to share a screen once its picture is ready, so the tap opens the share sheet', async () => {
    expect(button('Preparing…')?.getAttribute('aria-disabled')).toBe('true');
    act(() => button('Preparing…')!.click());
    expect(shared).not.toHaveBeenCalled();
    await pass(2000);
    await act(() => button('Share')!.click());
    await pass(1);
    expect(shared.mock.calls[0]![0].map((file) => file.name)).toEqual(['ligungi-wrapped-2026-01-intro.png']);
  });

  it('makes the pictures one at a time, and shares every screen about the player from the last one', async () => {
    let under = 0;
    let most = 0;
    captured.mockImplementation(async () => {
      most = Math.max(most, ++under);
      await new Promise((resolve) => setTimeout(resolve, 300));
      under--;
      return PICTURE;
    });
    for (let i = 0; i < 3; i++) key('ArrowRight');
    expect(button('Share all')).toBeUndefined();
    await pass(6000);
    expect(most).toBe(1);
    await act(() => button('Share all')!.click());
    await pass(1);
    expect(shared.mock.calls[0]![0]).toHaveLength(3);
  });

  it('tries again a picture that failed, and says how many are missing', async () => {
    captured.mockResolvedValue(null);
    for (let i = 0; i < 3; i++) key('ArrowRight');
    await pass(6000);
    captured.mockImplementation(async (slide) => (slide.textContent?.includes('two') ? null : PICTURE));
    act(() => button('Share all')!.click());
    await pass(2000);
    expect(shared.mock.calls[0]![0]).toHaveLength(2);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('1 screen could not be turned into a picture.');
  });

  it('asks for another tap when the browser no longer took the first', async () => {
    shared.mockResolvedValue('late');
    await pass(2000);
    await act(() => button('Share')!.click());
    await pass(1);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('The pictures are ready. Tap again to share them.');
  });
});
