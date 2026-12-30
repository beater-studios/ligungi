// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { opensLongPage } from '../../src/i18n/content/pages.ts';
import { INFO_KINDS } from '../../src/pages/infoKinds.ts';

it('waits for the text of every long page opened straight from its address', () => {
  // The news has files of its own, loaded apart.
  const opened = [...INFO_KINDS.filter((kind) => kind !== 'news'), 'learn'];
  expect(opened.filter((page) => !opensLongPage(`/${page}`))).toEqual([]);
  expect(['/', '/news', '/about/us', '/lessons'].filter(opensLongPage)).toEqual([]);
});
