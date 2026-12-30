// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ARENA, holidayArena, type ArenaPairingWait, type ArenaStanding, type ArenaSummary, type ArenaView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { arenaName, arenaPerks, arenaTime, countdown, prizeKey, seasonLabel, timeZone, useArena, useNow } from '../arena/arena.ts';
import { ShareImage } from '../arena/ShareImage.tsx';
import { Trophy } from '../arena/Trophy.tsx';
import { LoadError } from '../components/LoadError.tsx';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { Ticking } from '../components/Ticking.tsx';
import { api } from '../core/api.ts';
import { serverNow } from '../core/serverClock.ts';
import { session } from '../core/session.ts';
import { socket } from '../core/socket.ts';
import { useStore } from '../core/store.ts';
import { formatDate, playerName, refName, speedText, useT, type Messages } from '../i18n/index.ts';
import { UserName } from '../players/UserName.tsx';
import { RankTag } from '../players/Rank.tsx';

const STATE_CLASS = { playing: 'is-playing', waiting: 'is-waiting', paused: 'is-paused', away: 'is-away' } as const;

/** How long the server must lose sight of a player before the page says so: a reload or a quick reconnection is no news. */
const UNSEEN_MS = 4000;

const Fire = ({ label }: { label: string }) => (
  <svg class="ligungi-arena__fire" width="16" height="16" viewBox="0 0 24 24" role="img" aria-label={label}>
    <path d="M12 2c1 3.2 4.5 5.4 4.5 10a4.5 4.5 0 1 1-9 0c0-2.2 1-3.6 2.2-4.6 0 2.1 1 3.3 2.3 3.6C12 8.4 11 5.3 12 2z" />
  </svg>
);

const meta = (t: Messages, view: ArenaView) => [t.modes[view.mode], speedText(t, { timeControl: view.timeControl, daysPerMove: null }), t.rated].join(' · ');

