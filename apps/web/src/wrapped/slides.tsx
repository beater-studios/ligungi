// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  PIONEER_UNTIL,
  ARENA,
  ARCHETYPE_TRAIT,
  DAILY_STREAK_LEVELS,
  ARCHETYPES,
  RIVAL_MIN_GAMES,
  WRAPPED,
  WRAPPED_MIN_GAMES,
  type Archetype,
  type WrappedCommunity,
  type WrappedPerson,
  type WrappedPlayer,
} from '@ligungi/protocol';
import { createContext, type ComponentChildren, type VNode } from 'preact';
import { useContext, useLayoutEffect, useState } from 'preact/hooks';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { EmblemPicture, PlayerEmblem } from '../emblems/Emblem.tsx';
import { EndSeal } from '../game/EndSeal.tsx';
import { LINKS } from '../i18n/content/shared.tsx';
import { countryName, listText, refName, usePieceNames, useT, type Messages } from '../i18n/index.ts';
import { ACHIEVEMENT_PICTURES } from '../players/Achievement.tsx';
import { flagUrl } from '../players/flags.ts';
import { Glyph, Orbit } from './pieces.tsx';
import {
  ACHIEVEMENT_STEPS,
  activityBars,
  ARCHETYPE_ART,
  BOARD_LAP_SQUARES,
  dailyCalendar,
  FLAG_STEPS,
  fitGrid,
  mosaic,
  sealedEndings,
  SQUARE_CM,
} from './wrapped.ts';

/** One screen of the story: its look (`tone`, a class of the stylesheet) and what it says. */
export interface Slide {
  readonly id: string;
  readonly tone: string;
  readonly body: VNode;
  /** `false` for the screens about ligungi rather than the player, which are not shared as pictures. */
  readonly share?: false;
}

/** Whether the screen a component is on is the one shown, so its numbers count up then. */
export const SlideNow = createContext(false);

/** How long a number takes to count up to its value. */
export const COUNT_MS = 1100;

/**
 * A number that counts up from zero when its screen shows, and stands at its value otherwise (on the other screens and in
 * their pictures).
 */
const CountUp = ({ value, format }: { value: number; format: (n: number) => string }) => {
  const now = useContext(SlideNow);
  const [shown, setShown] = useState(value);
  // Before the screen is painted, so it never flashes the value and then drops to zero.
  useLayoutEffect(() => {
    if (!now || typeof requestAnimationFrame !== 'function') return setShown(value);
    setShown(0);
    let frame = 0;
    const start = performance.now();
    const step = (at: number) => {
      const k = Math.min(1, (at - start) / COUNT_MS);
      setShown(k < 1 ? value * (1 - Math.pow(2, -10 * k)) : value);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [now, value]);
  // Screen readers get the value once, never each step of the count.
  return (
    <>
      <span aria-hidden="true" data-count="step">
        {format(shown)}
      </span>
      <span class="ligungi-sr-only" data-count="value">
        {format(value)}
      </span>
    </>
  );
};

const number = (t: Messages, n: number, digits = 0): string => n.toLocaleString(t.locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
const times = (t: Messages, mine: number, average: number | null): string => number(t, average ? mine / average : 0, 1);
const dayMonth = (t: Messages, at: number): string => new Date(at).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });

const Person = ({ person, size }: { person: WrappedPerson; size: number }) => <PlayerEmblem name={person.user.name} look={person.look} size={size} />;

const Center = ({ children }: { children: ComponentChildren }) => <div class="ligungi-wrapped__center">{children}</div>;
const Kicker = ({ children }: { children: ComponentChildren }) => <p class="ligungi-wrapped__kicker">{children}</p>;

const Rings = () => (
  <div class="ligungi-wrapped__rings" aria-hidden="true">
    <i />
    <i />
    <i />
  </div>
);

/** Three bursts over the first screen, left out of its picture. */
const Fireworks = () => (
  <div class="ligungi-wrapped__fireworks" aria-hidden="true" data-capture="skip">
    {[0, 1, 2].map((burst) => (
      <span key={burst}>
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} style={{ '--angle': `${i * 30}deg` }} />
        ))}
      </span>
    ))}
  </div>
);

const Intro = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped;
  return (
    <Center>
      <Rings />
      <Fireworks />
      <div class="ligungi-wrapped__hero">
        <Orbit />
        <PlayerEmblem name={player.person.user.name} look={player.person.look} size={150} />
      </div>
      <h2 class="ligungi-wrapped__title">{w.intro.title(WRAPPED.year)}</h2>
      <p class="ligungi-wrapped__big">{player.person.user.name}</p>
      <p class="ligungi-wrapped__chip">{w.intro.joined(dayMonth(t, player.joinedAt))}</p>
      {player.joinedAt < PIONEER_UNTIL && <p class="ligungi-wrapped__tag">{w.intro.firstYear}</p>}
    </Center>
  );
};

