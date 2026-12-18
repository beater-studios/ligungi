// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Role } from '@ligungi/engine';
import {
  ARCHETYPE_TRAIT,
  ARCHETYPES,
  RIVAL_MIN_GAMES,
  WRAPPED,
  WRAPPED_MIN_GAMES,
  type Archetype,
  type WrappedCommunity,
  type WrappedPerson,
  type WrappedPlayer,
} from '@ligungi/protocol';
import type { ComponentChildren, VNode } from 'preact';
import { MiniBoard } from '../components/MiniBoard.tsx';
import { PieceGlyph } from '../components/PieceGlyph.tsx';
import { EmblemPicture, PlayerEmblem } from '../emblems/Emblem.tsx';
import { countryName, listText, refName, usePieceNames, useT, type Messages } from '../i18n/index.ts';
import { ACHIEVEMENT_PICTURES } from '../players/Achievement.tsx';
import { flagUrl } from '../players/flags.ts';
import { ACHIEVEMENT_STEPS, activityBars, ARCHETYPE_ART, FLAG_STEPS, fitGrid } from './wrapped.ts';

/** One screen of the story: its look (`tone`, a class of the stylesheet) and what it says. */
export interface Slide {
  readonly id: string;
  readonly tone: string;
  readonly body: VNode;
}

const number = (t: Messages, n: number, digits = 0): string => n.toLocaleString(t.locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
const times = (t: Messages, mine: number, average: number | null): string => number(t, average ? mine / average : 0, 1);
const dayMonth = (t: Messages, at: number): string => new Date(at).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });

const Glyph = ({ role, size, color = 'white' }: { role: Role; size: number; color?: 'white' | 'black' }) => (
  <span class="gg-palette ligungi-wrapped__piece" style={{ '--size': `${size}px` }}>
    <span class={`gg-mini-piece ${color}`}>
      <PieceGlyph role={role} />
    </span>
  </span>
);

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

const Intro = ({ player }: { player: WrappedPlayer }) => {
  const t = useT();
  const w = t.wrapped;
  return (
    <Center>
      <Rings />
      <PlayerEmblem name={player.person.user.name} look={player.person.look} size={150} />
      <h2 class="ligungi-wrapped__title">{w.intro.title(WRAPPED.year)}</h2>
      <p class="ligungi-wrapped__big">{player.person.user.name}</p>
      <p class="ligungi-wrapped__chip">{w.intro.joined(dayMonth(t, player.joinedAt))}</p>
      {player.joinedAt < WRAPPED.yearEnd && <p class="ligungi-wrapped__tag">{w.intro.firstYear}</p>}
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
        <b>{games.total}</b>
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
          <div key={day}>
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
        {player.pieces.map(({ role, moves }) => (
          <div key={role}>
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
      {STYLE_BARS.map((trait) => {
        const { mine, average } = traits[trait];
        const ratio = average ? mine / average : 0;
        return (
          <div key={trait} class={`ligungi-wrapped__trait${ratio >= 1.25 ? ' is-high' : ''}`}>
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
        <polyline points={points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        <circle cx={x(top)} cy={y(peak)} r="5" />
      </svg>
    );
  })();
  return (
    <Center>
      <Kicker>{w.kicker}</Kicker>
      <div class="ligungi-wrapped__stats">
        {player.training.puzzles > 0 && (
          <div>
            <b>{player.training.puzzles}</b>
            <span>{w.puzzles(player.training.puzzles)}</span>
          </div>
        )}
        {player.training.lessons > 0 && (
          <div>
            <b>{player.training.lessons}</b>
            <span>{w.lessons(player.training.lessons)}</span>
          </div>
        )}
      </div>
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
            {ids.slice(0, grid.shown).map((id) => (
              <li key={id}>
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
          <b>{number(t, community.games)}</b>
          <span>{w.games(community.games)}</span>
        </div>
        <div>
          <b>{number(t, community.moves)}</b>
          <span>{w.moves}</span>
        </div>
        <div>
          <b>{number(t, community.puzzles)}</b>
          <span>{w.puzzles}</span>
        </div>
        <div>
          <b>{number(t, community.accounts)}</b>
          <span>{w.accounts}</span>
        </div>
      </div>
      {community.countries.length > 0 && (
        <>
          <p class="ligungi-wrapped__dim">{w.countries(community.countries.length)}</p>
          <ul class="ligungi-wrapped__flags" style={{ '--size': `${flags.size}px` }}>
            {community.countries.slice(0, flags.shown).map((country) => {
              const url = flagUrl(country);
              return url ? (
                <li key={country}>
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
  if (!player) {
    if (short) return [{ id: 'short', tone: 'short', body: <Short games={short.games} /> }, community_];
    return [community_, { id: 'guest', tone: 'guest', body: <Guest /> }];
  }
  const slides: Array<Slide | false> = [
    { id: 'intro', tone: 'intro', body: <Intro player={player} /> },
    { id: 'games', tone: 'games', body: <Games player={player} /> },
    player.pieces.length > 0 && { id: 'piece', tone: 'piece', body: <Piece player={player} /> },
    player.bestWin !== null && { id: 'best', tone: 'best', body: <BestWin win={player.bestWin} /> },
    player.rival
      ? { id: 'rival', tone: 'rival', body: <Rival player={player} rival={player.rival} /> }
      : player.opponents.count > 0 && { id: 'opponents', tone: 'rival', body: <Opponents player={player} /> },
    { id: 'style', tone: 'style', body: <Style player={player} /> },
    { id: 'profile', tone: `profile is-${player.profile.archetype}`, body: <Profile player={player} /> },
    (player.training.puzzles > 0 || player.training.lessons > 0) && { id: 'training', tone: 'training', body: <Training player={player} /> },
    (player.arena.best !== null || player.achievements.length > 0 || player.milestones.length > 0) && {
      id: 'achievements',
      tone: 'achievements',
      body: <Achievements player={player} />,
    },
    community_,
    { id: 'card', tone: 'card', body: <Card player={player} /> },
  ];
  return slides.filter((slide): slide is Slide => slide !== false);
};
