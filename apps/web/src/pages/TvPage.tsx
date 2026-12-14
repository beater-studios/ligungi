// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { applyMove, MODES, parseFen, parseMove, type Mode, type Move, type Position } from '@ligungi/engine';
import type { TvGame } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { LivePlayer } from '../game/LivePlayer.tsx';
import { useMoveText, type ListedMove } from '../game/notation.ts';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { speedText, useT, type Messages } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { useLiveGames } from '../game/liveGames.ts';

/** What game it is, in one line: mode, clock, rated or casual, and the move it is at. */
const gameLine = (t: Messages, game: TvGame): string =>
  [t.modes[game.mode], speedText(t, game), game.rated ? t.rated : t.casual, t.tv.move(game.plies)].join(' · ');

/** The game's last moves in the viewer's notation, each with its ply number; empty if they do not replay. */
const recentMoves = (game: TvGame, text: (position: Position, move: Move) => ListedMove) => {
  const listed: (ListedMove & { readonly ply: number })[] = [];
  try {
    let position = parseFen(game.recent.fen);
    const first = game.plies - game.recent.moves.length + 1;
    for (const [i, raw] of game.recent.moves.entries()) {
      const move = parseMove(raw);
      if (!move) return [];
      listed.push({ ...text(position, move), ply: first + i });
      position = applyMove(position, move);
    }
  } catch {
    return [];
  }
  return listed;
};