const Games = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.games;
  const { games } = player;
  const parts: Array<[number, string, string]> = [
    [games.wins, 'win', w.wins(games.wins)],
    [games.draws, 'draw', w.draws(games.draws)],
    [games.losses, 'loss', w.losses(games.losses)],
  ];
  let at = 0;
  const gradient = parts
    .map(([n, kind]) => {
      const from = (at / games.total) * 360;
      at += n;
      return `var(--wrapped-${kind}) ${from}deg ${(at / games.total) * 360}deg`;
    })
    .join(',');
  const { weekly, bars } = activityBars(player.days);
  const busiest = [...player.days].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const most = Math.max(1, ...bars.map(({ games: n }) => n));
  const label = (day: string) => String(Number(day.slice(8)));
  return (
    <Center>
      <Kicker>{w.played}</Kicker>
      <div class="ligungi-wrapped__donut" style={{ background: `conic-gradient(${gradient})` }}>
        <b>
          <CountUp value={games.total} format={(n) => number(t, Math.round(n))} />
        </b>
        <span>{w.total(games.total)}</span>
      </div>
      <p class="ligungi-wrapped__legend">
        {parts.map(([, kind, text]) => (
          <span key={kind}>
            <i class={`is-${kind}`} />
            {text}
          </span>
        ))}
      </p>
      <div class="ligungi-wrapped__split" aria-hidden="true">
        <i style={{ flex: games.casual }} />
        <i style={{ flex: games.rated }} />
      </div>
      <p class="ligungi-wrapped__legend">
        <span>
          <i class="is-casual" />
          {w.casual(games.casual)}
        </span>
        <span>
          <i class="is-rated" />
          {w.rated(games.rated)}
        </span>
      </p>
      <p class="ligungi-wrapped__dim">{weekly ? w.perWeek : w.perDay}</p>
      <div class="ligungi-wrapped__days" aria-hidden="true">
        {bars.map(({ day, games: n }, i) => (
          <div key={day} style={{ '--i': String(i) }}>
            <i class={busiest && !weekly && day === busiest[0] ? 'is-peak' : undefined} style={{ height: `${(n / most) * 64 + 3}px` }} />
            <span>{bars.length <= 12 || i % Math.ceil(bars.length / 8) === 0 ? label(day) : ''}</span>
          </div>
        ))}
      </div>
      {busiest && (
        <p class="ligungi-wrapped__dim is-small">
          {w.busiestLine(dayMonth(t, Date.parse(`${busiest[0]}T12:00:00Z`)), busiest[1])}
          {player.bestStreak > 1 && <> · {w.streak(player.bestStreak)}</>}
        </p>
      )}
    </Center>
  );
};

const Piece = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const names = usePieceNames();
  const [first] = player.pieces;
  if (!first) return <></>;
  return (
    <Center>
      <Kicker>{t.wrapped.piece.kicker}</Kicker>
      <Glyph role={first.role} size={128} />
      <p class="ligungi-wrapped__mid">
        <b>{names.names[first.role]}</b>
      </p>
      <div class="ligungi-wrapped__bars">
        {player.pieces.map(({ role, moves }, i) => (
          <div key={role} style={{ '--i': String(i) }}>
            <Glyph role={role} size={28} />
            <span>{names.names[role]}</span>
            <i style={{ '--fill': `${(moves / first.moves) * 100}%` }} />
            <b>{moves}</b>
          </div>
        ))}
      </div>
      {player.mates && (
        <p class="ligungi-wrapped__chip">
          <Glyph role={player.mates.role} size={24} />
          <span>{t.wrapped.piece.mate(names.names[player.mates.role], player.mates.count)}</span>
        </p>
      )}
    </Center>
  );
};

const BestWin = ({ win }: { win: NonNullable<WrappedPlayer['bestWin']> }) => {
  const t = useT();
  const w = t.wrapped.best;
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <p class="ligungi-wrapped__mid">{w.beat}</p>
      <p class="ligungi-wrapped__who">
        <Person person={win.opponent} size={54} />
        <b>{refName(t, win.opponent.user)}</b>
      </p>
      <p class="ligungi-wrapped__dim">{w.rating(win.rating)}</p>
      <div class="ligungi-wrapped__board">
        <MiniBoard fen={win.fen} orientation={win.color} />
      </div>
      <p class="ligungi-wrapped__dim is-small">
        {w.won(t.reasons[win.reason], win.moves)}
        <span data-capture="skip">
          {' · '}
          <a href={`/${win.id}`}>{w.see}</a>
        </span>
      </p>
    </Center>
  );
};

