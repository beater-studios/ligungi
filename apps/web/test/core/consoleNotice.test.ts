// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it, vi } from 'vitest';
import { showConsoleNotice } from '../../src/consoleNotice.ts';
import { getT } from '../../src/i18n/index.ts';
import { SOURCE_URL } from '../../src/source.ts';

it('warns about pasting code in the console and points to the repository', () => {
  const log = vi.fn();
  showConsoleNotice({ log });
  const text = log.mock.calls.map(([line]) => String(line)).join('\n');
  expect(text).toContain(getT().devConsole.warning);
  expect(text).toContain(SOURCE_URL);
});
