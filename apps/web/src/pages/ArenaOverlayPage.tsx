// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { positionOptionsOf, type Color, type Move } from '@ligungi/engine';
import { ARENA, type ArenaPlayerLook, type ArenaPlayerState, type ArenaStanding, type ArenaView, type GameView } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { arenaName, countdown, useArena } from '../arena/arena.ts';
import { followGames, gameAfter, NO_GAME, pageOf, useOverlayArena, usePlayerLooks, type Followed } from '../arena/overlay.ts';
import { Trophy } from '../arena/Trophy.tsx';
import { BoardView } from '../components/BoardView.tsx';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { Ticking } from '../components/Ticking.tsx';
import { useLocation } from '../core/router.ts';
import { serverNow } from '../core/serverClock.ts';
import { PlayerEmblem } from '../emblems/Emblem.tsx';
import { useDrawing } from '../game/drawing.ts';
import { useMoveText } from '../game/notation.ts';
import { useLogo } from '../holiday/logo.ts';
import { HolidaySky } from '../holiday/Sky.tsx';
import { replayGame, type Replay } from '../game/replay.ts';
import { formatClock, outcomeText, playerName, refName, speedText, useT, type Messages } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { PlayerTitle } from '../players/Avatar.tsx';
import { Flag } from '../players/Flag.tsx';
import { RankName } from '../players/Rank.tsx';
import { useGameSocket } from './game/useGameSocket.ts';

/** How many players fit on each screen. */
const JOINED_COLUMN = 8;
const JOINED_GRID = 24;
const ASIDE_WITH_GAME = 5;
const ASIDE_ALONE = 12;
const TABLE = 10;
/** The last rounds shown under the board, each a move of both sides. */
const LAST_ROUNDS = 3;
/** A wheel or a touchpad sends many steps for one gesture: one move at most this often. */
const WHEEL_STEP_MS = 80;

const SITE = 'ligungi.org/arena';

/** The same list every time, so the board is only drawn again when something on it changes. */
const NO_MOVES: readonly Move[] = [];

type Looks = ReadonlyMap<string, ArenaPlayerLook>;