const Rival = ({ player, rival }: { player: WrappedPlayer; rival: NonNullable<WrappedPlayer['rival']> }) => {
  const t = useT();
  const w = t.wrapped;
  // The next ones met most, after the rival.
  const others = player.opponents.top.filter(({ person }) => person.user.id !== rival.person.user.id).slice(0, 4);
  return (
    <Center>
      <Kicker>{w.rival.kicker}</Kicker>
      <p class="ligungi-wrapped__vs">
        <Person person={player.person} size={84} />
        <span aria-hidden="true">×</span>
        <Person person={rival.person} size={84} />
      </p>
      <p class="ligungi-wrapped__mid">
        {player.person.user.name} · <b>{refName(t, rival.person.user)}</b>
      </p>
      <p class="ligungi-wrapped__dim">{w.rival.games(rival.games)}</p>
      <div class="ligungi-wrapped__h2h" aria-hidden="true">
        <i class="is-win" style={{ flex: rival.wins }} />
        <i class="is-draw" style={{ flex: rival.draws }} />
        <i class="is-loss" style={{ flex: rival.losses }} />
      </div>
      <p class="ligungi-wrapped__legend is-large">
        <span>{w.games.wins(rival.wins)}</span>
        <span>{w.games.draws(rival.draws)}</span>
        <span>{w.games.losses(rival.losses)}</span>
      </p>
      {others.length > 0 && (
        <ol class="ligungi-wrapped__rivals">
          {others.map(({ person, games }, i) => (
            <li key={person.user.id}>
              <span>{i + 2}</span>
              <Person person={person} size={26} />
              <span>{refName(t, person.user)}</span>
              <b>{w.rival.count(games)}</b>
            </li>
          ))}
        </ol>
      )}
    </Center>
  );
};

const Opponents = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.rival;
  return (
    <Center>
      <Kicker>{w.opponents}</Kicker>
      <p class="ligungi-wrapped__mid">{w.met(player.opponents.count, RIVAL_MIN_GAMES - 1)}</p>
      <div class="ligungi-wrapped__wrap">
        {player.opponents.some.map((person) => (
          <Person key={person.user.id} person={person} size={44} />
        ))}
      </div>
      <p class="ligungi-wrapped__dim is-small">{w.noRival(WRAPPED.year + 1)}</p>
    </Center>
  );
};

const STYLE_BARS = ['captures', 'towers', 'drops', 'betrayals'] as const;

const Style = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.style;
  const { traits } = player.style;
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      {(player.style.towers > 0 || player.style.betrayals > 0) && (
        <div class="ligungi-wrapped__stats">
          {player.style.towers > 0 && (
            <div>
              <b>{player.style.towers}</b>
              <span>{w.towers(player.style.towers)}</span>
            </div>
          )}
          {player.style.betrayals > 0 && (
            <div>
              <b>{player.style.betrayals}</b>
              <span>{w.betrayals(player.style.betrayals)}</span>
            </div>
          )}
        </div>
      )}
      {STYLE_BARS.map((trait, i) => {
        const { mine, average } = traits[trait];
        const ratio = average ? mine / average : 0;
        return (
          <div key={trait} class={`ligungi-wrapped__trait${ratio >= 1.25 ? ' is-high' : ''}`} style={{ '--i': String(i) }}>
            <span>{w.traits[trait]}</span>
            <i style={{ '--fill': `${Math.min(100, ratio * 50)}%` }} />
            <small>
              {number(t, mine, 1)}
              <em>{w.average(number(t, average ?? 0, 1))}</em>
            </small>
          </div>
        );
      })}
      <p class="ligungi-wrapped__dim is-small">{w.per100}</p>
    </Center>
  );
};

const why = (t: Messages, archetype: Archetype, player: WrappedPlayer): ComponentChildren => {
  const w = t.wrapped.profile.why;
  const { traits, towers, betrayals } = player.style;
  const x = (archetype: Exclude<Archetype, 'balanced'>) => times(t, traits[ARCHETYPE_TRAIT[archetype]].mine, traits[ARCHETYPE_TRAIT[archetype]].average);
  switch (archetype) {
    case 'builder':
      return w.builder(towers, x('builder'));
    case 'hunter':
      return w.hunter(x('hunter'));
    case 'paratrooper':
      return w.paratrooper(x('paratrooper'));
    case 'traitor':
      return w.traitor(betrayals, x('traitor'));
    case 'marathoner':
      return w.marathoner(Math.round(traits.length.mine), x('marathoner'));
    case 'lightning':
      return w.lightning(Math.round(traits.fast.mine * 100), x('lightning'));
    case 'owl':
      return w.owl(Math.round(traits.night.mine * 100));
    case 'balanced':
      return w.balanced;
  }
};

