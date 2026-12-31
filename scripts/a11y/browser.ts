// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// WCAG 2.2 AA checks in a real browser (docs/accessibility-conformance.md), over the production build served by the
// server: every screen of apps/web/test/support/paths.ts and the signed-in ones, in both themes. Needs `npm run build`
// first and a Chromium-based browser (CHROME_PATH, or the usual install places). Run with `npm run a11y:browser`;
// `A11Y_PATHS=/,/learn` checks only those screens and `A11Y_DEBUG=1` prints how long each step takes.
//
// - axe with the WCAG 2.0 to 2.2 A and AA rules, layout ones included (contrast, target size), at 1280 and 320 px.
// - Reflow (1.4.10): no sideways scrolling at 320 px.
// - Focus (2.4.7, 2.4.11): every Tab stop changes its look when focused and is not hidden under something else.
// - Text spacing (1.4.12): the WCAG spacing cuts off no text that was whole before.
// - Form fields (1.4.11): the boundary of each text field and select at 3:1 against what is behind it.
// - Dialogs (2.4.3): the create game dialog keeps Tab inside and gives the focus back when it closes.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { PATHS } from '../../apps/web/test/support/paths.ts';
import { launch, type Browser, type Page } from './cdp.ts';
import { closeAll, removeLeftovers, tempDir } from './cleanup.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const DIST = join(ROOT, 'apps/web/dist');
const AXE = readFileSync(join(ROOT, 'node_modules/axe-core/axe.min.js'), 'utf8');
const THEMES = ['dark', 'light'] as const;
const ONLY = process.env.A11Y_PATHS?.split(',');
const only = (path: string) => !ONLY || ONLY.includes(path);

const AXE_RUN = `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'] }, resultTypes: ['violations'] })
  .then((r) => r.violations.flatMap((v) => v.nodes.map((n) => v.id + ' ' + n.target.join(' ') + ': ' + n.failureSummary.split('\\n').slice(1, 2).join('').trim())))`;

const REFLOW = `(() => {
  // Not innerWidth, which on a phone grows with a page that is too wide.
  const width = document.documentElement.clientWidth;
  return document.documentElement.scrollWidth > width + 1 ? ['reflow: the page is ' + document.documentElement.scrollWidth + ' px wide at ' + width + ' px'] : [];
})()`;

const NAME = `(el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' "' + (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30) + '"'`;

/** The focused element: whether focusing it changed how it (or its label) looks, and whether it can be seen. */
const FOCUS = `(() => {
  const name = ${NAME};
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const parts = [el, ...(el.labels ? [...el.labels] : [])];
  const look = () => parts.map((p) => { const s = getComputedStyle(p); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor, s.borderColor, s.color, s.textDecorationLine].join('|'); }).join('/');
  const focused = look();
  el.blur();
  const blurred = look();
  el.focus();
  const box = parts.map((p) => p.getBoundingClientRect()).find((r) => r.width > 0 && r.right > 0 && r.left < innerWidth) ?? el.getBoundingClientRect();
  const offscreen = box.bottom < 0 || box.top > innerHeight || (box.width === 0 && box.height === 0);
  const mine = (hit) => hit && parts.some((p) => hit === p || p.contains(hit) || hit.contains(p));
  const points = [[box.left + box.width / 2, box.top + box.height / 2], [box.left + 2, box.top + 2], [box.right - 2, box.bottom - 2]];
  return { name: name(el), indicator: focused !== blurred, hidden: !offscreen && !points.some(([x, y]) => mine(document.elementFromPoint(x, y))) };
})()`;

/** Elements whose text runs past a box that hides what overflows. */
const CLIPPED = `(() => {
  const name = ${NAME};
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    if (!['hidden', 'clip'].includes(s.overflowX) && !['hidden', 'clip'].includes(s.overflowY)) continue;
    if (!el.textContent.trim() || el.closest('[aria-hidden="true"], .ligungi-sr-only, .gg-wrap, .gg-mini')) continue;
    if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) out.push(name(el));
  }
  return out;
})()`;

