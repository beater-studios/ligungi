// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { positionOptionsOf, type Color } from '@ligungi/engine';
import { ARENA, type ArenaPlayerLook, type ArenaStanding, type ArenaView, type GameView } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { countdown, useArena, useNow } from '../arena/arena.ts';
import { followGames, gameAfter, NO_GAME, pageOf, useOverlayArena, usePlayerLooks, type Followed } from '../arena/overlay.ts';
import { Trophy } from '../arena/Trophy.tsx';
import { BoardView } from '../components/BoardView.tsx';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { useLocation } from '../core/router.ts';
import { PlayerEmblem } from '../emblems/Emblem.tsx';
import { useMoveText } from '../game/notation.ts';
import { useLogo } from '../holiday/logo.ts';
import { HolidaySky } from '../holiday/Sky.tsx';
import { replayGame } from '../game/replay.ts';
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

const SITE = 'ligungi.org/arena';

type Looks = ReadonlyMap<string, ArenaPlayerLook>;

const noNotice = () => undefined;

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
  const { view, receivedAt } = useGameSocket(id, noNotice);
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

const AsideStandings = ({ view, size }: { view: ArenaView; size: number }) => {
  const t = useT();
  return (
    <Box title={t.arena.standings} class="aside-standings">
      <ol>
        {view.standings.slice(0, size).map((s) => (
          <li key={s.user.id}>
            <span class="place">{s.rank}</span>
            <span class="name">
              <b>{refName(t, s.user)}</b>
              <span class="rating">{ratingText(s)}</span>
            </span>
            <strong>{s.score}</strong>
          </li>
        ))}
      </ol>
      <More n={view.standings.length - size} />
    </Box>
  );
};

const LastMoves = ({ replay }: { replay: ReturnType<typeof replayGame> }) => {
  const moveText = useMoveText();
  const total = replay.moves.length;
  // Numbered by round, a move of each side, as the game's page numbers them.
  const last = Math.floor((total - 1) / 2);
  const from = Math.max(0, last - LAST_ROUNDS + 1);
  return (
    <ol class="moves">
      {Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i).map((round) => (
        <li key={round}>
          <span class="number">{round + 1}</span>
          {[round * 2, round * 2 + 1].map((ply) =>
            ply < total ? (
              <span key={ply} class={`move${ply === total - 1 ? ' current' : ''}`}>
                {moveText(replay.positions[ply]!, replay.moves[ply]!).text}
              </span>
            ) : (
              <span key={ply} class="move" />
            ),
          )}
        </li>
      ))}
    </ol>
  );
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
  const { view, receivedAt, error } = useGameSocket(id, noNotice);
  const replay = useReplay(view);
  const topHand = useRef<HTMLDivElement>(null);
  const bottomHand = useRef<HTMLDivElement>(null);
  const [hands, setHands] = useState<{ top: HTMLElement; bottom: HTMLElement } | null>(null);
  useEffect(() => {
    if (topHand.current && bottomHand.current) setHands({ top: topHand.current, bottom: bottomHand.current });
  }, [view !== null]);
  if (!view || !replay) return <div class="screen">{error && <p class="result">{error}</p>}</div>;
  const panel = (color: Color) => <PlayerPanel view={view} color={color} receivedAt={receivedAt} arena={arena} looks={looks} />;
  return (
    <div class="screen game">
      <div class="main-game">
        {hands && (
          <BoardView
            position={replay.game.position}
            movableColor={null}
            moves={[]}
            lastMove={replay.moves[replay.moves.length - 1] ?? null}
            orientation="white"
            handElements={hands}
            inspector={false}
            showCoordinates={false}
          />
        )}
      </div>
      <div class="sides">
        {panel('black')}
        <div class="hand" ref={topHand} />
        {view.status === 'started' ? <LastMoves replay={replay} /> : <p class="result">{outcomeText(t, view.outcome, view.status === 'aborted')}</p>}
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
  const a = t.arena;
  const state = (s: ArenaStanding): string =>
    s.state ? { playing: a.statePlaying, waiting: a.stateWaiting, away: a.stateAway }[s.state] : a.gamesCount(s.games);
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
  const { view } = useGameSocket(id, noNotice);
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
      <span class="title">{a.title}</span>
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
  const now = useNow();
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
  useEffect(() => setFollowed((state) => followGames(state, games, Date.now())), [games.join(' '), now]);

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
      return now >= view.startsAt && view.standings.length < view.minPlayers ? (
        <Waiting view={view} looks={looks} now={now} />
      ) : (
        <Before view={view} looks={looks} now={now} />
      );
    }
    if (view.status === 'canceled') return <Canceled view={view} next={next} />;
    if (view.status === 'finished') return <Final view={view} looks={looks} />;
    return <Between view={view} looks={looks} now={now} last={followed.last} />;
  };

  return (
    <main class="ligungi-arena-overlay">
      <h1 class="ligungi-sr-only">{t.arenaOverlay.title}</h1>
      <HolidaySky />
      {view && view.id === arena && (
        <div class="stage gg-palette">
          <Header view={view} now={now} />
          {screen(view)}
          <Footer view={view} next={next} />
        </div>
      )}
    </main>
  );
};