const Profile = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.profile;
  const { archetype, also } = player.profile;
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <div class="ligungi-wrapped__glow">
        <div class="ligungi-wrapped__rays" aria-hidden="true" />
        <EmblemPicture emblem={ARCHETYPE_ART[archetype]} size={150} />
      </div>
      <h2 class="ligungi-wrapped__title is-accent">{w.titles[archetype]}</h2>
      <p class="ligungi-wrapped__mid">{w.lines[archetype]}</p>
      <p class="ligungi-wrapped__dim is-small">
        {why(t, archetype, player)}
        {also.length > 0 && (
          <>
            {' '}
            {w.also(
              listText(
                t,
                also.map((a) => w.names[a]),
              ),
            )}
          </>
        )}
      </p>
      <p class="ligungi-wrapped__others">
        {ARCHETYPES.map((a) => (
          <span key={a} class={a === archetype ? 'is-on' : undefined}>
            {w.names[a]}
          </span>
        ))}
      </p>
    </Center>
  );
};

const Training = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.training;
  const points = player.training.puzzleRating;
  const { storm, streak } = player.training.records;
  const peak = Math.max(...points);
  const spark = (() => {
    if (points.length < 2) return null;
    const low = Math.min(...points) - 20;
    const high = peak + 20;
    const x = (i: number) => ((i / (points.length - 1)) * 280).toFixed(1);
    const y = (v: number) => (80 - ((v - low) / (high - low)) * 80).toFixed(1);
    const top = points.indexOf(peak);
    return (
      <svg class="ligungi-wrapped__spark" viewBox="0 0 280 80" aria-hidden="true">
        <polyline pathLength={1} points={points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        <circle cx={x(top)} cy={y(peak)} r="5" />
      </svg>
    );
  })();
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      {player.training.lessons > 0 && (
        <div class="ligungi-wrapped__stats">
          <div>
            <b>{player.training.lessons}</b>
            <span>{w.lessons(player.training.lessons)}</span>
          </div>
        </div>
      )}
      {(storm !== null || streak !== null) && (
        <div class="ligungi-wrapped__stats">
          {storm !== null && (
            <div>
              <b>{number(t, storm)}</b>
              <span>{w.storm}</span>
            </div>
          )}
          {streak !== null && (
            <div>
              <b>{number(t, streak)}</b>
              <span>{w.streak}</span>
            </div>
          )}
        </div>
      )}
      {spark && (
        <>
          <p class="ligungi-wrapped__dim">{w.rating}</p>
          {spark}
          <p class="ligungi-wrapped__dim is-small">{w.ratingLine(points[0]!, peak)}</p>
        </>
      )}
    </Center>
  );
};

