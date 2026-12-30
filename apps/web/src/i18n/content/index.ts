// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';
import { prefs, resolveLang } from '../../prefs/prefs.ts';
import { useStore } from '../../core/store.ts';
import { loads, loadPages, pageSource, type LongPage } from './pages.ts';

export { ACCESSIBILITY_UPDATED, LEGAL_UPDATED, LONG_PAGES, loadAllPages, loadPages, opensLongPage, pageSource, type LongPage } from './pages.ts';

export const usePage = (page: LongPage): string | null => {
  const lang = resolveLang(useStore(prefs).lang);
  useStore(loads);
  useEffect(() => void loadPages(lang), [lang, page]);
  return pageSource(lang, page);
};
