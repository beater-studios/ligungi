// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LESSON_STAGE_IDS, PRACTICE_POSITIONS } from '@ligungi/content';

/**
 * Every screen of the site, as checked for accessibility: by axe in jsdom (test/a11y.test.tsx) and in a real browser
 * (scripts/a11y/browser.ts). `abcd1234` stands for a game, an Arena, a Swiss or a scheduled game and `someone` for a player; the browser check puts
 * real ones in their place.
 */
export const PATHS: readonly string[] = [
  '/',
  '/learn',
  '/learn/sheet',
  '/lessons',
  `/lessons/${LESSON_STAGE_IDS[0]}/1`,
  '/practice',
  `/practice/${PRACTICE_POSITIONS[0]!.id}`,
  '/computer',
  '/analysis',
  '/editor',
  '/coordinates',
  '/puzzles',
  '/puzzles/daily',
  '/streak',
  '/storm',
  '/explorer',
  '/games',
  '/study',
  '/tv',
  '/players',
  '/ranking',
  '/ranking/puzzles',
  '/achievements',
  '/events',
  '/settings',
  '/holidays',
  '/account',
  '/login',
  '/signup',
  '/about',
  '/faq',
  '/contact',
  '/sites',
  '/mentions',
  '/press',
  '/tour',
  '/terms',
  '/privacy',
  '/accessibility',
  '/arena',
  '/arena/abcd1234',
  '/arena/overlay',
  '/arena/season',
  '/arena/season/S0',
  '/swiss',
  '/swiss/abcd1234',
  '/scheduled/abcd1234',
  '/abcd1234',
  '/@/someone',
  '/@/someone/overlay',
  '/nowhere',
];