const SPACING = `(() => {
  const style = document.createElement('style');
  style.textContent = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
  document.head.append(style);
})()`;

/** Text fields and selects whose border and background both stay under 3:1 against what is behind them. */
const FIELDS = `(() => {
  const name = ${NAME};
  const luminance = (color) => {
    const values = color.match(/[\\d.]+/g);
    if (!values) return null;
    let [r, g, b, a = 1] = values.map(Number);
    if (color.startsWith('color(')) [r, g, b] = [r * 255, g * 255, b * 255];
    if (a < 0.1) return null;
    return [r, g, b].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  };
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const behind = (el) => { for (let e = el; e; e = e.parentElement) { const l = luminance(getComputedStyle(e).backgroundColor); if (l !== null) return l; } return 1; };
  const out = [];
  for (const el of document.querySelectorAll('input:not([type=hidden], [type=checkbox], [type=radio], [type=range]), select, textarea')) {
    if (!el.getBoundingClientRect().width) continue;
    const s = getComputedStyle(el);
    const around = behind(el.parentElement);
    const own = luminance(s.backgroundColor);
    const border = parseFloat(s.borderBottomWidth) > 0 ? luminance(s.borderBottomColor) : null;
    const best = Math.max(own === null ? 1 : ratio(own, around), border === null ? 1 : ratio(border, around));
    if (best < 3) out.push('field boundary ' + name(el) + ': ' + best.toFixed(2) + ':1');
  }
  return out;
})()`;

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate<{ status: number; body: string }>(
    `fetch(${JSON.stringify(path)}, { method: '${method}', headers: { 'content-type': 'application/json' }${body === undefined ? '' : `, body: ${JSON.stringify(JSON.stringify(body))}`} }).then(async (r) => ({ status: r.status, body: await r.text() }))`,
  );

const json = <T>(response: { status: number; body: string }, what: string): T => {
  if (response.status !== 200) throw new Error(`${what}: ${response.status} ${response.body}`);
  return JSON.parse(response.body) as T;
};

const setTheme = (page: Page, theme: string) =>
  page.evaluate(`localStorage.setItem('ligungi.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('ligungi.prefs') ?? '{}'), theme: '${theme}' }))`);

const findings: string[] = [];
let last = Date.now();
const report = (label: string, found: readonly string[]) => {
  for (const finding of found) findings.push(`${label}: ${finding}`);
  const took = process.env.A11Y_DEBUG ? ` ${Date.now() - last} ms` : '';
  last = Date.now();
  console.log(`${found.length ? 'FAIL' : 'ok  '} ${label}${found.length ? ` (${found.length})` : ''}${took}`);
};

/** Tabs through the page, at most `limit` stops, and returns what is wrong with any of them. */
const walkFocus = async (page: Page, limit = 80): Promise<string[]> => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < limit; i++) {
    await page.key('Tab');
    const stop = await page.evaluate<{ name: string; indicator: boolean; hidden: boolean } | null>(FOCUS);
    if (!stop || seen.has(stop.name)) continue;
    seen.add(stop.name);
    if (!stop.indicator) out.push(`no visible focus on ${stop.name}`);
    if (stop.hidden) out.push(`focus hidden on ${stop.name}`);
  }
  return out;
};

const timed = async <T>(what: string, work: Promise<T>): Promise<T> => {
  const start = Date.now();
  const result = await work;
  if (process.env.A11Y_DEBUG) console.log(`  ${what} ${Date.now() - start} ms`);
  return result;
};

const checkOnce = async (page: Page, base: string, path: string, theme: string, who: string) => {
  await page.viewport(1280, 800);
  await timed('load', page.goto(base + path));
  await page.evaluate(`${AXE};0`);
  const desktop = [
    ...(await timed('axe', page.evaluate<string[]>(AXE_RUN))),
    ...(await timed('fields', page.evaluate<string[]>(FIELDS))),
    ...(await timed('focus', walkFocus(page))),
  ];
  const before = new Set(await page.evaluate<string[]>(CLIPPED));
  await page.evaluate(SPACING);
  const clipped = (await page.evaluate<string[]>(CLIPPED)).filter((name) => !before.has(name)).map((name) => `text spacing cuts ${name}`);
  report(`${who} ${theme} 1280 ${path}`, [...desktop, ...clipped]);

  await page.viewport(320, 720);
  await timed('load at 320', page.goto(base + path));
  await page.evaluate(`${AXE};0`);
  report(`${who} ${theme} 320 ${path}`, [...(await timed('axe at 320', page.evaluate<string[]>(AXE_RUN))), ...(await page.evaluate<string[]>(REFLOW))]);
};

