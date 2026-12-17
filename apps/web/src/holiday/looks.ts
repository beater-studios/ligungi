// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from '../i18n/index.ts';
import { useStore } from '../core/store.ts';
import { prefs, type Prefs } from '../prefs/prefs.ts';
import { holiday, type Holiday, type HolidayBoard, type HolidayPieces } from './holiday.ts';

/** The board and its lines, for the swatch. */
export const HOLIDAY_BOARD_FACES: Readonly<Record<HolidayBoard, readonly [string, string]>> = {
  snow: ['#bcd1e4', '#4d6f92'],
  fir: ['#24513a', '#e2bd5a'],
  starry: ['#1d2a4d', '#becdf0'],
  dawn: ['#ee9a86', '#34597f'],
};

/** The faces of both sides, for the swatch. */
export const HOLIDAY_PIECE_FACES: Readonly<Record<HolidayPieces, readonly [string, string]>> = {
  frost: ['#f6fbff', '#20476f'],
  festive: ['#fbf5e9', '#8e1b20'],
  gingerbread: ['#dba566', '#57301a'],
  gilded: ['#fbf3df', '#1c1414'],
};

export interface HolidayLooks {
  readonly now: Holiday | null;
  /** The holiday board and pieces in use; null when the player's own are. */
  readonly board: HolidayBoard | null;
  readonly pieces: HolidayPieces | null;
}

export const looksOf = (now: Holiday | null, current: Pick<Prefs, 'holidayBoard' | 'holidayPieces'>): HolidayLooks => ({
  now,
  board: now && current.holidayBoard,
  pieces: now && current.holidayPieces,
});

export const useHolidayLooks = (): HolidayLooks => looksOf(useStore(holiday), useStore(prefs));

export const holidayName = (t: Messages, now: Holiday): string => t.holiday.names[now];
