// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'ligungi.prefs';

const loadPrefs = async () => {
  vi.resetModules();
  return import('../../src/prefs/prefs.ts');
};

describe('opponent pieces preference', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = '';
  });

  afterEach(() => localStorage.clear());

  it('turns the opponent pieces by default', async () => {
    const { prefs } = await loadPrefs();
    expect(prefs.get().opponentPieces).toBe('turned');
    expect(document.documentElement.classList.contains('gg-upright-opponent')).toBe(false);
  });

  it('keeps a saved choice and marks the page root', async () => {
    localStorage.setItem(KEY, JSON.stringify({ opponentPieces: 'upright' }));
    const { prefs } = await loadPrefs();
    expect(prefs.get().opponentPieces).toBe('upright');
    expect(document.documentElement.classList.contains('gg-upright-opponent')).toBe(true);
  });

  it('falls back to the default for an unknown value', async () => {
    localStorage.setItem(KEY, JSON.stringify({ opponentPieces: 'sideways' }));
    const { prefs } = await loadPrefs();
    expect(prefs.get().opponentPieces).toBe('turned');
  });

  it('updates the page root when the choice changes', async () => {
    const { updatePrefs } = await loadPrefs();
    updatePrefs({ opponentPieces: 'upright' });
    expect(document.documentElement.classList.contains('gg-upright-opponent')).toBe(true);
    updatePrefs({ opponentPieces: 'turned' });
    expect(document.documentElement.classList.contains('gg-upright-opponent')).toBe(false);
  });
});

describe('a preference changed in another tab', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const fromAnotherTab = (saved: object, key = KEY) => {
    const newValue = JSON.stringify(saved);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  };

  it('applies here, is not written back, and survives the next choice made here', async () => {
    const { prefs, updatePrefs } = await loadPrefs();
    const saved = { opponentPieces: 'upright', fromALaterVersion: 1 };
    fromAnotherTab(saved);
    expect(prefs.get().opponentPieces).toBe('upright');
    expect(document.documentElement.classList.contains('gg-upright-opponent')).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(saved);
    updatePrefs({ keyboardMove: true });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ opponentPieces: 'upright', keyboardMove: true });
    fromAnotherTab({ opponentPieces: 'turned' }, 'ligungi.other');
    expect(prefs.get().opponentPieces).toBe('upright');
  });
});

describe('typed moves and zen mode preferences', () => {
  beforeEach(() => localStorage.clear());

  it('are off by default and keep a saved choice', async () => {
    expect((await loadPrefs()).prefs.get()).toMatchObject({ keyboardMove: false, zen: false, zenKey: true });
    localStorage.setItem(KEY, JSON.stringify({ keyboardMove: true, zen: true, zenKey: false }));
    expect((await loadPrefs()).prefs.get()).toMatchObject({ keyboardMove: true, zen: true, zenKey: false });
    localStorage.setItem(KEY, JSON.stringify({ keyboardMove: 'yes', zen: 1 }));
    expect((await loadPrefs()).prefs.get()).toMatchObject({ keyboardMove: false, zen: false });
  });
});

describe('the memory training preference', () => {
  beforeEach(() => localStorage.clear());

  it('shows the pieces by default and keeps a saved choice', async () => {
    expect((await loadPrefs()).prefs.get().pieceVisibility).toBe('shown');
    localStorage.setItem(KEY, JSON.stringify({ pieceVisibility: 'invisible' }));
    expect((await loadPrefs()).prefs.get().pieceVisibility).toBe('invisible');
    localStorage.setItem(KEY, JSON.stringify({ pieceVisibility: 'gone' }));
    expect((await loadPrefs()).prefs.get().pieceVisibility).toBe('shown');
  });

  it('turns the switch it used to be into color only, until another choice is saved', async () => {
    localStorage.setItem(KEY, JSON.stringify({ hidePieces: true, peekPieces: true }));
    expect((await loadPrefs()).prefs.get()).toMatchObject({ pieceVisibility: 'color', peekPieces: true });
    localStorage.setItem(KEY, JSON.stringify({ hidePieces: true, pieceVisibility: 'shown' }));
    expect((await loadPrefs()).prefs.get().pieceVisibility).toBe('shown');
  });
});

describe('preferences saved with something else in them', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('fall back one by one, and carry nothing the site does not know', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'purple', sound: 'yes', coordinates: 1, pieceShape: 'koma', oldOption: true }));
    const { prefs } = await loadPrefs();
    const saved = prefs.get();
    expect(saved.theme).toBe('auto');
    expect(saved.sound).toBe(true);
    expect(typeof saved.coordinates).toBe('boolean');
    expect(saved.pieceShape).toBe('koma');
    expect(saved).not.toHaveProperty('oldOption');
  });
});
