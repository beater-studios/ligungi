// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, expect, it } from 'vitest';
import { LINKS } from '../../src/i18n/content/shared.tsx';
import { find, findAll, openSite, resetSite, settle } from '../support/site.tsx';

beforeEach(resetSite);

it('shows what ligungi costs, in columns that add up, and where to support it', async () => {
  await openSite('/costs');
  await settle();
  const rows = findAll('.ligungi-costs tr').map((row) => [...row.children].map((cell) => cell.textContent.replace(/\u00a0/g, ' ')));
  expect(rows).toEqual([
    ['What', 'A month', 'A year'],
    ["Server (ligungi's part)", 'R$ 34.00', 'R$ 407.94'],
    ['The ligungi.org domain', 'R$ 7.50', 'R$ 90.08'],
    ['Other services', 'R$ 0.00', 'R$ 0.00'],
    ['Total', 'R$ 41.50', 'R$ 498.02'],
  ]);
  expect(find('.ligungi-info__body').textContent).toContain('about US$ 7 a month, or US$ 87 a year');
  expect(find('.ligungi-info__body > a.button').getAttribute('href')).toBe(LINKS.support);
});
