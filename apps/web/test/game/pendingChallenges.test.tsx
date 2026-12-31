// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, submit } from '../support/site.tsx';
import { failure, status } from '../support/server.ts';
import { ALICE } from '../support/fixtures.ts';

beforeEach(resetSite);

const settings = { mode: 'advanced', rated: false, timeControl: { initial: 600, increment: 5 }, daysPerMove: null, color: 'random' };
const sent = (id: string, to: string) => ({
  id,
  settings,
  challenger: { name: 'alice', user: null, rating: null, look: null },
  destination: { name: to, user: null, rating: null, look: null },
  mine: true,
  status: 'open',
  gameId: null,
});
const refusal = {
  error: 'Too many pending challenges. Wait for one to be answered.',
  code: 'tooManyChallenges',
  pending: [sent('aaaaaaaa', 'bert'), sent('bbbbbbbb', 'cleo')],
};

const openFriend = async () => {
  await openSite('/', { account: ALICE });
  await click(findAll('.ligungi-home__actions button').find((element) => element.textContent?.includes('Play with a friend')));
  return find<HTMLFormElement>('form.ligungi-create');
};
const rows = () => findAll('.ligungi-create__pending li');

describe('too many pending challenges', () => {
  it('lists the challenges in the way and cancels one from the dialog', async () => {
    server.post('/api/challenges', status(429, refusal));
    server.delete('/api/challenges/aaaaaaaa', { ok: true });
    const form = await openFriend();
    await submit(form);
    expect(find('form.ligungi-create .error').textContent).toContain('Too many pending challenges');
    expect(rows().map((row) => row.querySelector('span')?.firstChild?.textContent)).toEqual(['Your challenge to bert', 'Your challenge to cleo']);
    expect(rows()[0]!.textContent).toContain('Advanced');
    const cancel = rows()[0]!.querySelector('button')!;
    expect(document.getElementById(cancel.getAttribute('aria-describedby')!)?.textContent).toContain('Your challenge to bert');
    await click(cancel);
    expect(server.callsTo('/api/challenges/aaaaaaaa', 'DELETE')).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    expect(findAll('form.ligungi-create .error')).toHaveLength(0);
  });

  it('drops one that is already gone and says why another could not be canceled', async () => {
    server.post('/api/challenges', status(429, refusal));
    server.delete('/api/challenges/aaaaaaaa', failure(404, 'challengeNotFound'));
    server.delete('/api/challenges/bbbbbbbb', failure(429, 'tooManyRequests', 'Too many requests.'));
    const form = await openFriend();
    await submit(form);
    await click(rows()[0]!.querySelector('button'));
    expect(rows()).toHaveLength(1);
    await click(rows()[0]!.querySelector('button'));
    expect(rows()).toHaveLength(1);
    expect(find('form.ligungi-create .error').textContent).toBe('Too many requests.');
  });

  it('shows no list for another refusal', async () => {
    server.post('/api/challenges', failure(403, 'challengeRefused', 'This player is not taking challenges.'));
    const form = await openFriend();
    await submit(form);
    expect(find('form.ligungi-create .error').textContent).toContain('does not accept challenges');
    expect(findAll('.ligungi-create__pending')).toHaveLength(0);
  });
});
