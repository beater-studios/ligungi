// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GameSummary, LobbyView } from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { LivePlayer } from '../../game/LivePlayer.tsx';
import { MiniBoard } from '../../components/MiniBoard.tsx';
import { speedText, useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';
import { useLiveGames } from '../../game/liveGames.ts';

/** `game` as it stands now, with the clock of the side to move stopped at the time it shows. */
const stopped = (game: GameSummary, since: number): GameSummary => {
  if (!game.clock?.running) return game;
  const { running } = game.clock;
  return { ...game, clock: { ...game.clock, [running]: Math.max(0, game.clock[running] - (performance.now() - since)), running: null } };
};

/**
 * The strongest live game, following every move with its clocks, as on the TV, and how many are online and playing.
 * It moves beside the rest of the page, so it can be paused (WCAG 2.2.2): the board and clocks stay as they were.
 */
export const Live = ({ lobby }: { lobby: LobbyView | null }) => {
  const t = useT();
  const { games, since, failed } = useLiveGames();
  const [paused, setPaused] = useState<GameSummary | null>(null);
  const game = paused ?? games?.[0];
  return (
    <section class="ligungi-card ligungi-home__live">
      <div class="ligungi-home__card-head">
        <h2>{t.home.liveTitle}</h2>
        {game && (
          <button type="button" class="ligungi-home__live-pause" onClick={() => setPaused(paused ? null : stopped(game, since))}>
            {paused ? t.home.resumeLive : t.home.pauseLive}
          </button>
        )}
        <a class="text" data-icon={icons.AnalogTv} href="/tv">
          {t.home.tvLink}
        </a>
      </div>
      {game ? (
        <a class="ligungi-home__live-game" href={`/${game.id}`}>
          <LivePlayer game={game} color="black" since={since} />
          <MiniBoard fen={game.fen} />
          <LivePlayer game={game} color="white" since={since} />
          <span class="ligungi-home__live-mode">
            {t.modes[game.mode]} · {speedText(t, game)}
          </span>
        </a>
      ) : (
        <p class="ligungi-notice">{games === null ? (failed ? t.genericError : t.common.loading) : t.home.noTv}</p>
      )}
      <p class="ligungi-home__counters">
        <span>
          <strong class="ligungi-home__online">{lobby?.online ?? 0}</strong> {t.home.online(lobby?.online ?? 0)} ·{' '}
          <strong>{lobby?.playing ?? 0}</strong> {t.home.live}
        </span>
        <a href="/players">{t.home.playersLink}</a>
      </p>
    </section>
  );
};
