// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { PRESS_ASSETS } from '../../src/pages/pressAssets.ts';
import { findAll, openSite, resetSite } from '../support/site.tsx';

beforeEach(resetSite);

describe('press kit page', () => {
  it('downloads each image under its own name, with a label that tells them apart', async () => {
    await openSite('/press');
    const links = findAll<HTMLAnchorElement>('.ligungi-press__download');
    expect(links.map((link) => [link.getAttribute('href'), link.getAttribute('download')])).toEqual(
      PRESS_ASSETS.map((asset) => [`/press/${asset.file}`, `ligungi-${asset.file}`]),
    );
    const labels = links.map((link) => link.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(labels.length);
  });
});
