// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ContributionArea } from '@ligungi/protocol';
import { listText, useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';

/**
 * Thanks a player who helped build the site, on their profile only: beside a name elsewhere it could pass for a
 * moderator's mark. Leads to the About page, which says how to contribute.
 */
export const ContributorMark = ({ areas }: { readonly areas: readonly ContributionArea[] }) => {
  const t = useT();
  if (areas.length === 0) return null;
  return (
    <a class="ligungi-contributor" href="/about">
      <span data-icon={icons.Cogs} aria-hidden="true" />
      <span>
        {t.profile.contributes(
          listText(
            t,
            areas.map((area) => t.profile.contributionAreas[area]),
          ),
        )}
      </span>
    </a>
  );
};