/** Viewers are all over the world: dates and times in UTC, and say so. */
const utcDate = (t: Messages, ms: number): string =>
  new Date(ms).toLocaleDateString(t.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const utcTime = (t: Messages, ms: number): string =>
  `${new Date(ms).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' })} UTC`;

const ratingText = (s: { readonly rating: number | null; readonly provisional: boolean }): string =>
  s.rating === null ? '' : `${s.rating}${s.provisional ? '?' : ''}`;

const Rating = ({ of }: { of: { readonly rating: number | null; readonly provisional: boolean } }) => (
  <span class="rating">
    {ratingText(of)}
    <RankName rating={of.rating} provisional={of.provisional} class="rank-name" />
  </span>
);

const Name = ({ standing, looks }: { standing: ArenaStanding; looks: Looks }) => {
  const t = useT();
  const player = looks.get(standing.user.id);
  return (
    <span class="name">
      {player && <PlayerEmblem name={standing.user.name} look={player.look} size={30} />}
      <Flag country={player?.country ?? null} />
      <b>{refName(t, standing.user)}</b>
      <Rating of={standing} />
    </span>
  );
};

const Box = ({ title, class: className = '', children }: { title: string; class?: string; children: ComponentChildren }) => (
  <section class={`box ${className}`}>
    <h2>{title}</h2>
    {children}
  </section>
);

const More = ({ n }: { n: number }) => {
  const t = useT();
  return n > 0 ? <p class="more">{t.arenaOverlay.more(n)}</p> : null;
};

const byRating = (standings: readonly ArenaStanding[]): ArenaStanding[] => [...standings].sort((a, b) => b.rating - a.rating);

const JoinedColumn = ({ view, looks }: { view: ArenaView; looks: Looks }) => {
  const t = useT();
  return (
    <Box title={t.arenaOverlay.joined(view.standings.length)} class="joined">
      <ul>
        {byRating(view.standings).map((s) => (
          <li key={s.user.id}>
            <Name standing={s} looks={looks} />
          </li>
        ))}
      </ul>
    </Box>
  );
};

/** Before the start: the countdown and who joined, in a column beside it or, when many did, in a grid below. */
const Before = ({ view, looks, now }: { view: ArenaView; looks: Looks; now: number }) => {
  const t = useT();
  const o = t.arenaOverlay;
  const facts = [utcTime(t, view.startsAt), o.hours(view.durationMinutes / 60)];
  const left = countdown(view.startsAt - now);
  if (view.standings.length > JOINED_COLUMN) {
    return (
      <div class="screen before-many">
        <div class="countdown">
          <div>
            <p class="lead">{t.arena.startsIn}</p>
            <p>{facts.join(' · ')}</p>
          </div>
          <strong>{left}</strong>
        </div>
        <Box title={o.joined(view.standings.length)} class="joined">
          <ul class="grid">
            {byRating(view.standings)
              .slice(0, JOINED_GRID)
              .map((s) => (
                <li key={s.user.id}>
                  <Name standing={s} looks={looks} />
                </li>
              ))}
          </ul>
          <More n={view.standings.length - JOINED_GRID} />
        </Box>
      </div>
    );
  }
  return (
    <div class="screen before">
      <div class="countdown">
        <p class="lead">{t.arena.startsIn}</p>
        <strong>{left}</strong>
        <p>{[...facts, o.atLeast(view.minPlayers)].join(' · ')}</p>
      </div>
      {view.standings.length > 0 && <JoinedColumn view={view} looks={looks} />}
    </div>
  );
};

/** The time came and players are missing: how many, and until when it waits. */
const Waiting = ({ view, looks, now }: { view: ArenaView; looks: Looks; now: number }) => {
  const o = useT().arenaOverlay;
  const joined = view.standings.length;
  return (
    <div class="screen before">
      <div class="countdown">
        <p class="lead">{o.waitingTitle}</p>
        <strong>{o.ofPlayers(joined, view.minPlayers)}</strong>
        <p class="good">{o.missing(view.minPlayers - joined)}</p>
        <p>{o.cancelsIn(countdown(view.startsAt + ARENA.startGraceMinutes * 60_000 - now))}</p>
      </div>
      {joined > 0 && <JoinedColumn view={view} looks={looks} />}
    </div>
  );
};

const Canceled = ({ view, next }: { view: ArenaView; next: number | null }) => {
  const t = useT();
  const o = t.arenaOverlay;
  return (
    <div class="screen canceled">
      <p class="lead">{o.canceledTitle}</p>
      <p>{o.canceledWhy(view.minPlayers, view.standings.length)}</p>
      {next !== null && (
        <Box title={t.arena.homeNext}>
          <strong>{utcDate(t, next)}</strong>
          <p>{utcTime(t, next)}</p>
        </Box>
      )}
    </div>
  );
};

/** A clock as the server last sent it, running here; silent, since it is someone else's. */
const Clock = ({ view, color, receivedAt }: { view: GameView; color: Color; receivedAt: number }) => {
  const running = view.status === 'started' && view.clock?.running === color;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(timer);
  }, [running, receivedAt]);
  if (!view.clock) return null;
  return <span class="clock">{formatClock(Math.max(0, view.clock[color] - (running ? performance.now() - receivedAt : 0)))}</span>;
};

const useReplay = (view: GameView | null) =>
  useMemo(
    () => (view ? replayGame(view.mode, view.firstPlayer, positionOptionsOf(view), view.moves) : null),
    [view?.id, view?.moves.length, view?.moves[view.moves.length - 1]],
  );

const PlayerPanel = ({ view, color, receivedAt, arena, looks }: { view: GameView; color: Color; receivedAt: number; arena: ArenaView; looks: Looks }) => {
  const t = useT();
  const player = view.players[color];
  const standing = arena.standings.find((s) => s.user.id === player.user?.id);
  const toMove = view.status === 'started' && (view.clock ? view.clock.running === color : false);
  // Of the titles, only the Arena's own: the stream is about the Arena.
  const champion = player.look?.title === 'arenaChampion';
  const berserk = view.berserk[color];
  return (
    <section class={`player${toMove ? ' to-move' : ''}`}>
      <div class="who">
        <span class="emblem">
          {player.look && <PlayerEmblem name={player.name} look={player.look} size={42} />}
          <i class={`side ${color}`} role="img" aria-label={t.colors[color]} />
        </span>
        <div>
          <p class="name">
            <Flag country={(player.user && looks.get(player.user.id)?.country) ?? null} />
            <b>{playerName(t, player)}</b>
          </p>
          {(champion || berserk) && (
            <p class="tags">
              {champion && <PlayerTitle look={player.look} />}
              {berserk && (
                <span class="ligungi-berserk-tag" data-icon={icons.Swords}>
                  {t.arena.berserkTag}
                </span>
              )}
            </p>
          )}
        </div>
      </div>
      <div class="state">
        <Clock view={view} color={color} receivedAt={receivedAt} />
        <div>
          <Rating of={player} />
          {standing && arena.status === 'started' && <span>{t.arenaOverlay.placePoints(standing.rank, standing.score)}</span>}
        </div>
      </div>
    </section>
  );
};