/** The strongest game, large: the board beside the players, what game it is, who watches, its last moves and a way in. */
const Featured = ({ game, since }: { game: TvGame; since: number }) => {
  const t = useT();
  const moveText = useMoveText();
  const moves = recentMoves(game, moveText);
  return (
    <section class="ligungi-card ligungi-tv-featured" aria-labelledby="tv-featured">
      {/* The board is a second way to the game, for the mouse: Watch is the one in the reading order. */}
      <a class="ligungi-tv-featured__board" href={`/${game.id}`} tabIndex={-1} aria-hidden="true">
        <MiniBoard fen={game.fen} />
      </a>
      <div class="ligungi-tv-featured__side">
        <h2 id="tv-featured" class="ligungi-tv-featured__label">
          {t.tv.featured}
        </h2>
        <div class="ligungi-tv-featured__player is-black">
          <LivePlayer game={game} color="black" since={since} />
        </div>
        <p class="ligungi-tv-featured__line">{gameLine(t, game)}</p>
        {game.spectators > 0 && (
          <p class="ligungi-tv-featured__spectators" data-icon={icons.Eye}>
            {t.game.spectators(game.spectators)}
          </p>
        )}
        <div class="ligungi-tv-featured__moves">
          {moves.length > 0 && (
            <>
              <h3>{t.tv.recentMoves}</h3>
              <ol>
                {moves.map((move) => (
                  <li key={move.ply} {...(move.full ? { title: move.full } : {})}>
                    <span class="ligungi-tv-featured__ply">{move.ply}.</span> {move.text}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
        <div class="ligungi-tv-featured__player is-white">
          <LivePlayer game={game} color="white" since={since} />
        </div>
        <a class="button ligungi-tv-featured__watch" href={`/${game.id}`} data-icon={icons.Eye}>
          {t.tv.watch}
        </a>
      </div>
    </section>
  );
};

/** One of the other games: a small board between the players, what game it is and who watches. */
const GameCard = ({ game, since }: { game: TvGame; since: number }) => {
  const t = useT();
  return (
    <a class="ligungi-card ligungi-tv-game" href={`/${game.id}`}>
      <LivePlayer game={game} color="black" since={since} />
      <MiniBoard fen={game.fen} />
      <LivePlayer game={game} color="white" since={since} />
      <span class="ligungi-tv-game__meta">
        <span class="ligungi-tv-game__line">{gameLine(t, game)}</span>
        {game.spectators > 0 && (
          <span class="ligungi-tv-game__spectators" data-icon={icons.Eye}>
            <span aria-hidden="true">{game.spectators}</span>
            <span class="ligungi-sr-only">{t.game.spectators(game.spectators)}</span>
          </span>
        )}
      </span>
    </a>
  );
};

/**
 * Correspondence games in progress, the most recently moved first: apart from the live ones, since their moves come days
 * apart. Loaded once with the page; nothing is shown while there are none.
 */
const Correspondence = () => {
  const t = useT();
  const [games, setGames] = useState<readonly TvGame[]>([]);
  useEffect(() => {
    let alive = true;
    api
      .get<TvGame[]>('/api/tv/correspondence')
      .then((list) => alive && setGames(list))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (games.length === 0) return null;
  return (
    <section class="ligungi-tv__others" aria-labelledby="tv-correspondence">
      <h2 id="tv-correspondence" class="ligungi-tv__others-title">
        {t.tv.correspondenceGames}{' '}
        <a class="text ligungi-tv__channel-link" href="/tv/correspondence" data-icon={icons.AnalogTv}>
          {t.tv.correspondenceChannel}
        </a>
      </h2>
      <div class="ligungi-tv__grid">
        {games.map((game) => (
          <GameCard key={game.id} game={game} since={0} />
        ))}
      </div>
    </section>
  );
};

/** Games in progress, followed live: the strongest one large, the rest in a grid below, with a filter by mode and a link to its channel. */
export const TvPage = () => {
  const t = useT();
  const { games, since, failed } = useLiveGames();
  const [mode, setMode] = useState<Mode | null>(null);

  // The server sends the strongest games first, so the first one shown is the featured one.
  const all = games ?? [];
  const shown = all.filter((game) => mode === null || game.mode === mode);
  const [featured, ...rest] = shown;
  const count = (m: Mode | null) => (m === null ? all.length : all.filter((game) => game.mode === m).length);

  return (
    <main class="ligungi-page ligungi-tv">
      <header class="ligungi-tv__head">
        <h1>
          {t.tv.title}
          {all.length > 0 && <span class="ligungi-live-badge">{t.tv.liveCount(all.length)}</span>}
        </h1>
        <div class="ligungi-segmented ligungi-tv__modes" role="group" aria-label={t.common.mode}>
          {([null, ...MODES] as const).map((m) => (
            <button
              key={m ?? 'all'}
              type="button"
              class={[m === mode ? 'active' : '', games !== null && count(m) === 0 ? 'is-empty' : ''].filter(Boolean).join(' ')}
              aria-pressed={m === mode}
              onClick={() => setMode(m)}
            >
              {m === null ? t.tv.all : t.modes[m]}
              {games !== null && (
                <>
                  {' '}
                  <span class="ligungi-tv__count">{count(m)}</span>
                </>
              )}
            </button>
          ))}
        </div>
        <a class="button button-empty text ligungi-tv__channel" href={`/tv/${mode ?? 'best'}`} data-icon={icons.AnalogTv}>
          {t.tv.openChannel}
        </a>
      </header>
      {games === null && <p class="ligungi-notice">{failed ? t.genericError : t.common.loading}</p>}
      {games !== null && !featured && (
        <div class="ligungi-card ligungi-tv__empty">
          <p>{all.length === 0 ? t.tv.empty : t.tv.emptyMode}</p>
          <div class="ligungi-tv__empty-links">
            <a class="button" href="/">
              {t.tv.play}
            </a>
            <a class="button button-empty" href="/players">
              {t.tv.recentGames}
            </a>
          </div>
        </div>
      )}
      {featured && <Featured game={featured} since={since} />}
      {rest.length > 0 && (
        <section class="ligungi-tv__others" aria-labelledby="tv-others">
          <h2 id="tv-others" class="ligungi-tv__others-title">
            {t.tv.otherGames}
          </h2>
          <div class="ligungi-tv__grid">
            {rest.map((game) => (
              <GameCard key={game.id} game={game} since={since} />
            ))}
          </div>
        </section>
      )}
      <Correspondence />
    </main>
  );
};