/** The standings: the score sheet while it runs, games and performance once finished, with each trophy. */
const Standings = ({ view, youId }: { view: ArenaView; youId: string | null }) => {
  const t = useT();
  const a = t.arena;
  const running = view.status === 'started';
  return (
    <section class="ligungi-card ligungi-arena__table">
      <table>
        <caption>{running ? a.standings : a.finalStandings}</caption>
        <thead>
          <tr>
            <th scope="col">{a.rank}</th>
            <th scope="col">{a.player}</th>
            {running ? (
              <th scope="col">{a.games}</th>
            ) : (
              <th scope="col" class="num">
                {a.games}
              </th>
            )}
            {!running && (
              <th scope="col" class="num">
                {a.performance}
              </th>
            )}
            <th scope="col" class="num">
              {a.points}
            </th>
          </tr>
        </thead>
        <tbody>
          {view.standings.map((s) => (
            <tr key={s.user.id} class={s.user.id === youId ? 'is-you' : ''}>
              <td class="rank">{s.rank}</td>
              <td>
                <span class="ligungi-arena__player">
                  {s.state && (
                    <span
                      class={`ligungi-arena__dot ${STATE_CLASS[s.state]}`}
                      title={{ playing: a.statePlaying, waiting: a.stateWaiting, paused: a.statePaused, away: a.stateAway }[s.state]}
                    />
                  )}
                  <UserName user={s.user} />
                  <RankTag rating={s.rating} provisional={s.provisional} />
                  <span class="ligungi-arena__rating">
                    {s.rating}
                    {s.provisional ? '?' : ''}
                  </span>
                  {s.trophy && <Trophy kind={s.trophy} size={22} />}
                </span>
              </td>
              {running ? (
                <td>
                  <span class="ligungi-arena__sheet">
                    {s.sheet.map((entry, i) => (
                      <span
                        key={i}
                        class={`${entry.doubled ? 'is-double' : entry.points === 0 ? 'is-zero' : ''}${entry.berserk ? ' is-berserk' : ''}`}
                        title={entry.berserk ? a.berserkWin : undefined}
                      >
                        {entry.points}
                      </span>
                    ))}
                  </span>
                </td>
              ) : (
                <td class="num">{s.games}</td>
              )}
              {!running && <td class="num">{s.performance ?? '-'}</td>}
              <td class="num">
                <span class="ligungi-arena__score">
                  {running && s.fire && <Fire label={a.fire} />}
                  <strong>{s.score}</strong>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {running && <p class="ligungi-arena__note">{a.legend}</p>}
      <Ties standings={view.standings} />
    </section>
  );
};

/**
 * How long until the next pairing can come, as a bar that fills and the seconds left. Hidden from screen readers: the
 * reason is in the status bar beside it, and seconds read out every second would only be noise.
 */
const WaitProgress = ({ wait, now }: { wait: ArenaPairingWait; now: number }) => {
  const a = useT().arena;
  const span = Math.max(1, wait.until - wait.since);
  const done = Math.min(1, Math.max(0, (now - wait.since) / span));
  const left = Math.max(0, Math.ceil((wait.until - now) / 1000));
  return (
    <span class="ligungi-arena__wait" aria-hidden="true">
      <span class="ligungi-arena__wait-track">
        <span style={`width: ${Math.round(done * 100)}%`} />
      </span>
      <span class="ligungi-arena__wait-left">{a.waitSeconds(left)}</span>
    </span>
  );
};

/** The ties on points, each with what placed one player ahead of the next. */
const Ties = ({ standings }: { standings: readonly ArenaStanding[] }) => {
  const t = useT();
  const a = t.arena;
  const ties = standings.flatMap((s, i) => {
    const next = standings[i + 1];
    return s.tiebreak && next ? [{ key: s.user.id, text: a.tieLine(refName(t, s.user), refName(t, next.user), s.tiebreak) }] : [];
  });
  if (ties.length === 0) return null;
  return (
    <div class="ligungi-arena__ties">
      <h2>{a.ties}</h2>
      <ul>
        {ties.map((tie) => (
          <li key={tie.key}>{tie.text}</li>
        ))}
      </ul>
    </div>
  );
};

/** The first three places on steps, the champion in the middle and highest. */
const Podium = ({ standings }: { standings: readonly ArenaStanding[] }) => {
  const t = useT();
  const order = [standings[1], standings[0], standings[2]].filter((s): s is ArenaStanding => Boolean(s));
  return (
    <section class="ligungi-arena__podium" aria-label={t.arena.finalStandings}>
      {order.map((s) => (
        <div key={s.user.id} class={`ligungi-arena__step ligungi-arena__step--${s.rank}`}>
          {s.trophy ? <Trophy kind={s.trophy} size={s.rank === 1 ? 96 : s.rank === 2 ? 76 : 60} /> : <span class="ligungi-arena__step-place">{s.rank}</span>}
          <UserName user={s.user} class="ligungi-arena__step-name" />
          <div class="ligungi-arena__plinth">
            <strong>{s.score}</strong>
            <span>
              {t.arena.gamesCount(s.games)}
              {s.performance !== null ? ` · ${t.arena.perf(s.performance)}` : ''}
            </span>
            <span>{t.arena.winsCount(s.wins)}</span>
          </div>
        </div>
      ))}
    </section>
  );
};

/** How long the Arena goes on, or how many games are left to end once its time is up. */
const TimeLeft = ({ endsAt, games }: { endsAt: number; games: number }) => {
  const a = useT().arena;
  const now = useNow();
  return (
    <div class="ligungi-arena__clock">
      {now < endsAt ? (
        <>
          <span>{a.endsIn}</span>
          <strong>{countdown(endsAt - now)}</strong>
        </>
      ) : (
        <>
          <span>{a.timeUp}</span>
          <strong>{a.gamesLeft(games)}</strong>
        </>
      )}
    </div>
  );
};

/** Where the viewer stands while the Arena runs: playing, waiting (and for what), paused or out, with what to do about it. */
const StatusBar = ({
  view,
  signedIn,
  unseenSince,
  busy,
  onAct,
}: {
  view: ArenaView;
  signedIn: boolean;
  /** Since when the server does not see the player on the page, if so. */
  unseenSince: number | null;
  busy: boolean;
  onAct: (action: 'join' | 'pause') => void;
}) => {
  const a = useT().arena;
  const now = useNow();
  const you = view.you;
  const closed = view.endsAt !== null && now >= view.endsAt - ARENA.pairingCutoffMinutes * 60_000;
  // After the end, the games still running are played out before the final standings.
  const overtime = view.endsAt !== null && now >= view.endsAt;
  const closedText = overtime ? a.overtimeBar : a.closedBar;
  // A wait that ran out stays in the view until the server sends the next one: the player is simply free by then.
  const wait = you?.wait && you.wait.until > now ? you.wait : null;
  const unpaired = !closed && unseenSince !== null && now - unseenSince >= UNSEEN_MS;
  const bar =
    !signedIn || !you?.joined
      ? { text: closed ? closedText : a.notJoinedBar, tone: '', button: signedIn && !closed ? { label: a.join, run: () => onAct('join') } : null }
      : you.game
        ? { text: a.playingBar, tone: 'is-playing', link: `/${you.game}` }
        : you.paused
          ? { text: a.pausedBar, tone: 'is-away', button: { label: a.resume, run: () => onAct('join') } }
          : unpaired
            ? { text: a.unseenBar, tone: 'is-lost', button: { label: a.reconnect, run: () => socket.reconnect() } }
            : {
                text: closed ? closedText : wait ? { rest: a.waitRest, closer: a.waitCloser, repeat: a.waitRepeat }[wait.reason] : a.waitingBar,
                tone: 'is-waiting',
                button: { label: a.pause, run: () => onAct('pause') },
                wait: closed ? null : wait,
              };
  return (
    <section class={`ligungi-arena__bar ${bar.tone}`} role="status">
      <span>{bar.text}</span>
      {'wait' in bar && bar.wait && <WaitProgress wait={bar.wait} now={now} />}
      {'link' in bar && bar.link && (
        <a class="button" href={bar.link}>
          {a.goToGame}
        </a>
      )}
      {'button' in bar && bar.button && (
        <button type="button" class="button button-empty" disabled={busy} onClick={bar.button.run}>
          {bar.button.label}
        </button>
      )}
      {!signedIn && <span>{a.loginToJoin}</span>}
    </section>
  );
};

const RecentList = ({ recent }: { recent: readonly ArenaSummary[] }) => {
  const t = useT();
  if (recent.length === 0) return null;
  return (
    <section class="ligungi-card ligungi-arena__recent">
      <h2>{t.arena.recentTitle}</h2>
      <ul>
        {recent.map((arena) => (
          <li key={arena.id}>
            <a href={`/arena/${arena.id}`}>
              <span>{holidayArena(arena.startsAt) ? `${arenaName(t, arena.startsAt)} · ${formatDate(t, arena.startsAt)}` : formatDate(t, arena.startsAt)}</span>
              <span>{arena.status === 'canceled' ? t.arena.statusCanceled : t.arena.playersCount(arena.players)}</span>
              <span>{arena.winner ? t.arena.winner(refName(t, arena.winner)) : ''}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

/**
 * The weekly Arena: before the start, a countdown with the join button and who joined; while it runs, the standings
 * live with the viewer's status and the games in progress; once over, the podium and the final standings. `/arena` shows
 * the one running or the next, with the previous ones below.
 */
export const ArenaPage = ({ id }: { id?: string }) => {
  const t = useT();
  const a = t.arena;
  const { user } = useStore(session);
  const { view, setView, recent, missing, error: failed, reload } = useArena(id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const connection = useStore(socket.status);
  // Only players the server sees on the page are paired, and a dropped connection leaves the last view on the screen.
  const unseen =
    view?.status === 'started' &&
    view.you?.joined === true &&
    !view.you.paused &&
    view.you.game === null &&
    (connection !== 'open' || view.standings.some((s) => s.user.id === user?.id && s.state === 'away'));
  const [unseenSince, setUnseenSince] = useState<number | null>(null);
  useEffect(() => setUnseenSince(unseen ? serverNow() : null), [unseen]);

  // Before the data arrives (and in the prerendered page crawlers read), what the Arena is and how it works.
  if (!view) {
    return (
      <main class="ligungi-page ligungi-arena">
        <section class="ligungi-card ligungi-arena__head">
          <div class="ligungi-arena__title">
            <Trophy kind="arenaChampion" size={44} />
            <h1>{a.title}</h1>
          </div>
        </section>
        {failed ? <LoadError error={failed} onRetry={reload} /> : <p class="ligungi-notice">{missing ? t.errors.arenaNotFound : t.common.loading}</p>}
        <section class="ligungi-card ligungi-arena__how">
          <h2>{a.howTitle}</h2>
          <ul>
            {a.how.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
        {!id && <RecentList recent={recent} />}
      </main>
    );
  }

  const act = async (action: 'join' | 'pause') => {
    setBusy(true);
    setError(null);
    try {
      setView(await api.post<ArenaView>(`/api/arena/${view.id}/${action}`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const you = view.you;
  const joinedCount = view.standings.length;
  const perks = arenaPerks(t, view.startsAt);
  const header = (
    <section class="ligungi-card ligungi-arena__head">
      <div class="ligungi-arena__title">
        <Trophy kind="arenaChampion" size={44} />
        <div>
          <h1>
            {view.status === 'finished' || view.status === 'canceled'
              ? holidayArena(view.startsAt)
                ? `${arenaName(t, view.startsAt)} · ${formatDate(t, view.startsAt)}`
                : a.heading(formatDate(t, view.startsAt))
              : arenaName(t, view.startsAt)}
          </h1>
          <span class="ligungi-arena__meta">
            {meta(t, view)}
            {view.status === 'finished'
              ? ` · ${a.statusFinished} · ${a.playersCount(view.players)}`
              : view.status === 'canceled'
                ? ` · ${a.statusCanceled}`
                : ''}
          </span>
          {view.status === 'started' && perks && <p class="ligungi-arena__perks">{perks}</p>}
        </div>
      </div>
      {view.status === 'started' && view.endsAt !== null && <TimeLeft endsAt={view.endsAt} games={view.games.length} />}
    </section>
  );

  if (view.status === 'created') {
    return (
      <main class="ligungi-page ligungi-arena">
        <div class="ligungi-arena__layout">
          <aside class="ligungi-arena__aside">
            <section class="ligungi-card ligungi-arena__info">
              <div class="ligungi-arena__title">
                <Trophy kind="arenaChampion" size={44} />
                <div>
                  <h1>{arenaName(t, view.startsAt)}</h1>
                  <span class="ligungi-arena__meta">{meta(t, view)}</span>
                  {perks && <p class="ligungi-arena__perks">{perks}</p>}
                </div>
              </div>
              <dl>
                <dt>{a.startLabel}</dt>
                <dd>{arenaTime(t, view.startsAt)}</dd>
                <dt>{a.durationLabel}</dt>
                <dd>{a.minutes(view.durationMinutes)}</dd>
                <dt>{a.seasonLabel}</dt>
                <dd>
                  <a href={`/arena/season/${view.season}`}>{seasonLabel(t, view.season)}</a>
                </dd>
              </dl>
              <p class="ligungi-arena__note">{a.timezone(timeZone())}</p>
            </section>
            <section class="ligungi-card ligungi-arena__how">
              <h2>{a.howTitle}</h2>
              <ul>
                {a.how.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          </aside>
          <div class="ligungi-arena__main">
            <section class="ligungi-card ligungi-arena__countdown">
              <div>
                <span class="ligungi-arena__label">{a.startsIn}</span>
                <strong>
                  <Ticking>{(now) => countdown(view.startsAt - now)}</Ticking>
                </strong>
              </div>
              <div class="ligungi-arena__cta">
                {user ? (
                  <button
                    type="button"
                    class={you?.joined ? 'button button-empty' : 'button'}
                    disabled={busy}
                    onClick={() => void act(you?.joined ? 'pause' : 'join')}
                  >
                    {you?.joined ? a.leave : a.join}
                  </button>
                ) : (
                  <p>{a.loginToJoin}</p>
                )}
                {you?.joined && <span class="ligungi-arena__note">{a.joinedNote}</span>}
              </div>
            </section>
            {error && <p class="error">{error}</p>}
            <section class="ligungi-card ligungi-arena__facts">
              <p>
                <Ticking>{(now) => (now >= view.startsAt ? a.waitingStart(view.minPlayers) : a.minPlayers(view.minPlayers, joinedCount))}</Ticking>
              </p>
              <p class="ligungi-arena__prize">
                <Trophy kind="arenaChampion" size={20} />
                {a.prizes(prizeKey(joinedCount))}
              </p>
            </section>
            <section class="ligungi-card ligungi-arena__joined">
              <h2>{a.playersTitle(joinedCount)}</h2>
              <ul>
                {view.standings.map((s) => (
                  <li key={s.user.id} class={s.user.id === user?.id ? 'is-you' : ''}>
                    <UserName user={s.user} />
                    <RankTag rating={s.rating} provisional={s.provisional} />
                    <span class="ligungi-arena__rating">
                      {s.rating}
                      {s.provisional ? '?' : ''}
                    </span>
                    {s.user.id === user?.id && <span class="ligungi-arena__note">{a.you}</span>}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
        {!id && <RecentList recent={recent} />}
      </main>
    );
  }

  if (view.status === 'started') {
    const [featured] = view.games;
    return (
      <main class="ligungi-page ligungi-arena">
        <div class="ligungi-arena__layout">
          <div class="ligungi-arena__main">
            {header}
            <StatusBar view={view} signedIn={Boolean(user)} unseenSince={unseen ? unseenSince : null} busy={busy} onAct={(action) => void act(action)} />
            {error && <p class="error">{error}</p>}
            <Standings view={view} youId={user?.id ?? null} />
          </div>
          <aside class="ligungi-arena__aside">
            {featured && (
              <a class="ligungi-card ligungi-arena__featured" href={`/${featured.id}`}>
                <h2>{a.featured}</h2>
                <span>{playerName(t, featured.players.black)}</span>
                <MiniBoard fen={featured.fen} />
                <span>{playerName(t, featured.players.white)}</span>
                <span class="text">{a.watch}</span>
              </a>
            )}
            <section class="ligungi-card ligungi-arena__games">
              <h2>{a.ongoing(view.games.length)}</h2>
              {view.games.length === 0 ? (
                <p class="ligungi-arena__note">{a.noGames}</p>
              ) : (
                <ul>
                  {view.games.map((game) => (
                    <li key={game.id}>
                      <a href={`/${game.id}`}>{a.vs(playerName(t, game.players.white), playerName(t, game.players.black))}</a>
                    </li>
                  ))}
                </ul>
              )}
              <p class="ligungi-arena__note">{t.arena.how[t.arena.how.length - 1]}</p>
            </section>
          </aside>
        </div>
      </main>
    );
  }

  return (
    <main class="ligungi-page ligungi-arena ligungi-arena--over">
      {header}
      {view.status === 'canceled' ? (
        <p class="ligungi-card ligungi-arena__canceled">{view.standings.length >= view.minPlayers ? a.canceledLate : a.canceled(view.minPlayers)}</p>
      ) : (
        <>
          {view.standings.length > 0 && <Podium standings={view.standings} />}
          <Standings view={view} youId={user?.id ?? null} />
          <p class="ligungi-arena__note">{view.players >= ARENA.minPlayers ? a.trophyNote(prizeKey(view.players), view.players) : a.noTrophies}</p>
        </>
      )}
      {failed && <LoadError error={failed} onRetry={reload} />}
      <p class="ligungi-arena__actions">
        {/* On its own page the address stays the same, so the link alone would change nothing. */}
        <a class="button" href="/arena" onClick={() => !id && reload()}>
          {a.seeNext}
        </a>
        <a class="button button-empty" href={`/arena/season/${view.season}`}>
          {a.seasonStandings}
        </a>
        {view.status === 'finished' && view.players >= ARENA.minPlayers && <ShareImage view={view} />}
      </p>
      {!id && <RecentList recent={recent} />}
    </main>
  );
};
