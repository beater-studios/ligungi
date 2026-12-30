// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { configWarnings, loadConfig } from '../src/config.ts';

const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
const listed = [...example.matchAll(/^([A-Z_]+)=$/gm)].map(([, name]) => name!);

describe('the settings', () => {
  it('left empty, as in a copy of the example file, are the ones not set', () => {
    const empty = loadConfig(Object.fromEntries(listed.map((name) => [name, ''])));
    expect(empty).toMatchObject({
      port: 4000,
      host: '0.0.0.0',
      databasePath: 'data/ligungi.db',
      staticDir: null,
      secureCookies: false,
      trustProxy: 'none',
      abortAfterMs: 60_000,
      claimAfterMs: 30_000,
      arenas: true,
      mailPlan: 'free',
      siteOrigin: 'http://localhost:5173',
    });
  });

  it('are all in the example file', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    const table = readme.split('Server environment variables')[1]!.split('\n\n')[1]!;
    const documented = table.split('\n').flatMap((row) => [...(row.split('|')[1] ?? '').matchAll(/`([A-Z_]+)`/g)].map(([, name]) => name!));
    expect(documented.length).toBeGreaterThan(30);
    expect(documented.filter((name) => !listed.includes(name))).toEqual([]);
  });

  it('stop the server when they are not what they should be, instead of being read as something else', () => {
    for (const [name, values] of Object.entries({
      PORT: ['abc', '-1', '70000', '40.5'],
      ABORT_AFTER_MS: ['0', '1m', '1e4'],
      CLAIM_AFTER_MS: ['0', 'x'],
      SMTP_PORT: ['0', 'x'],
      SECURE_COOKIES: ['TRUE', '1', 'yes'],
      CLOUDFLARE_WEB_ANALYTICS: ['on'],
      ARENAS: ['false', 'no'],
    }))
      for (const value of values) expect(() => loadConfig({ [name]: value }), `${name}=${value}`).toThrow(name);
    expect(loadConfig({ PORT: '0', SECURE_COOKIES: 'true', ARENAS: 'off', ABORT_AFTER_MS: '5000' })).toMatchObject({
      port: 0,
      secureCookies: true,
      arenas: false,
      abortAfterMs: 5000,
    });
  });

  it('warn when players would be at risk', () => {
    const warnings = (env: NodeJS.ProcessEnv) => configWarnings(loadConfig(env), env).map((text) => text.split(' ')[0]);
    expect(warnings({})).toEqual([]);
    expect(warnings({ SITE_ORIGIN: 'https://example.org' })).toEqual(['SECURE_COOKIES']);
    expect(warnings({ SITE_ORIGIN: 'https://example.org', SECURE_COOKIES: 'true', NODE_ENV: 'production' })).toEqual(['SMTP_HOST']);
    const mail = { SMTP_HOST: 'smtp.example.org', MAIL_FROM: 'a@example.org' };
    expect(warnings({ SITE_ORIGIN: 'https://example.org', SECURE_COOKIES: 'true', NODE_ENV: 'production', ...mail })).toEqual([]);
  });
});