const Achievements = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.achievements;
  const { best } = player.arena;
  const ids = player.achievements;
  const grid = fitGrid(ids.length, ACHIEVEMENT_STEPS);
  const named = ids.length <= ACHIEVEMENT_STEPS[0].upTo;
  return (
    <Center>
      <Kicker>{w.kicker(WRAPPED.year)}</Kicker>
      {best && (
        <div class="ligungi-wrapped__arena">
          <span class="ligungi-wrapped__place" aria-label={w.placeLabel(best.rank)}>
            {w.place(best.rank)}
          </span>
          <div>
            <b>{player.arena.played > 1 ? w.arenas(player.arena.played, dayMonth(t, best.startsAt)) : w.arena(dayMonth(t, best.startsAt))}</b>
            <span>{w.arenaGames(best.games)}</span>
          </div>
        </div>
      )}
      {ids.length > 0 && (
        <>
          <p class="ligungi-wrapped__mid">{w.count(ids.length)}</p>
          <ul class={`ligungi-wrapped__grid${named ? ' is-named' : ''}`} style={{ '--size': `${grid.size}px` }}>
            {ids.slice(0, grid.shown).map((id, i) => (
              <li key={id} style={{ '--i': String(i) }}>
                <EmblemPicture emblem={ACHIEVEMENT_PICTURES[id]} size={grid.size} />
                <span class={named ? undefined : 'ligungi-sr-only'}>{t.achievements.list[id].title}</span>
              </li>
            ))}
            {grid.more > 0 && (
              <li class="ligungi-wrapped__more">
                <span aria-hidden="true">+{grid.more}</span>
                <span class="ligungi-sr-only">{w.more(grid.more)}</span>
              </li>
            )}
          </ul>
        </>
      )}
      {player.milestones.length > 0 && (
        <div class="ligungi-wrapped__milestones">
          <span>{w.milestones(WRAPPED.year)}</span>
          <ul>
            {player.milestones.map((id) => (
              <li key={id}>
                <EmblemPicture emblem={ACHIEVEMENT_PICTURES[id]} size={46} />
                <span class="ligungi-sr-only">{t.achievements.list[id].title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Center>
  );
};

const ShareOf = ({ player, community }: { player: WrappedPlayer; community: WrappedCommunity }) => {
  const t = useT();
  const w = t.wrapped.share;
  const share = player.games.total / Math.max(1, community.games);
  const percent = share * 100;
  // A share too small for one decimal place still says it is there, rather than "0.0%".
  const shown = (n: number) => (percent < 0.1 ? `<${number(t, 0.1, 1)}%` : `${number(t, n, percent < 10 ? 1 : 0)}%`);
  const lit = Math.max(1, Math.round(percent));
  const oneIn = Math.round(1 / share);
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <p class="ligungi-wrapped__mega">
        <CountUp value={percent} format={shown} />
      </p>
      <p class="ligungi-wrapped__mid">{w.line(player.games.total, number(t, community.games), WRAPPED.year)}</p>
      <div class="ligungi-wrapped__dotfield" aria-hidden="true">
        {Array.from({ length: 100 }, (_, i) => (
          <i key={i} class={i < lit ? 'is-on' : undefined} style={{ '--i': String(i) }} />
        ))}
      </div>
      {oneIn >= 2 && <p class="ligungi-wrapped__dim">{w.oneIn(oneIn)}</p>}
    </Center>
  );
};

const clockText = (seconds: number): string => {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const Time = ({ player }: { player: WrappedPlayer }) => {
  const w = useT().wrapped.time;
  const arenaMs = ARENA.durationMinutes * 60_000;
  const arenas = Math.floor(player.time / arenaMs);
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <p class="ligungi-wrapped__clock">
        <CountUp value={player.time / 1000} format={clockText} />
      </p>
      {arenas >= 1 && <p class="ligungi-wrapped__mid">{w.arenas(arenas, ARENA.durationMinutes / 60)}</p>}
      <p class="ligungi-wrapped__dim is-small">{w.note}</p>
    </Center>
  );
};

/** A path wandering over a 9×9 board, for the distance screen. */
const TRAIL = 'M10 82 L26 66 L26 42 L50 42 L58 18 L74 34 L82 10';

const Distance = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.distance;
  const meters = (player.squares * SQUARE_CM) / 100;
  const laps = Math.floor(player.squares / BOARD_LAP_SQUARES);
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <svg class="ligungi-wrapped__trail" viewBox="0 0 92 92" aria-hidden="true">
        <path class="is-grid" d={Array.from({ length: 10 }, (_, i) => `M${1 + i * 10} 1 V91 M1 ${1 + i * 10} H91`).join(' ')} />
        <path class="is-path" d={TRAIL} pathLength={1} />
        <circle cx="82" cy="10" r="4" />
      </svg>
      <p class="ligungi-wrapped__mega">
        <CountUp value={meters} format={(n) => number(t, n, meters < 10 ? 1 : 0)} />
      </p>
      <p class="ligungi-wrapped__mid">{w.unit(Math.round(meters))}</p>
      {laps >= 1 && <p class="ligungi-wrapped__dim">{w.laps(laps)}</p>}
      <p class="ligungi-wrapped__dim is-small">{w.note(SQUARE_CM)}</p>
    </Center>
  );
};

const Puzzles = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.puzzles;
  const { tried, puzzles, votes } = player.training;
  const cells = mosaic(tried, puzzles);
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <p class="ligungi-wrapped__mega is-small">
        <CountUp value={tried} format={(n) => number(t, Math.round(n))} />
      </p>
      <p class="ligungi-wrapped__dim">{w.tried(tried)}</p>
      <div class="ligungi-wrapped__mosaic" style={{ '--cols': String(cells.cols) }} aria-hidden="true">
        {cells.wins.map((win, i) => (
          <i key={i} class={win ? 'is-win' : undefined} style={{ '--i': String(i) }} />
        ))}
      </div>
      <p class="ligungi-wrapped__legend">
        <span>
          <i class="is-first" />
          {w.first}
        </span>
        <span>
          <i class="is-later" />
          {w.later}
        </span>
      </p>
      {puzzles > 0 && <p class="ligungi-wrapped__mid">{w.firstLine(puzzles)}</p>}
      {votes > 0 && <p class="ligungi-wrapped__dim is-small">{w.votes(votes)}</p>}
    </Center>
  );
};

