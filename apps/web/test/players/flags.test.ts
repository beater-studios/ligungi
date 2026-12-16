// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { COUNTRIES } from '@ligungi/protocol';
import { expect, it } from 'vitest';
import { flagUrl } from '../../src/players/flags.ts';

it('has a flag for every country a profile can name', () => {
  expect(COUNTRIES.filter((country) => !flagUrl(country))).toEqual([]);
});