/**
 * Checks a screen, and once more in a new tab if the browser stops answering, which headless Chrome now and then does;
 * a screen that fails twice stops the run.
 */
const checkPage = async (tab: { page: Page }, browser: Browser, base: string, path: string, theme: string, who: string) => {
  try {
    await checkOnce(tab.page, base, path, theme, who);
  } catch (error) {
    console.log(`retry ${who} ${theme} ${path}: ${(error as Error).message}`);
    await tab.page.close();
    tab.page = await browser.page(tab.page.context);
    await tab.page.goto(`${base}/`);
    await setTheme(tab.page, theme);
    await checkOnce(tab.page, base, path, theme, who);
  }
};

const checkDialog = async (page: Page, base: string) => {
  await page.viewport(1280, 800);
  await page.goto(`${base}/`);
  await page.evaluate(`[...document.querySelectorAll('.ligungi-home__actions button')].find((e) => e.textContent.includes('Create a game')).focus()`);
  await page.key('Enter', { text: '\r' });
  await new Promise((done) => setTimeout(done, 500));
  const out: string[] = [];
  for (let i = 0; i < 30; i++) {
    await page.key('Tab', { shift: i % 7 === 6 });
    if (!(await page.evaluate<boolean>(`Boolean(document.querySelector('[role="dialog"]')?.contains(document.activeElement))`))) {
      out.push('Tab left the create game dialog');
      break;
    }
  }
  await page.key('Escape');
  await new Promise((done) => setTimeout(done, 300));
  if (!(await page.evaluate<boolean>(`document.activeElement?.textContent?.includes('Create a game') ?? false`)))
    out.push('the focus did not go back to the button that opened the dialog');
  report('dialog', out);
};

