// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useStore } from '../../core/store.ts';
import { session } from '../../core/session.ts';

/**
 * Open to moderators only while its marks are checked against what strong players think of real games; then to everyone.
 */
export const REVIEW_OPEN = false;

export const useReviewOpen = (): boolean => {
  const { moderator } = useStore(session);
  return REVIEW_OPEN || moderator;
};
