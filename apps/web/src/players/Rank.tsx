// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { shownRank, type Rank } from '@ligungi/protocol';
import { useT, type Messages } from '../i18n/index.ts';

/** "3 kyu", "1 dan". */
export const rankName = (t: Messages, rank: Rank): string => (rank.kind === 'dan' ? t.ranks.dan(rank.level) : t.ranks.kyu(rank.level));

/** "3k", "1d". */
export const rankShort = (t: Messages, rank: Rank): string => (rank.kind === 'dan' ? t.ranks.danShort(rank.level) : t.ranks.kyuShort(rank.level));

interface RankProps {
  readonly rating: number | null | undefined;
  readonly provisional: boolean | undefined;
}

/** The short rank in brackets after a name ("[3k]"), with the full name for the tooltip and screen readers; nothing while the rating is provisional. */
export const RankTag = ({ rating, provisional }: RankProps) => {
  const t = useT();
  const rank = shownRank(rating, provisional);
  if (!rank) return null;
  const name = rankName(t, rank);
  return (
    <span class="ligungi-rank" title={name}>
      <span aria-hidden="true">[{rankShort(t, rank)}]</span>
      <span class="ligungi-sr-only">{name}</span>
    </span>
  );
};

/** The full rank ("3 kyu"), where there is room for it; nothing while the rating is provisional. */
export const RankName = ({ rating, provisional, class: className = 'ligungi-rank' }: RankProps & { readonly class?: string }) => {
  const t = useT();
  const rank = shownRank(rating, provisional);
  return rank ? <span class={className}>{rankName(t, rank)}</span> : null;
};
