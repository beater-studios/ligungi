// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UserRef } from '@ligungi/protocol';
import { refName, useT } from '../i18n/index.ts';

/** A player's name linked to their profile; a deleted account has no profile, so it is only its words. */
export const UserName = ({ user, class: className }: { readonly user: UserRef; readonly class?: string }) => {
  const t = useT();
  return user.deleted ? (
    <span class={`ligungi-deleted-account${className ? ` ${className}` : ''}`}>{refName(t, user)}</span>
  ) : (
    <a href={`/@/${user.name}`} class={className}>
      {user.name}
    </a>
  );
};
