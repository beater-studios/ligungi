// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // These tests solve every lesson exercise and replay every puzzle: under coverage on a slower machine, as in CI, a
    // correct test can take several times its usual second, past vitest's default of 5 seconds.
    testTimeout: 20_000,
  },
});
