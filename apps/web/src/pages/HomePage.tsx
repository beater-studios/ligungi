// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Mode } from '@ligungi/engine';
import { type GameSummary, type LobbyView, type Me, type ScheduledGameView, type ScheduledList, type SeekView, type TimeControl } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { turns, waitingColor } from '../game/challenges.ts';
import { CreateGame, type CreateTarget } from '../game/CreateGame.tsx';
import { Modal } from '../components/Modal.tsx';
import { formatClock, playerName, settingsText, speedText, useT } from '../i18n/index.ts';
import { timeLeftOf, withDeadline, type TimedGame } from '../game/deadlines.ts';
import { arenaTime, useNow } from '../arena/arena.ts';
import { navigate, useLocation } from '../core/router.ts';
import { freshMe, session } from '../core/session.ts';
import { socket } from '../core/socket.ts';
import { useStore } from '../core/store.ts';
import { NextEventCard } from '../events/EventCard.tsx';
import { HolidayCard } from '../holiday/HolidayCard.tsx';
import { NewYearStrip } from '../holiday/NewYearStrip.tsx';
import { NewsCard } from '../news/NewsCard.tsx';
import { WrappedStrip } from '../wrapped/WrappedStrip.tsx';
import { DiscordInvite } from './home/DiscordInvite.tsx';
import { SupportCard } from './home/SupportCard.tsx';
import { EmailInvite } from './account/EmailGate.tsx';
import { FollowFeed, OnlineFriends } from './home/Friends.tsx';
import { Leaders } from './home/Leaders.tsx';
import { Live } from './home/Live.tsx';
import { NextArena } from './home/NextArena.tsx';
import { QUICK_MODE_KEY, QuickGame, SeekRow, storedQuickMode } from './home/QuickGame.tsx';
import { DailyPuzzleCard, Training } from './home/Training.tsx';
import { ScheduledRow } from '../scheduled/ScheduledRow.tsx';

interface HomeAccount {
  readonly playing: readonly TimedGame[];
  readonly puzzleRating: Me['puzzleRating'];
}
const accountOf = (me: Me | null): HomeAccount | null => me && { playing: me.playing.map(withDeadline), puzzleRating: me.puzzleRating };

/** How long the lobby has to show a quick game the server took. */
const LOBBY_WAIT_MS = 3_000;

