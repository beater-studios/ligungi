// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Writes `ports/content` from the site's content (`packages/@ligungi/content`) and its messages, for the ports to
 * carry. Run it again after any change to the puzzles, the lessons, the practice positions, how they are judged, or
 * the texts about them:
 *
 *   npm run content
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { LESSONS_PATH, PLAYS_PATH, PRACTICE_PATH, lessonsText, playsText, practiceText } from './lessons.ts';
import { CONTENT_DIR, PUZZLES_PATH, puzzlesText, readRows } from './puzzles.ts';
import { TEXTS_PATH, textsText } from './texts.ts';

/** Every file of the folder with what writes it. */
const FILES: readonly (readonly [string, () => string])[] = [
  [PUZZLES_PATH, puzzlesText],
  [LESSONS_PATH, lessonsText],
  [PLAYS_PATH, playsText],
  [PRACTICE_PATH, practiceText],
  [TEXTS_PATH, textsText],
];

if (import.meta.main) {
  mkdirSync(CONTENT_DIR, { recursive: true });
  for (const [path, write] of FILES) {
    const text = write();
    writeFileSync(path, text);
    console.log(`${relative(process.cwd(), path)}: ${readRows(path).length} rows, ${Math.round(Buffer.byteLength(text) / 1024)} KiB`);
  }
}