/** Another game going on, small; a click (Interact, in OBS) makes it the one shown. */
const SmallGame = ({ id, onShow }: { id: string; onShow: () => void }) => {
  const t = useT();
  const { view, receivedAt } = useGameSocket(id);
  const replay = useReplay(view);
  if (!view || !replay) return <Box title={t.arenaOverlay.alsoPlaying} class="small-game" children={null} />;
  const line = (color: Color) => (
    <span class="small-player">
      <b>{playerName(t, view.players[color])}</b>
      <Clock view={view} color={color} receivedAt={receivedAt} />
    </span>
  );
  return (
    <Box title={t.arenaOverlay.alsoPlaying} class="small-game">
      <button type="button" onClick={onShow} aria-label={t.arenaOverlay.show(playerName(t, view.players.white), playerName(t, view.players.black))}>
        {line('black')}
        <MiniBoard position={replay.game.position} />
        {line('white')}
      </button>
    </Box>
  );
};

/** How a player is doing in the Arena, in a word for the viewers (`waiting` shorter than on the Arena page). */
const useStateText = () => {
  const t = useT();
  const a = t.arena;
  return (state: ArenaPlayerState): string =>
    ({ playing: a.statePlaying, waiting: t.arenaOverlay.stateWaiting, paused: a.statePaused, away: a.stateAway })[state];
};

/** A mark for how a player is doing: a dot for playing or waiting, a ring for paused, nothing when away. */
const StateMark = ({ state }: { state: ArenaPlayerState | null }) => {
  const stateText = useStateText();
  return state && state !== 'away' ? <i class={`state-mark ${state}`} role="img" aria-label={stateText(state)} /> : <i class="state-mark" />;
};

const AsideStandings = ({ view, size }: { view: ArenaView; size: number }) => {
  const t = useT();
  const stateText = useStateText();
  return (
    <Box title={t.arena.standings} class="aside-standings">
      <ol>
        {view.standings.slice(0, size).map((s) => (
          <li key={s.user.id}>
            <span class="place">{s.rank}</span>
            <StateMark state={s.state} />
            <span class="name">
              <b>{refName(t, s.user)}</b>
              <span class="rating">{ratingText(s)}</span>
            </span>
            <strong>{s.score}</strong>
          </li>
        ))}
      </ol>
      <More n={view.standings.length - size} />
      {view.status === 'started' && (
        <p class="legend" aria-hidden="true">
          {(['playing', 'waiting', 'paused'] as const).map((state) => (
            <span key={state}>
              <i class={`state-mark ${state}`} />
              {stateText(state)}
            </span>
          ))}
        </p>
      )}
    </Box>
  );
};

/**
 * The rounds up to the move shown (the last one, live), numbered by round, a move of each side, as the game's page
 * numbers them. A click on a move (Interact, in OBS) shows the board after it.
 */
const LastMoves = ({
  replay,
  shown,
  onGo,
  onWheel,
}: {
  replay: Replay;
  shown: number;
  onGo: (shown: number) => void;
  onWheel: (event: WheelEvent) => void;
}) => {
  const moveText = useMoveText();
  const total = replay.moves.length;
  const lastRound = Math.floor((total - 1) / 2);
  const to = Math.max(Math.floor((shown - 1) / 2), Math.min(lastRound, LAST_ROUNDS - 1));
  const from = Math.max(0, to - LAST_ROUNDS + 1);
  return (
    <ol class="moves" onWheel={onWheel}>
      {Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i).map((round) => (
        <li key={round}>
          <span class="number">{round + 1}</span>
          {[round * 2, round * 2 + 1].map((ply) =>
            ply < total ? (
              <button key={ply} type="button" class={`move${ply === shown - 1 ? ' current' : ''}`} onClick={() => onGo(ply + 1)}>
                {moveText(replay.positions[ply]!, replay.moves[ply]!).text}
              </button>
            ) : (
              <span key={ply} class="move" />
            ),
          )}
        </li>
      ))}
    </ol>
  );
};