/** How the games ended: the seal of the most common way, large, and the others under it. */
const Endings = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.endings;
  const { seals, other } = sealedEndings(player.endings);
  const [first, ...rest] = seals;
  if (!first) return null;
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <div class="ligungi-wrapped__stamp">
        <EndSeal reason={first.reason} />
      </div>
      <p class="ligungi-wrapped__mega is-small">
        <CountUp value={first.games} format={(n) => number(t, Math.round(n))} />
      </p>
      <p class="ligungi-wrapped__mid">{w.most[first.reason]}</p>
      {first.won + first.lost > 0 && (
        <p class="ligungi-wrapped__dim">{first.reason === 'mate' ? w.mates(first.won, first.lost) : w.decided(first.won, first.lost)}</p>
      )}
      {rest.length > 0 && (
        <ul class="ligungi-wrapped__seals">
          {rest.map(({ reason, games }, i) => (
            <li key={reason} style={{ '--i': String(i) }}>
              <EndSeal reason={reason} />
              <b>{number(t, games)}</b>
              <span>{w.names[reason]}</span>
            </li>
          ))}
        </ul>
      )}
      {other > 0 && <p class="ligungi-wrapped__dim is-small">{w.other(other)}</p>}
    </Center>
  );
};

/** The puzzle of the day through the year: the longest run with its paper cranes, or how many days until the first one comes. */
const Daily = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.daily;
  const solved = player.training.dailyDays.length;
  const { best, cells } = dailyCalendar(player.training.dailyDays);
  const level = DAILY_STREAK_LEVELS.filter((days) => best >= days).length;
  const weekday = new Intl.DateTimeFormat(t.locale, { weekday: 'narrow', timeZone: 'UTC' });
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      {level > 0 && <EmblemPicture emblem={ACHIEVEMENT_PICTURES.dayByDay} size={104} levels={{ dayByDay: level }} />}
      <p class={`ligungi-wrapped__mega${level > 0 ? ' is-small' : ''}`}>
        <CountUp value={level > 0 ? best : solved} format={(n) => number(t, Math.round(n))} />
      </p>
      <p class="ligungi-wrapped__mid">{level > 0 ? w.run(best) : w.solved(solved)}</p>
      {level > 0 && <p class="ligungi-wrapped__dim">{w.total(solved)}</p>}
      <div class="ligungi-wrapped__calendar" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{weekday.format(Date.UTC(2026, 10, 15 + i))}</span>
        ))}
        {cells.map((cell, i) => (
          <i key={i} class={cell ? `is-${cell}` : undefined} style={{ '--i': String(i) }} />
        ))}
      </div>
      <p class="ligungi-wrapped__legend">
        <span>
          <i class="is-solved" />
          {w.day}
        </span>
        {best > 1 && (
          <span>
            <i class="is-run" />
            {w.best(best)}
          </span>
        )}
      </p>
      {level === 0 && <p class="ligungi-wrapped__dim is-small">{w.first(DAILY_STREAK_LEVELS[0])}</p>}
    </Center>
  );
};

const SOURCES = ['other', 'arena', 'correspondence', 'scheduled'] as const;

const Sources = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped.sources;
  const shown = SOURCES.filter((key) => player.sources[key] > 0).sort((a, b) => player.sources[b] - player.sources[a]);
  const most = Math.max(...shown.map((key) => player.sources[key]));
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <div class="ligungi-wrapped__bubbles">
        {shown.map((key) => (
          <div key={key} class={`is-${key}`} style={{ '--size': `${Math.round(70 + 80 * Math.sqrt(player.sources[key] / most))}px` }}>
            <b>{number(t, player.sources[key])}</b>
            <span>{w[key]}</span>
          </div>
        ))}
      </div>
    </Center>
  );
};

