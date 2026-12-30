// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useRef, useState } from 'preact/hooks';

/** Something the page says, told apart from the same words said before: a second "wrong" in a row is read again. */
export interface Notice {
  readonly text: string;
  readonly id: number;
}

/** What the page says now, for the screen and for `BlindPanel`. */
export const useNotice = (): readonly [Notice | null, (text: string | null) => void] => {
  const [notice, setNotice] = useState<Notice | null>(null);
  const count = useRef(0);
  const say = useCallback((text: string | null) => setNotice(text === null ? null : { text, id: ++count.current }), []);
  return [notice, say];
};
