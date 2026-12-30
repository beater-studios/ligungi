// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { PATHS } from './support/paths.ts';

/**
 * An automated accessibility check (axe) of every screen that renders without a server, with the screen reader mode on
 * and off. jsdom has no layout, so the rules that need one (color contrast, sizes) are left to the check in a real
 * browser (scripts/a11y/browser.ts); the rest (names, roles, ARIA, labels, landmarks, headings) runs here.
 */

// No server: every API call fails, as when the site cannot be reached; the screens show their empty or error state.
globalThis.fetch = async () => new Response(JSON.stringify({ error: 'x', code: 'notFound' }), { status: 404, headers: { 'content-type': 'application/json' } });
Object.assign(globalThis, {
  Worker: class {
    postMessage() {}
    terminate() {}
    addEventListener() {}
    removeEventListener() {}
  },
});
Element.prototype.scrollIntoView = () => undefined;

const { h, render } = await import('preact');
const { App } = await import('../src/app.tsx');
const { navigate } = await import('../src/core/router.ts');
const { updatePrefs } = await import('../src/prefs/prefs.ts');
const { loadEveryPage } = await import('../src/core/page.tsx');
await loadEveryPage();

const root = document.createElement('div');
document.body.append(root);
render(h(App, null), root);

const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

const check = async (path: string) => {
  navigate(path);
  await settle();
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  return {
    violations: result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`),
    headings: document.querySelectorAll('h1').length,
  };
};

describe.each([true, false])('screens with the screen reader mode %s', (screenReader) => {
  it.each(PATHS)('%s', async (path) => {
    updatePrefs({ screenReader });
    expect(await check(path)).toEqual({ violations: [], headings: 1 });
  });
});

describe('a game against the computer', () => {
  it('is checked while it is played', async () => {
    updatePrefs({ screenReader: true });
    navigate('/computer');
    await settle();
    document.querySelector<HTMLButtonElement>('.ligungi-computer button[type="submit"], form button[type="submit"]')?.click();
    await settle();
    expect(document.querySelector('main.round')).not.toBeNull();
    expect(await check('/computer')).toEqual({ violations: [], headings: 1 });
  });
});
