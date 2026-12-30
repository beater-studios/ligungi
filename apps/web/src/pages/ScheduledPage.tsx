// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite } from '@ligungi/engine';
import { SCHEDULE, type ScheduledGameView, type ScheduledPlayer } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { arenaTime, countdown, timeZone, useNow } from '../arena/arena.ts';
import { LoadError } from '../components/LoadError.tsx';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { navigate } from '../core/router.ts';
import { session } from '../core/session.ts';
import { socket } from '../core/socket.ts';
import { useStore } from '../core/store.ts';
import { ruleTags, speedText, useT } from '../i18n/index.ts';
import { Avatar } from '../players/Avatar.tsx';
import { RankTag } from '../players/Rank.tsx';
import { attendanceText, icsFile, icsHref } from '../scheduled/scheduled.ts';

const Seat = ({ player }: { player: ScheduledPlayer | null }) => {
  const t = useT();
  if (!player) return <li class="ligungi-scheduled__seat is-open">{t.scheduled.openSeat}</li>;
  const attendance = attendanceText(t, player);
  return (
    <li class="ligungi-scheduled__seat">
      <Avatar name={player.name} look={player.look} />
      <span class="ligungi-scheduled__who">
        <span class="ligungi-scheduled__name">
          <a href={`/@/${player.name}`}>{player.name}</a>
          <RankTag rating={player.rating} provisional={player.provisional} />
          {player.rating !== null && (
            <span class="ligungi-scheduled__rating">
              {player.rating}
              {player.provisional ? '?' : ''}
            </span>
          )}
          {player.here && <span class="ligungi-scheduled__here">{t.scheduled.here}</span>}
        </span>
        {attendance && <small>{attendance}</small>}
      </span>
    </li>
  );
};

/**
 * One scheduled game: when it starts, who is in it, signing up or leaving, "I'm here" in the last minutes, and a
 * calendar file. The server starts the game at the time and sends both players to it.
 */
export const ScheduledPage = ({ id }: { id: string }) => {
  const t = useT();
  const s = t.scheduled;
  const { user } = useStore(session);
  const { data: game, error: failed, reload, set } = useLoad(`${id} ${user?.id}`, () => api.get<ScheduledGameView>(`/api/scheduled/${id}`));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const live = game !== null && (game.status === 'open' || game.status === 'full');
  const now = useNow(live);

  useEffect(() => {
    const unsubscribe = socket.subscribe(`scheduled:${id}`);
    const off = socket.on((message) => {
      if (message.t === 'scheduledGame' && message.game.id === id) set(() => message.game);
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [id, set]);

  // The server sends both players to the game; this covers a page that missed that message.
  useEffect(() => {
    if (game?.status === 'started' && game.gameId && game.role) navigate(`/${game.gameId}`, true);
  }, [game?.status, game?.gameId, game?.role]);

  if (!game)
    return (
      <main class="ligungi-page ligungi-challenge-page">
        <section class="ligungi-card ligungi-challenge__card">
          <h1>{s.title}</h1>
          {failed && <LoadError error={failed} onRetry={reload} />}
        </section>
      </main>
    );

  const act = async (action: 'join' | 'leave' | 'here') => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.post<ScheduledGameView>(`/api/scheduled/${id}/${action}`);
      set(() => next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const { settings, role } = game;
  const left = game.startsAt - now;
  const late = left < SCHEDULE.freeCancelMs;
  const checkInOpen = left <= SCHEDULE.checkInMs && left > -SCHEDULE.graceMs;
  const me = role === 'creator' ? game.creator : role === 'opponent' ? game.opponent : null;
  const other = role === 'creator' ? game.opponent : role === 'opponent' ? game.creator : null;
  const color = role === 'opponent' && settings.color !== 'random' ? opposite(settings.color) : settings.color;
  const tiles: Array<[string, string]> = [
    [t.common.mode, t.modes[settings.mode]],
    [t.challenge.time, speedText(t, settings)],
    [t.challenge.type, [settings.rated ? t.rated : t.casual, ...ruleTags(t, settings)].join(' · ')],
    [role ? t.common.yourColor : s.creatorColor, t.colorChoices[color]],
  ];

  return (
    <main class="ligungi-page ligungi-challenge-page ligungi-scheduled">
      <section class="ligungi-card ligungi-challenge__card">
        <p class="ligungi-challenge__label">{s.title}</p>
        <h1>{arenaTime(t, game.startsAt)}</h1>
        <p class="ligungi-scheduled__zone">{t.arena.timezone(timeZone())}</p>
        {live && left > 0 && (
          <p class="ligungi-scheduled__countdown" role="timer" aria-live="off">
            {s.startsIn(countdown(left))}
          </p>
        )}

        <ul class="ligungi-scheduled__seats">
          <Seat player={game.creator} />
          <Seat player={game.opponent} />
        </ul>

        <dl class="ligungi-challenge__tiles">
          {tiles.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {game.status === 'canceled' && <p class="ligungi-challenge__notice">{s.canceled}</p>}
        {game.status === 'missed' && <p class="ligungi-challenge__notice">{s.missed}</p>}
        {game.status === 'started' && game.gameId && (
          <>
            <p class="ligungi-challenge__notice">{s.started}</p>
            <a class="button ligungi-scheduled__action" href={`/${game.gameId}`}>
              {s.toGame}
            </a>
          </>
        )}

        {live && role === null && game.status === 'open' && (
          <>
            {user ? (
              <button type="button" class="button ligungi-button-good ligungi-scheduled__action" disabled={busy} onClick={() => void act('join')}>
                {s.join}
              </button>
            ) : (
              <p class="ligungi-challenge__notice">{s.loginToJoin}</p>
            )}
          </>
        )}

        {live && me && (
          <div class="ligungi-scheduled__mine" role="status">
            {game.status === 'open' ? (
              <p>{s.waitingSignup}</p>
            ) : checkInOpen ? (
              me.here ? (
                <p>{other?.here ? s.waitingStart : s.waitingOther(other?.name ?? '')}</p>
              ) : (
                <p>{s.checkInNow}</p>
              )
            ) : (
              <p>{s.checkInOpens}</p>
            )}
          </div>
        )}
        {live && me && game.status === 'full' && checkInOpen && !me.here && (
          <button type="button" class="button ligungi-button-good ligungi-scheduled__action" disabled={busy} onClick={() => void act('here')}>
            {s.imHere}
          </button>
        )}
        {live && me && (
          <div class="ligungi-scheduled__secondary">
            <a class="button button-empty" href={icsHref(icsFile(t, game, window.location.origin))} download={`ligungi-${game.id}.ics`}>
              {s.calendar}
            </a>
            {left > 0 && (
              <button type="button" class="button button-empty button-red" disabled={busy} onClick={() => void act('leave')}>
                {role === 'creator' ? s.cancel : s.leave}
              </button>
            )}
          </div>
        )}
        {live && me && game.status === 'full' && late && left > 0 && <p class="ligungi-scheduled__warning">{s.lateWarning}</p>}

        {error && <p class="error">{error}</p>}
      </section>

      <section class="ligungi-card ligungi-scheduled__how">
        <h2>{s.howTitle}</h2>
        <ul>
          {s.how.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </main>
  );
};
