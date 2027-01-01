// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Writes `ports/content` from the site's content (`packages/@ligungi/content`), for the ports to carry. Run it again
 * after any change to the puzzles or to how they are judged:
 *
 *   npm run content
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { CONTENT_DIR, PUZZLES_PATH, puzzlesText, readRows } from './puzzles.ts';

mkdirSync(CONTENT_DIR, { recursive: true });
const text = puzzlesText();
writeFileSync(PUZZLES_PATH, text);
console.log(`${relative(process.cwd(), PUZZLES_PATH)}: ${readRows(PUZZLES_PATH).length} rows, ${Math.round(text.length / 1024)} KiB`);
