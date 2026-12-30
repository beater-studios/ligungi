// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALICE, me } from '../support/fixtures.ts';
import { FakeServer, FakeWebSocket, failure, unreachable } from '../support/server.ts';

const server = new FakeServer();
globalThis.fetch = server.fetch;
Object.assign(globalThis, { WebSocket: FakeWebSocket });

/** The session and the socket as a page finds them on opening. */
const load = async () => {
  vi.resetModules();
  const { loadSession, openUnanswered, session } = await import('../../src/core/session.ts');
  const { socket } = await import('../../src/core/socket.ts');
  return { loadSession, openUnanswered, session, socket };
};

beforeEach(() => {
  vi.useFakeTimers();
  server.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a page opened without an answer about who is signed in', () => {
  it('shows as signed out, and asks again until the server answers', async () => {
    const { loadSession, openUnanswered, session } = await load();
    server.get('/api/me', failure(502, 'internal'));
    await loadSession().catch(openUnanswered);
    expect(session.get()).toEqual({ loaded: true, user: null, moderator: false, unknown: true });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.get().unknown).toBe(true);
    server.get('/api/me', me(ALICE));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(session.get()).toEqual({ loaded: true, user: ALICE, moderator: false });

    const asked = server.callsTo('/api/me').length;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(server.callsTo('/api/me')).toHaveLength(asked);
  });

  it('asks as soon as the socket connects, and takes signed out for an answer', async () => {
    const { loadSession, openUnanswered, session, socket } = await load();
    server.get('/api/me', unreachable);
    await loadSession().catch(openUnanswered);
    await vi.advanceTimersByTimeAsync(20_000);
    server.get('/api/me', me(null));
    socket.connect();
    await vi.advanceTimersByTimeAsync(10);
    expect(session.get()).toEqual({ loaded: true, user: null, moderator: false });
  });
});
