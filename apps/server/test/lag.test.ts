// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { ServerLag } from '../src/lag.ts';
import { useServer } from './helpers.ts';

const { start: startServer, client } = useServer();

it('adds what a message waits to what a move takes, following a slow spell but not a single hiccup', () => {
  const lag = new ServerLag();
  expect(lag.ms).toBe(1);
  lag.waited(-3);
  lag.waited(100);
  expect(lag.ms).toBe(20);
  for (let i = 0; i < 20; i++) lag.waited(100);
  for (let i = 0; i < 20; i++) lag.worked(50);
  expect(lag.ms).toBeGreaterThan(140);
  for (let i = 0; i < 40; i++) lag.waited(0);
  for (let i = 0; i < 40; i++) lag.worked(1);
  expect(lag.ms).toBe(1);
});

it('comes with the answer to a ping', async () => {
  await startServer();
  const c = client();
  await c.connect();
  c.send({ t: 'ping' });
  const pong = await c.waitFor((message) => message.t === 'pong');
  expect(pong).toEqual({ t: 'pong', server: expect.any(Number) as number, now: expect.any(Number) as number });
});