export const HomePage = () => {
  const t = useT();
  const { user, unknown } = useStore(session);
  const { search } = useLocation();
  const lobbyLoad = useLoad(`lobby ${user?.id}`, () => api.get<LobbyView>('/api/lobby'));
  const lobby = lobbyLoad.data;
  // What the page opened with, so the games in progress are there from the first paint instead of pushing it down.
  const [me, setMe] = useState<HomeAccount | null>(() => accountOf(freshMe()));
  const [mode, setMode] = useState<Mode>(storedQuickMode);
  const [create, setCreate] = useState<CreateTarget | null>(null);
  const [fromDiscord, setFromDiscord] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<SeekView | null>(null);
  // A game posted on Discord links here with `?join=`: once the lobby is in, it asks to join that game.
  const [joinId, setJoinId] = useState<string | null>(null);
  const [joining, setJoining] = useState<SeekView | null>(null);
  const [tab, setTab] = useState<'live' | 'correspondence' | 'scheduled'>('live');
  const scheduledLoad = useLoad(`scheduled ${user?.id}`, () => api.get<ScheduledList>('/api/scheduled'));
  const scheduled = scheduledLoad.data;
  const correspondence = lobby?.seeks.filter((seek) => seek.settings.daysPerMove) ?? [];
  const liveSeeks = lobby?.seeks.filter((seek) => !seek.settings.daysPerMove) ?? [];
  // Correspondence seeks wait for days, so they never hold the quick pairing grid.
  const mine = liveSeeks.filter((seek) => seek.mine);
  const rated = Boolean(user);

  useEffect(() => {
    const params = new URLSearchParams(search);
    const target = params.get('create');
    const join = params.get('join');
    if (target === 'lobby' || target === 'friend') {
      setCreate(target);
      setFromDiscord(params.has('discord'));
      navigate('/', true);
    } else if (join) {
      setJoinId(join);
      navigate('/', true);
    }
  }, [search]);

  useEffect(() => {
    if (!joinId || lobby === null) return;
    const seek = lobby.seeks.find((entry) => entry.id === joinId);
    if (seek && !seek.mine) setJoining(seek);
    else if (!seek) setError(t.home.joinGone);
    setJoinId(null);
  }, [joinId, lobby]);

  useEffect(() => {
    const unsubscribe = socket.subscribe('lobby');
    const off = socket.on((message) => {
      if (message.t === 'lobby') lobbyLoad.set(() => message.lobby);
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [lobbyLoad.set]);

  useEffect(() => {
    const unsubscribe = socket.subscribe('scheduled');
    const off = socket.on((message) => {
      if (message.t === 'scheduled') scheduledLoad.set(() => message.list);
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [scheduledLoad.set]);

  // Reloaded when a correspondence move arrives, so the strips below say whose turn it is.
  const waiting = useStore(turns);
  useEffect(() => {
    let live = true;
    api
      .get<Me>('/api/me')
      .then((next) => live && setMe(accountOf(next)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user?.id, waiting]);

  // A correspondence game just created waits in its own tab, so show that tab.
  const myCorrespondence = correspondence.filter((seek) => seek.mine).length;
  const lastMyCorrespondence = useRef<number | null>(null);
  useEffect(() => {
    if (lobby === null) return;
    if (lastMyCorrespondence.current !== null && myCorrespondence > lastMyCorrespondence.current) setTab('correspondence');
    lastMyCorrespondence.current = myCorrespondence;
  }, [lobby, myCorrespondence]);

  const pickMode = (next: Mode) => {
    setMode(next);
    try {
      localStorage.setItem(QUICK_MODE_KEY, next);
    } catch {
      // Remembering the mode is a convenience; without storage the default comes back next time.
    }
  };

  const run = async (task: () => Promise<{ gameId?: string; seekId?: string }>): Promise<boolean> => {
    setError(null);
    try {
      const result = await task();
      if (result.gameId) navigate(`/${result.gameId}`);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };

  // One quick game at a time: from the click until the lobby shows the player waiting, or the game opens.
  const [pairing, setPairing] = useState(false);
  const pairingNow = useRef(false);
  const pairingEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const endPairing = () => {
    clearTimeout(pairingEnd.current);
    pairingNow.current = false;
    setPairing(false);
  };
  useEffect(() => {
    if (mine.length > 0) endPairing();
  }, [mine.length > 0]);
  const quick = async (timeControl: TimeControl) => {
    if (pairingNow.current) return;
    pairingNow.current = true;
    setPairing(true);
    const sent = await run(() => api.post('/api/seeks', { mode, rated, timeControl, color: 'random', freeDraft: false }));
    // Answered, the lobby follows at once; without it (the connection dropped) the choice comes back.
    if (sent) pairingEnd.current = setTimeout(endPairing, LOBBY_WAIT_MS);
    else endPairing();
  };
  const accept = (seek: SeekView) => run(() => api.post(`/api/seeks/${seek.id}/accept`));
  const cancel = (seek: SeekView) => run(() => api.delete(`/api/seeks/${seek.id}`));
  const join = async (game: ScheduledGameView) => {
    setError(null);
    try {
      await api.post(`/api/scheduled/${game.id}/join`);
      navigate(`/scheduled/${game.id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const seeks = tab === 'live' ? liveSeeks : correspondence;
  const scheduledGames = scheduled?.games ?? [];
  const standing = scheduled?.standing ?? null;
  // The viewer's side, known only with an account (an anonymous game has no user to match).
  const isMyTurn = (game: GameSummary) => waitingColor(game, user?.id ?? null) !== null;
  const now = useNow(Boolean(me?.playing.some((game) => game.deadlineAt !== null)), 60_000);
  const ongoing = [...(me?.playing ?? [])].sort((a, b) => Number(isMyTurn(b)) - Number(isMyTurn(a)));

  return (
    <main class="ligungi-page ligungi-home">
      {ongoing.map((game) => {
        const left = timeLeftOf(game, now);
        return (
          <section key={game.id} class={`ligungi-card ligungi-live-strip${isMyTurn(game) ? ' is-my-turn' : ''}`}>
            <span class="ligungi-live-badge">{isMyTurn(game) ? t.nav.yourTurn : t.home.yourGame}</span>
            <span class="ligungi-live-strip__text">
              {playerName(t, game.players.white)} × {playerName(t, game.players.black)} · {t.modes[game.mode]} · {speedText(t, game)}
              {game.daysPerMove !== null && left !== null && (
                <small class="ligungi-live-strip__deadline">{isMyTurn(game) ? t.nav.timeLeft(formatClock(left)) : t.home.theirTurn}</small>
              )}
            </span>
            <a class="button" href={`/${game.id}`}>
              {t.home.resume}
            </a>
          </section>
        );
      })}
      <EmailInvite />
      <NewYearStrip />
      <WrappedStrip />

      <div class="ligungi-home__layout">
        <div class="ligungi-home__aside">
          <DailyPuzzleCard />
          <Live lobby={lobby} />
          <NewsCard />
          <DiscordInvite />
          <SupportCard />
        </div>

        <div class="ligungi-home__main">
          <QuickGame
            mode={mode}
            rated={rated}
            lobby={lobby}
            mine={mine}
            onMode={pickMode}
            onPool={(timeControl) => void quick(timeControl)}
            busy={pairing || unknown === true}
            onCancel={setCancelling}
          />
          {error && <p class="error ligungi-home__error">{error}</p>}
          <section class="ligungi-card ligungi-home__open">
            <div class="ligungi-home__card-head">
              <div>
                <h2>{t.home.openTitle}</h2>
                <span class="ligungi-home__card-note">{t.home.openHint}</span>
              </div>
              <div class="ligungi-segmented ligungi-home__open-tabs" role="group" aria-label={t.create.speed}>
                {(
                  [
                    ['live', t.create.speedLive, liveSeeks.length],
                    ['correspondence', t.create.speedCorrespondence, correspondence.length],
                    ['scheduled', t.home.scheduledTab, scheduledGames.length],
                  ] as const
                ).map(([value, label, count]) => (
                  <button
                    key={value}
                    type="button"
                    class={tab === value ? 'active' : ''}
                    aria-pressed={tab === value}
                    onClick={() => setTab(value)}
                    data-tour={value === 'correspondence' ? 'open' : undefined}
                  >
                    {label} <span class="ligungi-home__open-count">{count}</span>
                  </button>
                ))}
              </div>
            </div>
            {tab === 'scheduled' ? (
              <>
                {standing?.blockedUntil && <p class="ligungi-notice">{t.scheduled.blockedUntil(arenaTime(t, standing.blockedUntil))}</p>}
                {standing?.ratedBlockedUntil && standing.ratedBlockedUntil !== standing.blockedUntil && (
                  <p class="ligungi-notice">{t.scheduled.ratedBlockedUntil(arenaTime(t, standing.ratedBlockedUntil))}</p>
                )}
                {scheduledGames.length === 0 ? (
                  <p class="ligungi-notice">{t.home.noScheduled}</p>
                ) : (
                  <ul class="ligungi-seeks">
                    {scheduledGames.map((game) => (
                      <ScheduledRow key={game.id} game={game} onJoin={user ? (picked) => void join(picked) : null} />
                    ))}
                  </ul>
                )}
              </>
            ) : seeks.length === 0 ? (
              <p class="ligungi-notice">{tab === 'live' ? t.home.noSeeks : t.home.noCorrespondenceSeeks}</p>
            ) : (
              <ul class="ligungi-seeks">
                {seeks.map((seek) => (
                  <SeekRow key={seek.id} seek={seek} onAccept={accept} onCancel={setCancelling} />
                ))}
              </ul>
            )}
          </section>
          <Leaders />
        </div>

        <div class="ligungi-home__side">
          <NextArena />
          <div class="ligungi-home__actions" data-tour="create">
            <button type="button" class="button ligungi-button-good" onClick={() => setCreate('lobby')}>
              {t.nav.createGame}
            </button>
            <button type="button" class="button button-empty" onClick={() => setCreate('friend')}>
              {t.nav.playFriend}
            </button>
            <a class="button button-empty" href="/computer">
              {t.nav.playComputer}
            </a>
          </div>
          <NextEventCard />
          <HolidayCard />

          {user ? (
            <>
              <Training puzzleRating={me?.puzzleRating ?? null} />
              {/* Last, since they show up only once the server has answered. */}
              <OnlineFriends />
              <FollowFeed />
            </>
          ) : (
            <>
              <section class="ligungi-card ligungi-home__account">
                <p>{t.home.accountPitch}</p>
                <div class="ligungi-home__account-actions">
                  <a href="/signup" class="button">
                    {t.nav.signUp}
                  </a>
                  <a href="/login" class="button button-empty">
                    {t.nav.signIn}
                  </a>
                </div>
              </section>
              <section class="ligungi-card ligungi-home__learn">
                <h2>{t.home.newTitle}</h2>
                <p>{t.home.intro}</p>
                <div class="ligungi-home__learn-links">
                  <a href="/lessons">{t.home.lessons}</a>
                  <a href="/learn">{t.home.learnRules}</a>
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {create && (
        <CreateGame
          target={create}
          fromDiscord={fromDiscord}
          onClose={() => {
            setCreate(null);
            setFromDiscord(false);
          }}
        />
      )}
      {joining && (
        <Modal title={t.home.joinTitle(playerName(t, joining.player))} onClose={() => setJoining(null)}>
          <p class="ligungi-modal__summary">{settingsText(t, joining.settings)}</p>
          <div class="ligungi-modal__actions">
            <button type="button" class="button button-empty" onClick={() => setJoining(null)}>
              {t.home.cancel}
            </button>
            <button
              type="button"
              class="button ligungi-button-good"
              onClick={() => {
                void accept(joining);
                setJoining(null);
              }}
            >
              {t.home.join}
            </button>
          </div>
        </Modal>
      )}
      {cancelling && (
        <Modal title={t.home.cancelTitle} onClose={() => setCancelling(null)}>
          <p>{t.home.cancelText}</p>
          <p class="ligungi-modal__summary">{settingsText(t, cancelling.settings)}</p>
          <div class="ligungi-modal__actions">
            <button type="button" class="button button-empty" onClick={() => setCancelling(null)}>
              {t.home.keepWaiting}
            </button>
            <button
              type="button"
              class="button button-red"
              onClick={() => {
                void cancel(cancelling);
                setCancelling(null);
              }}
            >
              {t.home.confirmCancel}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
};