if (!existsSync(join(DIST, 'index.html'))) throw new Error('No build in apps/web/dist: run npm run build first');
await removeLeftovers();
const port = await freePort();
const data = tempDir('data');
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATABASE_PATH: join(data.path, 'ligungi.db'), STATIC_DIR: DIST };
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/server/src/main.ts'], {
  cwd: ROOT,
  env,
  stdio: ['ignore', 'pipe', 'inherit'],
});
data.usedBy(server);
// Without an SMTP server the server prints each email, with its link, which the players below open to confirm theirs.
let printed = '';
server.stdout!.on('data', (chunk: Buffer) => (printed += chunk.toString('utf8')));
const confirmLink = async (address: string): Promise<string> => {
  for (let tries = 0; tries < 50; tries++) {
    const token = [...printed.matchAll(/\[mail\] to (\S+):[^\n]*\n[\s\S]*?token=([\w-]+)/g)].findLast((match) => match[1] === address)?.[2];
    if (token) return token;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`No confirmation email for ${address}`);
};
try {
  const browser = await launch();
  for (let tries = 0; ; tries++) {
    const up = await fetch(`${base}/api/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    if (tries > 100) throw new Error('The server did not start');
    await new Promise((done) => setTimeout(done, 200));
  }

  // Two players, a game between them, a challenge, a scheduled game and a follow, so the signed-in screens have something to show.
  const suffix = Date.now().toString(36).slice(-5);
  const [ally, bert] = [`ally${suffix}`, `bert${suffix}`];
  const players: Page[] = [];
  for (const name of [ally, bert]) {
    const page = await browser.page();
    await page.goto(`${base}/`);
    // The server checks that the domain receives mail (example.com says it does not), and sends nothing here: it only
    // prints the emails.
    const email = `${name}@ligungi.org`;
    json(await api(page, 'POST', '/api/signup', { username: name, password: 'correct horse battery', birthDate: '1990-01-01', email }), 'signup');
    json(await api(page, 'POST', '/api/account/email/verify', { token: await confirmLink(email) }), 'confirm email');
    players.push(page);
  }
  // The contributor mark, which only the server command gives.
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/server/src/cli.ts', 'contributor', 'add', ally, 'code'], { cwd: ROOT, env });
  // A third player who has not confirmed the email yet, for the screen that asks to.
  const waiting = { page: await browser.page() };
  await waiting.page.goto(`${base}/`);
  json(
    await api(waiting.page, 'POST', '/api/signup', {
      username: `cleo${suffix}`,
      password: 'correct horse battery',
      birthDate: '1990-01-01',
      email: `cleo${suffix}@ligungi.org`,
    }),
    'signup',
  );
  const [first, second] = players as [Page, Page];
  const settings = { mode: 'advanced', rated: false, timeControl: { initial: 600, increment: 5 }, daysPerMove: null, color: 'white', freeDraft: false };
  const { seekId } = json<{ seekId: string }>(await api(first, 'POST', '/api/seeks', settings), 'seek');
  const { gameId } = json<{ gameId: string }>(await api(second, 'POST', `/api/seeks/${seekId}/accept`), 'accept');
  // The chat with messages and, where it is off screen, their count beside the opponent's name.
  json(await api(second, 'POST', `/api/games/${gameId}/chat`, { phrase: 'goodLuck' }), 'chat');
  const challenge = json<{ id: string }>(await api(first, 'POST', '/api/challenges', { ...settings, mode: 'beginner', timeControl: null }), 'challenge');
  await api(first, 'POST', `/api/users/${bert}/follow`);
  const arena = json<{ current: { id: string } | null }>(await api(first, 'GET', '/api/arena'), 'arena').current;
  const swiss = json<{ current: { id: string } | null }>(await api(first, 'GET', '/api/swiss'), 'swiss').current;
  const scheduled = json<{ id: string }>(await api(first, 'POST', '/api/scheduled', { ...settings, startsAt: Date.now() + 2 * 3_600_000 }), 'scheduled');

  const real = (path: string) =>
    path === '/abcd1234'
      ? `/${gameId}`
      : path.startsWith('/@/someone')
        ? path.replace('/@/someone', `/@/${ally}`)
        : path === '/arena/abcd1234'
          ? arena
            ? `/arena/${arena.id}`
            : null
          : path === '/swiss/abcd1234'
            ? swiss
              ? `/swiss/${swiss.id}`
              : null
            : path === '/scheduled/abcd1234'
              ? `/scheduled/${scheduled.id}`
              : path;
  const visitor = { page: await browser.page() };
  await visitor.page.goto(`${base}/`);
  const player = { page: first };
  const signedIn = [
    '/',
    '/settings',
    '/account',
    '/account/privacy',
    '/account/security',
    '/account/data',
    '/friends',
    '/puzzles/dashboard',
    `/@/${ally}`,
    `/@/${ally}/insights`,
    `/${gameId}`,
    `/challenge/${challenge.id}`,
    `/scheduled/${scheduled.id}`,
  ];

  for (const theme of THEMES) {
    await setTheme(visitor.page, theme);
    for (const path of PATHS.filter(only).map(real)) if (path) await checkPage(visitor, browser, base, path, theme, 'visitor');
    await setTheme(player.page, theme);
    for (const path of signedIn) if (only(path)) await checkPage(player, browser, base, path, theme, ally);
    await setTheme(waiting.page, theme);
    for (const path of ['/', '/account/data']) if (only(path)) await checkPage(waiting, browser, base, path, theme, `cleo${suffix}`);
  }
  await checkDialog(player.page, base);
} finally {
  await closeAll();
}

if (findings.length) {
  console.error(`\n${findings.length} accessibility problems:\n${findings.join('\n')}`);
  process.exitCode = 1;
} else console.log('\nNo accessibility problems found.');
