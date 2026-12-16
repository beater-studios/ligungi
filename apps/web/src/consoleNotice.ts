// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { getT } from './i18n/index.ts';
import { SOURCE_URL } from './source.ts';

/** Warns whoever opens the browser's console against pasting code there, a common way to steal accounts, and points to the repository. */
export const showConsoleNotice = (out: Pick<Console, 'log'> = console): void => {
  const words = getT().devConsole;
  out.log(`%c${words.title}`, 'font-size: 2.5em; font-weight: bold; color: #c33');
  out.log(`%c${words.warning}`, 'font-size: 1.3em');
  out.log(`%c${words.contribute} ${SOURCE_URL}`, 'font-size: 1.1em');
};