const Values = () => {
  const w = useT().wrapped.values;
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <div class="ligungi-wrapped__zeros">
        {[w.ads, w.trackers, w.sold].map((label) => (
          <div key={label}>
            <b>0</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <p class="ligungi-wrapped__mid">{w.line}</p>
    </Center>
  );
};

const Support = () => {
  const w = useT().wrapped.support;
  return (
    <Center>
      <Rings />
      <h2 class="ligungi-wrapped__title">{w.title}</h2>
      <p class="ligungi-wrapped__mid">{w.text}</p>
      <a class="ligungi-wrapped__button" href={LINKS.support} target="_blank" rel="noopener noreferrer" data-capture="skip">
        {w.button}
      </a>
      <p class="ligungi-wrapped__dim is-small">{w.thanks(WRAPPED.year)}</p>
    </Center>
  );
};

const Community = ({ community }: { community: WrappedCommunity }) => {
  const t = useT();
  const names = usePieceNames();
  const w = t.wrapped.community;
  const flags = fitGrid(community.countries.length, FLAG_STEPS);
  return (
    <Center>
      <Rings />
      <Kicker>{w.kicker(WRAPPED.year)}</Kicker>
      <div class="ligungi-wrapped__stats is-grid">
        <div>
          <b>
            <CountUp value={community.games} format={(n) => number(t, Math.round(n))} />
          </b>
          <span>{w.games(community.games)}</span>
        </div>
        <div>
          <b>
            <CountUp value={community.moves} format={(n) => number(t, Math.round(n))} />
          </b>
          <span>{w.moves}</span>
        </div>
        <div>
          <b>
            <CountUp value={community.puzzles} format={(n) => number(t, Math.round(n))} />
          </b>
          <span>{w.puzzles}</span>
        </div>
        <div>
          <b>
            <CountUp value={community.accounts} format={(n) => number(t, Math.round(n))} />
          </b>
          <span>{w.accounts}</span>
        </div>
      </div>
      {community.checkmates > 0 && (
        <div class="ligungi-wrapped__checkmates">
          <EndSeal reason="mate" />
          <p>
            {w.checkmates(community.checkmates)}
            <span class="ligungi-wrapped__dim is-small">{w.checkmatesShare(Math.round((100 * community.checkmates) / community.games))}</span>
          </p>
        </div>
      )}
      {community.countries.length > 0 && (
        <>
          <p class="ligungi-wrapped__dim">{w.countries(community.countries.length)}</p>
          <ul class="ligungi-wrapped__flags" style={{ '--size': `${flags.size}px` }}>
            {community.countries.slice(0, flags.shown).map((country, i) => {
              const url = flagUrl(country);
              return url ? (
                <li key={country} style={{ '--i': String(i) }}>
                  <img src={url} alt={countryName(t, country)} width={flags.size} height={Math.round(flags.size * 0.75)} />
                </li>
              ) : null;
            })}
            {flags.more > 0 && (
              <li class="ligungi-wrapped__more">
                <span aria-hidden="true">+{flags.more}</span>
                <span class="ligungi-sr-only">{w.more(flags.more)}</span>
              </li>
            )}
          </ul>
        </>
      )}
      {community.mates && (
        <p class="ligungi-wrapped__chip">
          <Glyph role={community.mates.role} size={24} />
          <span>{w.mates(names.names[community.mates.role], community.mates.count)}</span>
        </p>
      )}
      {community.longest && (
        <p class="ligungi-wrapped__dim is-small">
          {w.longest(community.longest.moves, refName(t, community.longest.white), refName(t, community.longest.black))}
        </p>
      )}
    </Center>
  );
};

const Card = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped;
  const [favorite] = player.pieces;
  return (
    <div class="ligungi-wrapped__card">
      <Fireworks />
      <PlayerEmblem name={player.person.user.name} look={player.person.look} size={92} />
      <p class="ligungi-wrapped__mid">
        <b>{player.person.user.name}</b> · {w.title(WRAPPED.year)}
      </p>
      <p class="ligungi-wrapped__title is-accent is-small">{w.profile.titles[player.profile.archetype]}</p>
      <div class="ligungi-wrapped__stats is-grid is-small">
        <div>
          <b>{player.games.total}</b>
          <span>{w.card.games}</span>
        </div>
        <div>
          <b>{player.games.wins}</b>
          <span>{w.card.wins}</span>
        </div>
        <div>
          <b>{player.training.puzzles}</b>
          <span>{w.card.puzzles}</span>
        </div>
        {favorite && (
          <div>
            <Glyph role={favorite.role} size={34} />
            <span>{w.card.favorite}</span>
          </div>
        )}
      </div>
      {player.milestones.length > 0 && (
        <p class="ligungi-wrapped__row">
          {player.milestones.map((id) => (
            <EmblemPicture key={id} emblem={ACHIEVEMENT_PICTURES[id]} size={34} />
          ))}
        </p>
      )}
      <p class="ligungi-wrapped__url">ligungi.org/wrapped</p>
    </div>
  );
};

const Short = ({ games }: { games: number }) => {
  const t = useT();
  const w = t.wrapped.short;
  return (
    <Center>
      <EmblemPicture emblem={ARCHETYPE_ART.paratrooper} size={120} />
      <h2 class="ligungi-wrapped__title">{w.title(WRAPPED.year + 1)}</h2>
      <p class="ligungi-wrapped__mid">{w.text(WRAPPED_MIN_GAMES, WRAPPED.year, games)}</p>
      <p class="ligungi-wrapped__dots" aria-hidden="true">
        {Array.from({ length: WRAPPED_MIN_GAMES }, (_, i) => (
          <i key={i} class={i < games ? 'is-on' : undefined} />
        ))}
      </p>
      <p class="ligungi-wrapped__dim is-small">{w.next(WRAPPED_MIN_GAMES, WRAPPED.year + 1)}</p>
      <a class="ligungi-wrapped__button" href="/" data-capture="skip">
        {w.play}
      </a>
      <p class="ligungi-wrapped__dim is-small">{w.community}</p>
    </Center>
  );
};

const Guest = () => {
  const t = useT();
  const w = t.wrapped.guest;
  return (
    <Center>
      <h2 class="ligungi-wrapped__title">{w.title(WRAPPED.year + 1)}</h2>
      <p class="ligungi-wrapped__mid">{w.text}</p>
      <a class="ligungi-wrapped__button" href="/signup">
        {w.signup}
      </a>
      <a class="ligungi-wrapped__button is-ghost" href="/">
        {w.play}
      </a>
      <p class="ligungi-wrapped__url">ligungi.org</p>
    </Center>
  );
};

/** The screens of a year in review, those without anything to show left out. */
export const buildSlides = (view: { player: WrappedPlayer | null; community: WrappedCommunity; short: { games: number } | null }): Slide[] => {
  const { player, community, short } = view;
  const community_: Slide = { id: 'community', tone: 'community', body: <Community community={community} /> };
  const values: Slide = { id: 'values', tone: 'values', body: <Values />, share: false };
  const support: Slide = { id: 'support', tone: 'support', body: <Support />, share: false };
  if (!player) {
    if (short) return [{ id: 'short', tone: 'short', body: <Short games={short.games} /> }, community_, values, support];
    return [community_, values, support, { id: 'guest', tone: 'guest', body: <Guest />, share: false }];
  }
  const sources = SOURCES.filter((key) => player.sources[key] > 0).length;
  const slides: Array<Slide | false> = [
    { id: 'intro', tone: 'intro', body: <Intro player={player} /> },
    { id: 'games', tone: 'games', body: <Games player={player} /> },
    sealedEndings(player.endings).seals.length > 0 && { id: 'endings', tone: 'endings', body: <Endings player={player} /> },
    community.games > 0 && { id: 'share', tone: 'share', body: <ShareOf player={player} community={community} /> },
    player.time >= 60_000 && { id: 'time', tone: 'time', body: <Time player={player} /> },
    player.squares > 0 && { id: 'distance', tone: 'distance', body: <Distance player={player} /> },
    player.pieces.length > 0 && { id: 'piece', tone: 'piece', body: <Piece player={player} /> },
    player.bestWin !== null && { id: 'best', tone: 'best', body: <BestWin win={player.bestWin} /> },
    player.rival
      ? { id: 'rival', tone: 'rival', body: <Rival player={player} rival={player.rival} /> }
      : player.opponents.count > 0 && { id: 'opponents', tone: 'rival', body: <Opponents player={player} /> },
    sources >= 2 && { id: 'sources', tone: 'sources', body: <Sources player={player} /> },
    { id: 'style', tone: 'style', body: <Style player={player} /> },
    { id: 'profile', tone: `profile is-${player.profile.archetype}`, body: <Profile player={player} /> },
    player.training.tried > 0 && { id: 'puzzles', tone: 'puzzles', body: <Puzzles player={player} /> },
    player.training.dailyDays.length > 0 && { id: 'daily', tone: 'daily', body: <Daily player={player} /> },
    (player.training.lessons > 0 ||
      player.training.puzzleRating.length >= 2 ||
      player.training.records.storm !== null ||
      player.training.records.streak !== null) && { id: 'training', tone: 'training', body: <Training player={player} /> },
    (player.arena.best !== null || player.achievements.length > 0 || player.milestones.length > 0) && {
      id: 'achievements',
      tone: 'achievements',
      body: <Achievements player={player} />,
    },
    community_,
    values,
    support,
    { id: 'card', tone: 'card', body: <Card player={player} /> },
  ];
  return slides.filter((slide): slide is Slide => slide !== false);
};
