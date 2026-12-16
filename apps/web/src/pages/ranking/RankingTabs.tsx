// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, type Mode } from '@ligungi/engine';
import type { ModeStanding, RankingView } from '@ligungi/protocol';
import { useT } from '../../i18n/index.ts';

const standingText = (you: ModeStanding, provisional: string): string => (you.rank !== null ? `#${you.rank}` : you.provisional ? provisional : '');

const ModeLink = ({ mode, active, players, you }: { mode: Mode; active: boolean; players: number | null; you: ModeStanding | null }) => {
  const t = useT();
  return (
    <a class={`ligungi-ranking-mode${active ? ' active' : ''}`} href={`/ranking/${mode}`} aria-current={active ? 'page' : undefined}>
      <span class="ligungi-ranking-mode__name">{t.modes[mode]}</span>
      <span class="ligungi-ranking-mode__count">{players === null ? '' : t.ranking.inRanking(players)}</span>
      {you && (
        <span class="ligungi-ranking-mode__you">
          <span>
            {t.ranking.you}: <strong>{`${you.rating}${you.provisional ? '?' : ''}`}</strong>
          </span>
          <span class={you.rank !== null ? 'ligungi-ranking-mode__rank' : 'ligungi-ranking-mode__provisional'}>{standingText(you, t.ranking.provisional)}</span>
        </span>
      )}
    </a>
  );
};

/** The leaderboards to pick from: one per mode, and the puzzles'. `modes` is null until the server says who is on them. */
export const RankingTabs = ({
  active,
  modes,
  rule,
}: {
  readonly active: Mode | 'puzzles';
  readonly modes: RankingView['modes'] | null;
  readonly rule: string;
}) => {
  const t = useT();
  return (
    <nav class="ligungi-card ligungi-ranking-page__modes" aria-label={t.ranking.modes}>
      {MODES.map((mode) => (
        <ModeLink key={mode} mode={mode} active={mode === active} players={modes?.[mode].players ?? null} you={modes?.[mode].you ?? null} />
      ))}
      <a
        class={`ligungi-ranking-mode${active === 'puzzles' ? ' active' : ''}`}
        href="/ranking/puzzles"
        aria-current={active === 'puzzles' ? 'page' : undefined}
      >
        <span class="ligungi-ranking-mode__name">{t.puzzleRanking.title}</span>
        <span class="ligungi-ranking-mode__count">{t.puzzleRanking.tabHint}</span>
      </a>
      <p class="ligungi-ranking-page__rule">{rule}</p>
    </nav>
  );
};
