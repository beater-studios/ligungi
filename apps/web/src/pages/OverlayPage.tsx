// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { positionOptionsOf, opposite, type Color, type Move } from '@ligungi/engine';
import { isByoyomi, type LiveGame } from '@ligungi/protocol';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, ApiError } from '../core/api.ts';
import { BoardView } from '../components/BoardView.tsx';
import { ClockBox, UserBox, type RoundClock, type RoundPlayer } from '../game/RoundLayout.tsx';
import { replayGame } from '../game/replay.ts';
import { playerName, useT } from '../i18n/index.ts';
import { useLocation } from '../core/router.ts';
import { useGameSocket } from './game/useGameSocket.ts';

/** How often the page asks whether the player started a game, and how often while one goes on, which rarely changes. */
export const OVERLAY_POLL_MS = 5000;
export const PLAYING_POLL_MS = 15_000;
/** Without an answer it asks less and less often, down to this. */
const MAX_POLL_MS = 60_000;

/** The same list every time, so the board is only drawn again when something on it changes. */
const NO_MOVES: readonly Move[] = [];

/** One game, drawn the way any spectator sees it, from the streamer's side. */
const OverlayGame = ({ id, name, coordinates }: { id: string; name: string; coordinates: boolean | undefined }) => {
  const t = useT();
  const { view, receivedAt } = useGameSocket(id);
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  const topHand = useRef<HTMLDivElement>(null);
  const bottomHand = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (topHand.current && bottomHand.current) setHands({ top: topHand.current, bottom: bottomHand.current });
  }, [view !== null]);
  const replay = useMemo(
    () => (view ? replayGame(view.mode, view.firstPlayer, positionOptionsOf(view), view.moves) : null),
    [view?.id, view?.moves.length, view?.moves[view.moves.length - 1]],
  );
  if (!view || !replay) return null;

  const streamer = (['white', 'black'] as const).find((color) => view.players[color].user?.name.toLowerCase() === name.toLowerCase());
  const bottom: Color = streamer ?? 'white';
  const top = opposite(bottom);
  const started = view.status === 'started';
  const player = (color: Color): RoundPlayer => {
    const p = view.players[color];
    return {
      name: playerName(t, p),
      rating: p.rating,
      provisional: p.provisional,
      ratingDiff: p.ratingDiff,
      look: p.look,
      first: view.firstPlayer === color,
      berserk: view.berserk[color],
    };
  };
  // Every clock is someone else's here: `mine` stays false, so the page never beeps or counts down out loud.
  const clockOf = (color: Color): RoundClock | null =>
    view.clock
      ? {
          ms: view.clock[color],
          since: receivedAt,
          running: started && view.clock.running === color,
          mine: false,
          byoyomi: isByoyomi(view.timeControl) ? view.timeControl : null,
        }
      : null;
  const [topClock, bottomClock] = [clockOf(top), clockOf(bottom)];

  return (
    <div class="round__app variant-standard">
      <div class="round__app__board main-board">
        {hands && (
          <BoardView
            position={replay.game.position}
            movableColor={null}
            moves={NO_MOVES}
            lastMove={replay.moves[replay.moves.length - 1] ?? null}
            orientation={bottom}
            handElements={hands}
            inspector={false}
            showCoordinates={coordinates}
          />
        )}
      </div>
      <div class="pocket is2d pocket-top" ref={topHand} />
      <div class="pocket is2d pocket-bottom" ref={bottomHand} />
      <div class="round__app__table" />
      <UserBox player={player(top)} color={top} position="top" />
      <UserBox player={player(bottom)} color={bottom} position="bottom" />
      {topClock && <ClockBox color={top} position="top" clock={topClock} turn={null} />}
      {bottomClock && <ClockBox color={bottom} position="bottom" clock={bottomClock} turn={null} />}
    </div>
  );
};

/**
 * A page for streaming software (an OBS browser source): only the board, the hands, the players and the clocks of the
 * player's live game, over a transparent background, following each new game on its own. It shows what any spectator
 * sees, never the player's own view (the draft plan, premoves, hidden pieces), even in a browser where they are signed
 * in. `?coords=0` or `?coords=1` hides or shows the coordinates whatever the browser's settings say.
 */
export const OverlayPage = ({ name }: { name: string }) => {
  const t = useT();
  const { search } = useLocation();
  const coords = new URLSearchParams(search).get('coords');
  const coordinates = coords === '0' ? false : coords === '1' ? true : undefined;
  const [game, setGame] = useState<string | null>(null);

  useEffect(() => {
    document.body.classList.add('ligungi-overlay');
    return () => document.body.classList.remove('ligungi-overlay');
  }, []);

  // The last game stays on screen until the next one starts.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const check = async (): Promise<void> => {
      let wait = OVERLAY_POLL_MS;
      try {
        const { gameId } = await api.get<LiveGame>(`/api/users/${encodeURIComponent(name)}/live`);
        if (!alive) return;
        failures = 0;
        if (gameId) {
          setGame(gameId);
          wait = PLAYING_POLL_MS;
        }
      } catch (error) {
        if (!alive || (error instanceof ApiError && error.code === 'userNotFound')) return;
        wait = Math.min(MAX_POLL_MS, OVERLAY_POLL_MS * 2 ** ++failures);
      }
      timer = setTimeout(() => void check(), wait);
    };
    void check();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [name]);

  return (
    <main class="round">
      <h1 class="ligungi-sr-only">{t.overlay.title(name)}</h1>
      {game && <OverlayGame key={game} id={game} name={name} coordinates={coordinates} />}
    </main>
  );
};
