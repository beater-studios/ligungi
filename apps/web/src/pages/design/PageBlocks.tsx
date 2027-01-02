// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ActivityHubView } from '../../discord/Hub.tsx';
import { Countdown } from '../../events/EventCard.tsx';
import { icons } from '../../icons.ts';
import { DiscordInviteCard } from '../home/DiscordInvite.tsx';
import { EmailInviteCard } from '../account/EmailGate.tsx';
import { Signal } from '../../lag/Lag.tsx';
import { NewsCardView } from '../../news/NewsCard.tsx';
import { Platforms } from '../Platforms.tsx';
import { SupportCardView } from '../home/SupportCard.tsx';
import { Avatar, PlayerTitle } from '../../players/Avatar.tsx';
import { ContributorMark } from '../../players/ContributorMark.tsx';
import { useT } from '../../i18n/index.ts';
import { WrappedBanner } from '../../wrapped/WrappedStrip.tsx';
import { Example, Section } from './parts.tsx';

const EmailStates = () => {
  const e = useT().email;
  return (
    <div class="ligungi-email">
      <p class="ligungi-email__current">
        <strong>alice@example.com</strong>
        <span class="ligungi-email__status is-confirmed">{e.confirmed}</span>
      </p>
      <p class="ligungi-email__current">
        <strong>new@example.com</strong>
        <span class="ligungi-email__status">{e.unconfirmed}</span>
      </p>
    </div>
  );
};

