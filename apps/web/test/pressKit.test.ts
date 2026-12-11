// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRESS_ASSETS } from '../src/pages/pressAssets.ts';

const PRESS = fileURLToPath(new URL('../public/press', import.meta.url));

/** Width and height from a PNG's header or a JPEG's frame marker. */
const sizeOf = (file: string): [number, number] => {
  const bytes = readFileSync(file);
  if (bytes.toString('ascii', 1, 4) === 'PNG') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xc3) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error(`no size in ${file}`);
};

describe('press kit', () => {
  it('lists files that exist, at the size it shows', () => {
    for (const asset of PRESS_ASSETS) {
      expect(sizeOf(`${PRESS}/${asset.file}`), asset.file).toEqual([asset.width, asset.height]);
      if (asset.thumb) expect(existsSync(`${PRESS}/thumbs/${asset.file}`), `thumbs/${asset.file}`).toBe(true);
    }
  });

  it('has no file that the page does not show', () => {
    const listed = new Set(PRESS_ASSETS.map((asset) => asset.file));
    const files = readdirSync(PRESS, { withFileTypes: true }).filter((entry) => entry.isFile());
    expect(files.map((entry) => entry.name).filter((name) => !listed.has(name))).toEqual([]);
    const thumbs = new Set(PRESS_ASSETS.filter((asset) => asset.thumb).map((asset) => asset.file));
    expect(readdirSync(`${PRESS}/thumbs`).filter((name) => !thumbs.has(name))).toEqual([]);
  });
});
