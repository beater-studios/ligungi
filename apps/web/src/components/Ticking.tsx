// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentChildren } from 'preact';
import { useNow } from '../arena/arena.ts';

/** The part of a page that changes every second, drawn again on its own instead of with the whole page. */
export const Ticking = ({ children }: { readonly children: (now: number) => ComponentChildren }) => <>{children(useNow())}</>;
