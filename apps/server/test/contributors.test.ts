// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import type { UserProfile } from '@ligungi/protocol';
import { contributorCommand } from '../src/contributors.ts';
import { Users } from '../src/users.ts';
import { signup, useServer } from './helpers.ts';

const { start: startServer, client } = useServer();

it('gives and takes back the contributor mark only with the server command, on the profile and in the data export', async () => {
  const at = Date.UTC(2026, 11, 29);
  const server = await startServer({ now: () => at });
  const { db } = server.app;
  const run = (...args: string[]) => contributorCommand(new Users(db, () => at), ['contributor', ...args]);
  const [gon, killua] = [client(), client()];
  await signup(gon, 'Gon');
  await signup(killua, 'Killua');
  const areas = async (name: string) => (await client().request<UserProfile>('GET', `/api/users/${name}`)).data.contributions;

  expect(await areas('Gon')).toEqual([]);
  expect(run('list')).toEqual({ code: 0, output: 'no contributors' });
  expect(run('add', 'gon', 'translations')).toEqual({ code: 0, output: 'Gon now has the mark for translations' });
  expect(run('add', 'Gon', 'code').code).toBe(0);
  expect(run('add', 'Gon', 'code')).toEqual({ code: 0, output: 'Gon already has the mark for code' });
  expect(await areas('Gon')).toEqual(['code', 'translations']);
  expect(await areas('Killua')).toEqual([]);
  expect(run('list').output).toBe('Gon: code, translations');
  expect((await gon.request<{ contributions: unknown }>('GET', '/api/account/export')).data.contributions).toEqual([
    { area: 'code', date: new Date(at).toISOString() },
    { area: 'translations', date: new Date(at).toISOString() },
  ]);

  expect(run('remove', 'Gon', 'code')).toEqual({ code: 0, output: 'Gon no longer has the mark for code' });
  expect(run('remove', 'Gon', 'code')).toEqual({ code: 0, output: 'Gon does not have the mark for code' });
  expect(await areas('Gon')).toEqual(['translations']);

  expect(run('add', 'Leorio', 'code')).toEqual({ code: 1, output: 'no user named Leorio' });
  for (const args of [[], ['add', 'Gon'], ['add', 'Gon', 'donations'], ['make', 'Gon', 'code']]) expect(run(...args).code).toBe(2);

  expect((await gon.request('POST', '/api/account/delete', { password: 'segredo123' })).status).toBe(200);
  expect(run('list').output).toBe('no contributors');
});
