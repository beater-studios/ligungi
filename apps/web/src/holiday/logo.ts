// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import logoUrl from '../assets/logo.svg';
import { useStore } from '../core/store.ts';
import { prefs } from '../prefs/prefs.ts';
import mochiUrl from './art/mochi.svg';
import { holiday } from './holiday.ts';

/** The site's logo: for the New Year, two rice cakes and an orange, its Japanese decoration and a tower of discs too. */
export const useLogo = (): string => {
  const { holidayDecor } = useStore(prefs);
  return useStore(holiday) === 'newYear' && holidayDecor ? mochiUrl : logoUrl;
};
