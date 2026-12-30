// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { MailDomains, systemMailDns } from '../src/mail-domains.ts';
import { FakeMailDns } from './helpers.ts';

const HOUR = 3_600_000;

describe('MailDomains', () => {
  it('lets the address through when the DNS does not answer in time', async () => {
    const dns = new FakeMailDns();
    dns.resolveMx = () => new Promise(() => {});
    const domains = new MailDomains({ resolver: dns, now: Date.now, timeoutMs: 20 });
    expect(await domains.receives('gon@silent.example')).toBe(true);
  });

  it('asks the DNS once for lookups at the same time, and does not keep an answer it could not get', async () => {
    const dns = new FakeMailDns().set('flaky.example', { mx: 'ESERVFAIL' });
    const domains = new MailDomains({ resolver: dns, now: Date.now });
    expect(await Promise.all([domains.receives('a@x.example'), domains.receives('b@X.example.')])).toEqual([true, true]);
    expect(await domains.receives('a@flaky.example')).toBe(true);
    dns.set('flaky.example', {});
    expect(await domains.receives('a@flaky.example')).toBe(false);
    expect(dns.lookups.filter((entry) => entry.startsWith('mx'))).toEqual(['mx x.example', 'mx flaky.example', 'mx flaky.example']);
  });

  it('keeps an answer for hours, a refusal less than an acceptance, and a bounded number of domains', async () => {
    const clock = { now: 0 };
    const dns = new FakeMailDns().set('gone.example', {});
    const domains = new MailDomains({ resolver: dns, now: () => clock.now, maxEntries: 2 });
    const count = (domain: string) => dns.lookups.filter((entry) => entry === `mx ${domain}`).length;
    await domains.receives('a@kept.example');
    await domains.receives('a@gone.example');
    clock.now += HOUR - 1;
    await domains.receives('a@kept.example');
    await domains.receives('a@gone.example');
    expect([count('kept.example'), count('gone.example')]).toEqual([1, 1]);
    clock.now += 2;
    await domains.receives('a@gone.example');
    expect(count('gone.example')).toBe(2);
    clock.now += 5 * HOUR;
    await domains.receives('a@kept.example');
    expect(count('kept.example')).toBe(2);

    // Past the limit the oldest answer goes.
    for (const domain of ['one.example', 'two.example', 'three.example', 'two.example', 'one.example']) await domains.receives(`a@${domain}`);
    expect([count('one.example'), count('two.example'), count('three.example')]).toEqual([2, 1, 1]);
  });

  it('uses the system DNS outside the tests', () => {
    expect(typeof systemMailDns().resolveMx).toBe('function');
  });
});
