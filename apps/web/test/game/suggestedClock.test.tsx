// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { click, find, findAll, openSite, resetSite, server, submit, type } from '../support/site.tsx';
import { ALICE } from '../support/fixtures.ts';

// Every mode suggests 10+5 today; a different suggestion for Introductory shows that the screens follow the mode.
vi.mock('@ligungi/protocol', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ligungi/protocol')>();
  return { ...actual, SUGGESTED_TIME: { ...actual.SUGGESTED_TIME, intro: { initial: 300, increment: 3 } } };
});

beforeEach(resetSite);

const pickMode = async (name: string, label: string) =>
  click(findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label)));

const openCreate = async () => {
  server.post('/api/seeks', { seekId: 'seek1' });
  await openSite('/', { account: ALICE });
  await click(findAll('.ligungi-home__actions button').find((element) => element.textContent?.includes('Create a game')));
  return find<HTMLFormElement>('form.ligungi-create');
};

describe('the suggested clock', () => {
  it('moves the highlight in quick pairing with the mode', async () => {
    server.get('/api/lobby', { seeks: [], playing: 0, online: 1 });
    await openSite('/');
    expect(find('.ligungi-pool--suggested .ligungi-pool__clock').textContent).toBe('10+5');
    await click(findAll('.ligungi-home__modes button').find((element) => element.textContent === 'Introductory'));
    expect(findAll('.ligungi-pool--suggested')).toHaveLength(1);
    expect(find('.ligungi-pool--suggested .ligungi-pool__clock').textContent).toBe('5+3');
  });

  it('sets the clock of a new game to the mode picked', async () => {
    const form = await openCreate();
    await pickMode('cg-mode', 'Introductory');
    expect(find('.ligungi-create__summary').textContent).toBe('5+3');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ mode: 'intro', timeControl: { initial: 300, increment: 3 } });
  });

  it('keeps a clock the player set when the mode changes', async () => {
    const form = await openCreate();
    await type(find<HTMLInputElement>('#cg-minutes'), '5');
    await pickMode('cg-mode', 'Introductory');
    expect(find('.ligungi-create__summary').textContent).toBe('15+5');
    await submit(form);
    expect(server.callsTo('/api/seeks', 'POST')[0]?.body).toMatchObject({ mode: 'intro', timeControl: { initial: 900, increment: 5 } });
  });
});