export const PageBlocksSection = () => (
  <Section
    id="pages"
    title="Page blocks"
    note="The redesigned pages (profile first) are built from these: a ligungi-page main, ligungi-card boxes, segmented tabs and chips."
  >
    <Example label="Card (.ligungi-card) with emblems, a title and the initial of a player without an account (players/Avatar.tsx)">
      <div class="ligungi-card ligungi-ds__row" style={{ padding: '1rem' }}>
        <Avatar name="Killua" look={{ emblem: null, title: null }} online />
        <Avatar name="Gon" look={{ emblem: { symbol: 'dragon', color: 'carmine', pattern: 'waves', frame: 'gold' }, title: 'dragon' }} />
        <PlayerTitle look={{ emblem: null, title: 'dragon' }} />
        <Avatar name="Anonymous" look={null} />
        <span>A box on the page background, with the shadow and corners of every card.</span>
      </div>
    </Example>
    <Example label="Contributor mark, on the profile only (players/ContributorMark.tsx)">
      <ContributorMark areas={['code', 'translations']} />
    </Example>
    <Example label="Delay of the connection (lag/Lag.tsx): lila's signal bars, from great to poor and with no connection; LagStatus is the menu's last line and LagPanel the top of /lag">
      <div class="ligungi-ds__row">
        {[40, 250, 600, 900, null].map((ping) => (
          <Signal key={ping} ping={ping} />
        ))}
      </div>
    </Example>
    <Example label="Countdown to an event (events/EventCard.tsx)">
      <Countdown ms={216_305_000} />
    </Example>
    <Example label="Tabs (.ligungi-segmented) and chips (.ligungi-chip)">
      <div style={{ display: 'grid', gap: '0.75rem' }}>
        <nav class="ligungi-segmented" aria-label="Example tabs">
          <a class="active" href="#pages">
            All <strong>52</strong>
          </a>
          <a href="#pages">
            Rated <strong>38</strong>
          </a>
          <a href="#pages">
            Wins <strong>29</strong>
          </a>
        </nav>
        <nav class="ligungi-chips" aria-label="Example chips">
          <a class="ligungi-chip active" href="#pages">
            All modes
          </a>
          <a class="ligungi-chip" href="#pages">
            Advanced
          </a>
        </nav>
      </div>
    </Example>
    <Example label="Like toggle (study/StudyLike.tsx, .ligungi-study__like): a heart that turns red once pressed (aria-pressed), the count beside it, and for a guest a link to sign in">
      <div class="ligungi-ds__row">
        <button
          type="button"
          class="button button-empty text ligungi-study__like"
          aria-pressed="false"
          aria-label="Like this study (3 likes)"
          data-icon={icons.HeartOutline}
        >
          3
        </button>
        <button
          type="button"
          class="button button-empty text ligungi-study__like"
          aria-pressed="true"
          aria-label="Like this study (4 likes)"
          data-icon={icons.Heart}
        >
          4
        </button>
        <a class="ligungi-study__like" href="#pages" data-icon={icons.HeartOutline}>
          3 likes
        </a>
      </div>
    </Example>
    <Example label="Results table (.ligungi-search-table): a header row, then one link per row, every other one shaded; on phones the columns fold into two lines (game search)">
      <div class="ligungi-card" style={{ width: '100%', overflow: 'hidden' }}>
        <div class="ligungi-search-table__head" aria-hidden="true">
          <span>Players</span>
          <span>Result</span>
          <span>Mode and pace</span>
          <span class="ligungi-search-table__moves">Moves</span>
          <span class="ligungi-search-table__date">Date</span>
        </div>
        <ul class="ligungi-search-table">
          {[
            ['Mira (1580) × tenzo (1502)', 'White wins', 'resignation', 'Advanced · 10+5 · Rated', 131],
            ['kaiq (1577) × Rafa (1490)', 'Draw', 'repetition', 'Beginner · 3 days per move · Casual', 64],
          ].map(([players, result, how, mode, moves]) => (
            <li key={String(players)}>
              <a class="ligungi-search-table__row" href="#pages">
                <span class="ligungi-search-table__players">{players}</span>
                <span class="ligungi-search-table__result">
                  {result}
                  <small>{how}</small>
                </span>
                <span class="ligungi-search-table__mode">{mode}</span>
                <span class="ligungi-search-table__moves">{moves}</span>
                <span class="ligungi-search-table__date">Nov 20, 2026</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Example>
    <Example label="Press kit image (.ligungi-press__item, pages/PressKit.tsx): a preview on its own backdrop, the name, the size and a download link named after the image and its size">
      <ul class="ligungi-press__grid" style={{ maxWidth: '30rem' }}>
        <li class="ligungi-press__item">
          <div class="ligungi-press__preview ligungi-press__preview--dark">
            <img src="/press/thumbs/logo-white-1600x480.png" alt="" width={1600} height={480} />
          </div>
          <span class="ligungi-press__name">Logo, white</span>
          <span class="ligungi-press__size">1600 × 480 · PNG</span>
          <a
            class="button button-empty ligungi-press__download"
            href="/press/logo-white-1600x480.png"
            download="ligungi-logo-white-1600x480.png"
            aria-label="Download Logo, white, 1600 × 480"
          >
            Download
          </a>
        </li>
      </ul>
    </Example>
    <Example label="Live badge (.ligungi-live-badge)">
      <span class="ligungi-live-badge">Live</span>
    </Example>
    <Example label="Game row (.ligungi-game-row)">
      <ul class="ligungi-game-list" style={{ padding: 0 }}>
        <li>
          <a class="ligungi-game-row ligungi-game-row--win" href="#pages">
            <span class="ligungi-game-row__result">Win</span>
            <span class="ligungi-game-row__main">
              <span class="ligungi-game-row__opponent">
                vs Netero <span class="ligungi-game-row__rating">2100</span>
              </span>
              <span class="ligungi-game-row__meta">Advanced · 10+5 · Rated · checkmate · 64 moves</span>
            </span>
            <span class="ligungi-game-row__diff">+11</span>
            <span class="ligungi-game-row__date">Nov 13, 2026</span>
          </a>
        </li>
      </ul>
    </Example>
    <Example label="Quick pairing (.ligungi-pools, .ligungi-pool; --suggested marks the mode's suggested clock)">
      <div class="ligungi-pools" style={{ maxWidth: '30rem' }}>
        <button type="button" class="ligungi-pool ligungi-pool--suggested">
          <span class="ligungi-pool__suggested">Suggested</span>
          <span class="ligungi-pool__clock">10+5</span>
          <span class="ligungi-pool__kind">Rated</span>
          <span class="ligungi-pool__waiting is-waiting">2 waiting</span>
        </button>
        <button type="button" class="ligungi-pool">
          <span class="ligungi-pool__clock">30+20</span>
          <span class="ligungi-pool__kind">Rated</span>
          <span class="ligungi-pool__waiting">nobody waiting</span>
        </button>
      </div>
    </Example>
    <Example label="Open game row (.ligungi-seek)">
      <ul class="ligungi-card ligungi-seeks">
        <li class="ligungi-seek">
          <span class="ligungi-seek__player">
            <span class="is is2 color-icon random" />
            <span class="ligungi-seek__name">Netero</span>
            <span class="ligungi-seek__rating">2100</span>
          </span>
          <span class="ligungi-seek__time">15+10</span>
          <span class="ligungi-seek__mode">Advanced</span>
          <span class="ligungi-seek__kind">Rated</span>
          <span class="ligungi-seek__meta">Advanced · 15+10 · Rated</span>
          <button type="button" class="button ligungi-button-good ligungi-seek__action">
            Join
          </button>
        </li>
      </ul>
    </Example>
    <Example label="Game in progress (.ligungi-live-strip)">
      <section class="ligungi-card ligungi-live-strip">
        <span class="ligungi-live-badge">Your game</span>
        <span class="ligungi-live-strip__text">Gon × Killua · Advanced · 10+5</span>
        <a class="button" href="#pages">
          Back to the game
        </a>
      </section>
    </Example>
    <Example label="Ranking rows with medals and the viewer's row (.ligungi-ranking-row)">
      <ol class="ligungi-card ligungi-ranking-list">
        <li class="ligungi-ranking-row">
          <span class="ligungi-ranking-row__rank ligungi-ranking-row__rank--1">1</span>
          <span class="ligungi-ranking-row__player">
            <a class="user-link online" href="#pages">
              <i class="line" />
              Netero
            </a>
          </span>
          <strong class="ligungi-ranking-row__rating">2100</strong>
          <span class="ligungi-ranking-row__games">40</span>
          <span class="ligungi-ranking-row__record">
            <span class="ligungi-ranking-row__win">25</span> · 3 · <span class="ligungi-ranking-row__loss">12</span>
          </span>
          <span class="ligungi-ranking-row__meta">40 games · 25 W · 3 D · 12 L</span>
        </li>
        <li class="ligungi-ranking-row ligungi-ranking-row--me">
          <span class="ligungi-ranking-row__rank">27</span>
          <span class="ligungi-ranking-row__player">
            <a class="user-link offline" href="#pages">
              <i class="line" />
              Gon
            </a>
            <span class="ligungi-tag">you</span>
          </span>
          <strong class="ligungi-ranking-row__rating">1580</strong>
          <span class="ligungi-ranking-row__games">15</span>
          <span class="ligungi-ranking-row__record">
            <span class="ligungi-ranking-row__win">9</span> · 2 · <span class="ligungi-ranking-row__loss">4</span>
          </span>
          <span class="ligungi-ranking-row__meta">15 games · 9 W · 2 D · 4 L</span>
        </li>
      </ol>
    </Example>
    <Example label="Pagination (.ligungi-ranking-pages)">
      <nav class="ligungi-ranking-pages" aria-label="Pages" style={{ marginInlineStart: 0 }}>
        <button type="button" class="ligungi-ranking-pages__step" disabled>
          Previous
        </button>
        <button type="button" class="ligungi-ranking-pages__number active" aria-current="page">
          1
        </button>
        <button type="button" class="ligungi-ranking-pages__number">
          2
        </button>
        <span class="ligungi-ranking-pages__gap">…</span>
        <button type="button" class="ligungi-ranking-pages__number">
          9
        </button>
        <button type="button" class="ligungi-ranking-pages__step">
          Next
        </button>
      </nav>
    </Example>
    <Example label="Discord hub (ActivityHubView): the home page inside the Discord Activity, with who is in the call, a form to open a room and the call's rooms and games">
      <ActivityHubView
        state={{ status: 'ready', instanceId: 'design', reason: 'unlinked' }}
        people={[
          { id: '1', name: 'Ana', avatar: null },
          { id: '2', name: 'Bruno', avatar: null },
          { id: '3', name: 'Carla', avatar: null },
        ]}
        hall={{
          rooms: [
            {
              challengeId: 'design1',
              settings: {
                mode: 'beginner',
                rated: false,
                timeControl: { initial: 600, increment: 5 },
                daysPerMove: null,
                color: 'random',
                freeDraft: false,
                doneWithLast: false,
                fullDraft: false,
                afterDraft: 'first',
                blindDraft: false,
                partialBetrayal: false,
                randomFirst: false,
              },
              challenger: { name: 'Ana', user: { id: 'ana', name: 'Ana' }, rating: 1512, provisional: false, look: { emblem: null, title: null } },
              mine: false,
            },
            {
              challengeId: 'design2',
              settings: {
                mode: 'advanced',
                rated: false,
                timeControl: { initial: 300, increment: 3 },
                daysPerMove: null,
                color: 'white',
                freeDraft: false,
                doneWithLast: false,
                fullDraft: false,
                afterDraft: 'first',
                blindDraft: false,
                partialBetrayal: false,
                randomFirst: false,
              },
              challenger: { name: '', user: null, rating: null, provisional: false, look: null },
              mine: true,
            },
          ],
          games: [
            {
              id: 'design3',
              mode: 'intermediate',
              rated: false,
              timeControl: { initial: 600, increment: 5 },
              players: {
                white: { name: 'Bruno', user: { id: 'bruno', name: 'Bruno' }, rating: 1480, provisional: false, ratingDiff: null },
                black: { name: 'Carla', user: { id: 'carla', name: 'Carla' }, rating: 1530, provisional: false, ratingDiff: null },
              },
              status: 'started',
              outcome: null,
              plies: 14,
              fen: '',
              createdAt: 0,
              endedAt: null,
              clock: null,
              daysPerMove: null,
              deadlineIn: null,
              turn: 'white',
              waitingOn: ['white'],
              voided: false,
              arena: null,
            },
          ],
          race: { id: 'design4', status: 'waiting', players: 2 },
        }}
        onOpen={async () => undefined}
        onJoin={async () => undefined}
        onClose={async () => undefined}
        onInvite={() => undefined}
        onRace={async () => undefined}
      />
    </Example>
    <Example label="Invitation to the year in review (home, in January): the player's own, or the community's; a .ligungi-live-strip once opened">
      <WrappedBanner player={{ name: 'Gon', look: { emblem: null, title: null } }} />
      <WrappedBanner player={null} />
    </Example>
    <Example label="Latest news (home, under the live game): one version at a time, the whole card opens the news page; closed with the X, or by opening that page, until the next news">
      <div style={{ maxWidth: '20rem' }}>
        <NewsCardView
          date="2026-12-29"
          text={{
            title: 'Premoves in the draft and defense puzzles',
            summary: "Line up your moves from the draft on, and practice stopping your opponent's mate.",
          }}
          onClose={() => undefined}
        />
      </div>
    </Example>
    <Example label="Invitation to the Discord server (home, under the live game): Discord's color for its button, closed with the X for good in this browser">
      <div style={{ maxWidth: '20rem' }}>
        <DiscordInviteCard onClose={() => undefined} />
      </div>
    </Example>
    <Example label="Invitation to add an email (home and account pages, at the top, until the date accounts need one): a strip with its action and Remind me later, which hides it until the browser's next session">
      <EmailInviteCard added={false} date="01/02/2027" onClose={() => undefined} />
    </Example>
    <Example label="An email and its state (Account > Security, and the screen asking to confirm it): the address, then Confirmed with a check mark or Waiting for confirmation, as text in a bordered pill">
      <EmailStates />
    </Example>
    <Example label="Platform cards (.ligungi-platform, the page of other platforms): a wide one with a picture, text and its actions, a plain one with a tag for what is not ready, and a row of small ones whose link sits on the last line">
      <Platforms />
    </Example>
    <Example label="Support card (home, at the end of the first column): from the fifth day a browser visits the site, closed with the X until the next Arena season">
      <div style={{ maxWidth: '20rem' }}>
        <SupportCardView onClose={() => undefined} />
      </div>
    </Example>
  </Section>
);