/**
 * Going back through a game to talk it over, live on stream: the arrow keys (Home and End, or up and down, to the start
 * and back to the game), the wheel over the board or the moves, or a click on a move. `null` is the game as it goes on.
 */
const useReview = (total: number) => {
  const [shown, setShown] = useState<number | null>(null);
  const current = shown === null ? total : Math.min(shown, total);
  const totalRef = useRef(total);
  totalRef.current = total;
  // From the move shown when the step is taken, so keys pressed faster than the page renders all count.
  const go = (next: number | ((current: number) => number)) =>
    setShown((previous) => {
      const last = totalRef.current;
      const target = typeof next === 'number' ? next : next(previous === null ? last : Math.min(previous, last));
      return target >= last ? null : Math.max(0, target);
    });
  const lastWheel = useRef(0);
  useEffect(() => {
    const steps: Record<string, (current: number) => number> = {
      ArrowLeft: (n) => n - 1,
      ArrowRight: (n) => n + 1,
      ArrowUp: () => 0,
      Home: () => 0,
      ArrowDown: () => Infinity,
      End: () => Infinity,
    };
    const onKey = (event: KeyboardEvent) => {
      const step = steps[event.key];
      if (!step) return;
      event.preventDefault();
      go(step);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    if (event.deltaY === 0 || event.timeStamp - lastWheel.current < WHEEL_STEP_MS) return;
    lastWheel.current = event.timeStamp;
    const delta = event.deltaY > 0 ? 1 : -1;
    go((n) => n + delta);
  };
  return { current, reviewing: shown !== null && shown < total, go, onWheel };
};

const GameScreen = ({
  id,
  arena,
  looks,
  other,
  onShow,
}: {
  id: string;
  arena: ArenaView;
  looks: Looks;
  other: string | null;
  onShow: (id: string) => void;
}) => {
  const t = useT();
  const { view, receivedAt, error } = useGameSocket(id);
  const replay = useReplay(view);
  const review = useReview(replay?.moves.length ?? 0);
  const position = replay ? replay.positions[review.current]! : null;
  // Arrows and squares drawn with the right button, gone with the next move or a click on the board.
  const drawing = useDrawing(position);
  const topHand = useRef<HTMLDivElement>(null);
  const bottomHand = useRef<HTMLDivElement>(null);
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  useEffect(() => {
    if (topHand.current && bottomHand.current) setHands({ top: topHand.current, bottom: bottomHand.current });
  }, [view !== null]);
  if (!view || !replay || !position) return <div class="screen">{error && <p class="result">{error.message}</p>}</div>;
  const panel = (color: Color) => <PlayerPanel view={view} color={color} receivedAt={receivedAt} arena={arena} looks={looks} />;
  return (
    <div class="screen game">
      <div class={`main-game${review.reviewing ? ' reviewing' : ''}`} onWheel={review.onWheel}>
        {hands && (
          <BoardView
            position={position}
            movableColor={null}
            moves={NO_MOVES}
            lastMove={replay.moves[review.current - 1] ?? null}
            orientation="white"
            handElements={hands}
            inspector={false}
            showCoordinates={false}
            {...drawing.board}
          />
        )}
      </div>
      <div class="sides">
        {panel('black')}
        <div class="hand" ref={topHand} />
        {review.reviewing && (
          <button type="button" class="review" onClick={() => review.go(replay.moves.length)} title={t.arenaOverlay.backToLive}>
            {t.arenaOverlay.reviewing(Math.floor((review.current + 1) / 2))}
          </button>
        )}
        {view.status === 'started' || review.reviewing ? (
          <LastMoves replay={replay} shown={review.current} onGo={review.go} onWheel={review.onWheel} />
        ) : (
          <p class="result">{outcomeText(t, view.outcome, view.status === 'aborted')}</p>
        )}
        <div class="hand" ref={bottomHand} />
        {panel('white')}
      </div>
      <div class="aside">
        <AsideStandings view={arena} size={other ? ASIDE_WITH_GAME : ASIDE_ALONE} />
        {other && <SmallGame key={other} id={other} onShow={() => onShow(other)} />}
      </div>
    </div>
  );
};

/** The standings with each player's points game by game, and a word on how they are. */
const Table = ({ title, rows, looks, more = 0 }: { title: string; rows: readonly ArenaStanding[]; looks: Looks; more?: number }) => {
  const t = useT();
  const stateText = useStateText();
  const state = (s: ArenaStanding): string => (s.state ? stateText(s.state) : t.arena.gamesCount(s.games));
  return (
    <Box title={title} class="table">
      <ol>
        {rows.map((s) => (
          <li key={s.user.id}>
            <span class="place">{s.rank}</span>
            <Name standing={s} looks={looks} />
            <span class="sheet">
              {s.sheet.map((entry, i) => (
                <span key={i} class={entry.doubled ? 'double' : ''}>
                  {entry.points}
                </span>
              ))}
            </span>
            <span class="state">{state(s)}</span>
            <strong>{s.score}</strong>
          </li>
        ))}
      </ol>
      <More n={more} />
    </Box>
  );
};

const LastGame = ({ id }: { id: string }) => {
  const t = useT();
  const { view } = useGameSocket(id);
  const replay = useReplay(view);
  if (!view || !replay || view.status === 'aborted') return null;
  const points = (color: Color) => (view.outcome?.winner ? (view.outcome.winner === color ? '1' : '0') : '½');
  return (
    <Box title={t.arenaOverlay.lastGame} class="last-game">
      <p class="score">
        <b>{playerName(t, view.players.white)}</b>
        <span>
          {points('white')} - {points('black')}
        </span>
        <b>{playerName(t, view.players.black)}</b>
      </p>
      <p>{outcomeText(t, view.outcome)}</p>
      <MiniBoard position={replay.game.position} />
    </Box>
  );
};

/** Nobody is playing: everyone's points, the game that just ended and what comes next. */
const Between = ({ view, looks, now, last }: { view: ArenaView; looks: Looks; now: number; last: string | null }) => {
  const t = useT();
  const o = t.arenaOverlay;
  const closed = view.endsAt !== null && now >= view.endsAt - ARENA.pairingCutoffMinutes * 60_000;
  return (
    <div class="screen between">
      <Table title={t.arena.standings} rows={pageOf(view.standings, TABLE, now)} looks={looks} />
      <div class="beside">
        {last && <LastGame key={last} id={last} />}
        <section class="next">
          {closed ? (
            <h2>{t.arena.closedBar}</h2>
          ) : (
            <>
              <h2>{o.nextPairings}</h2>
              <p>{o.keepOpen(SITE)}</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

const Final = ({ view, looks }: { view: ArenaView; looks: Looks }) => {
  const t = useT();
  const played = view.standings.filter((s) => s.games > 0);
  // Nobody played: whoever joined is still worth a list.
  const listed = played.length > 0 ? played : view.standings;
  const steps = [played[1], played[0], played[2]].filter((s): s is ArenaStanding => Boolean(s));
  return (
    <div class="screen final">
      <section class="podium">
        {steps.map((s) => {
          const player = looks.get(s.user.id);
          return (
            <div key={s.user.id} class={`step step-${s.rank}`}>
              {s.trophy && <Trophy kind={s.trophy} size={s.rank === 1 ? 110 : 80} />}
              {player && <PlayerEmblem name={s.user.name} look={player.look} size={s.rank === 1 ? 76 : 64} />}
              <p class="name">
                <Flag country={player?.country ?? null} />
                <b>{refName(t, s.user)}</b>
              </p>
              <p>{t.arenaOverlay.points(s.score)}</p>
              <strong>{s.rank}</strong>
            </div>
          );
        })}
      </section>
      <Table title={t.arena.finalStandings} rows={listed.slice(0, TABLE)} looks={looks} more={listed.length - TABLE} />
    </div>
  );
};

const Header = ({ view, now }: { view: ArenaView; now: number }) => {
  const t = useT();
  const a = t.arena;
  const logo = useLogo();
  const left = view.endsAt === null ? null : view.endsAt - now;
  return (
    <header>
      <img src={logo} alt="" />
      <b>
        ligungi<i>.org</i>
      </b>
      <span class="title">{arenaName(t, view.startsAt)}</span>
      <span>{[t.modes[view.mode], speedText(t, { timeControl: view.timeControl, daysPerMove: null }), t.rated].join(' · ')}</span>
      <span class="when">
        {view.status === 'created' || view.status === 'canceled' ? (
          utcDate(t, view.startsAt)
        ) : view.status === 'finished' ? (
          a.statusFinished
        ) : left !== null && left > 0 ? (
          <>
            {a.endsIn} <b>{countdown(left)}</b>
          </>
        ) : (
          <>
            {a.timeUp} <b>{a.gamesLeft(view.games.length)}</b>
          </>
        )}
      </span>
    </header>
  );
};

const Footer = ({ view, next }: { view: ArenaView; next: number | null }) => {
  const t = useT();
  const o = t.arenaOverlay;
  const text =
    view.status === 'canceled'
      ? o.joinNext
      : view.status === 'finished'
        ? next !== null && `${t.arena.next(`${utcDate(t, next)}, ${utcTime(t, next)}`)} ·`
        : o.joinOrWatch;
  return (
    <footer>
      {text} <b>{SITE}</b>
    </footer>
  );
};

/**
 * The weekly Arena for streaming software (an OBS browser source, 16:9): the countdown, the game of the moment, the
 * standings between games and the podium, each coming on its own. `?game=` keeps one game on screen, to choose it by
 * hand or to rehearse with any game of the site.
 */
export const ArenaOverlayPage = ({ id }: { id?: string }) => {
  const t = useT();
  const { search } = useLocation();
  const pinned = /^[A-Za-z0-9]{8}$/.exec(new URLSearchParams(search).get('game') ?? '')?.[0] ?? null;
  const { arena, next: upcoming, check } = useOverlayArena(id ?? null);
  const { view } = useArena(arena);
  const next = view && upcoming !== null && upcoming > view.startsAt ? upcoming : null;
  const looks = usePlayerLooks(view);
  const [followed, setFollowed] = useState<Followed>(NO_GAME);
  const games = view?.status === 'started' ? view.games.map((game) => game.id) : [];

  useEffect(() => {
    document.body.classList.add('ligungi-overlay');
    return () => document.body.classList.remove('ligungi-overlay');
  }, []);
  // The next Arena is created when this one ends.
  useEffect(() => {
    if (view?.status === 'finished' || view?.status === 'canceled') check();
  }, [view?.status]);
  useEffect(() => setFollowed(NO_GAME), [arena]);
  useEffect(() => {
    const follow = () => setFollowed((state) => followGames(state, games, serverNow()));
    follow();
    const timer = setInterval(follow, 1000);
    return () => clearInterval(timer);
  }, [games.join(' ')]);

  const shown = pinned ?? followed.game;
  const screen = (view: ArenaView) => {
    if (shown) {
      return (
        <GameScreen
          key={shown}
          id={shown}
          arena={view}
          looks={looks}
          other={pinned ? null : gameAfter(games, shown)}
          onShow={(game) => setFollowed((state) => ({ ...state, game, overAt: null }))}
        />
      );
    }
    if (view.status === 'created') {
      return (
        <Ticking>
          {(now) =>
            now >= view.startsAt && view.standings.length < view.minPlayers ? (
              <Waiting view={view} looks={looks} now={now} />
            ) : (
              <Before view={view} looks={looks} now={now} />
            )
          }
        </Ticking>
      );
    }
    if (view.status === 'canceled') return <Canceled view={view} next={next} />;
    if (view.status === 'finished') return <Final view={view} looks={looks} />;
    return <Ticking>{(now) => <Between view={view} looks={looks} now={now} last={followed.last} />}</Ticking>;
  };

  return (
    <main class="ligungi-arena-overlay">
      <h1 class="ligungi-sr-only">{t.arenaOverlay.title}</h1>
      <HolidaySky />
      {view && view.id === arena && (
        <div class="stage gg-palette">
          <Ticking>{(now) => <Header view={view} now={now} />}</Ticking>
          {screen(view)}
          <Footer view={view} next={next} />
        </div>
      )}
    </main>
  );
};
