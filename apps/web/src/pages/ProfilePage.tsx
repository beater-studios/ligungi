// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, opposite, type Color, type Mode } from '@ligungi/engine';
import {
  LEADERBOARD_ACTIVE_DAYS,
  gameFiltersQuery,
  isErrorCode,
  parseGameFilters,
  type GameFilters,
  type BookmarkedGame,
  type GameCounts,
  type GameSummary,
  type ResultFilter,
  type UserProfile,
} from '@ligungi/protocol';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { LoadError } from '../components/LoadError.tsx';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { CreateGame } from '../game/CreateGame.tsx';
import { Flag } from '../players/Flag.tsx';
import { Avatar, PlayerTitle } from '../players/Avatar.tsx';
import { ContributorMark } from '../players/ContributorMark.tsx';
import { ProfileAchievements } from '../players/ProfileAchievements.tsx';
import { RankName } from '../players/Rank.tsx';
import { ModPanel } from '../mod/ModPanel.tsx';
import { Crosstable } from '../game/Crosstable.tsx';
import { ProfileAbout } from '../players/ProfileAbout.tsx';
import { ActivityTimeline } from '../players/ActivityFeed.tsx';
import { ProfileArenas } from '../players/ProfileArenas.tsx';
import { ProfilePuzzles } from '../players/ProfilePuzzles.tsx';
import { ProfileStudies } from '../players/ProfileStudies.tsx';
import { RatingHistory } from '../players/RatingHistory.tsx';
import { ReportButton } from '../mod/ReportButton.tsx';
import { Select } from '../components/ui.tsx';
import { countryName, formatClock, formatDate, playerName, speedText, useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { navigate, useLocation } from '../core/router.ts';
import { session } from '../core/session.ts';
import { useMediaQuery } from '../core/useMediaQuery.ts';
import { useStore } from '../core/store.ts';
import { ProfileScheduled } from '../scheduled/ScheduledRow.tsx';

const PAGE = 20;

type GameResult = 'win' | 'loss' | 'draw' | 'aborted' | 'playing';

const resultOf = (game: GameSummary, color: Color): GameResult => {
  if (game.status === 'aborted') return 'aborted';
  if (game.status === 'started') return 'playing';
  const winner = game.outcome?.winner;
  if (!winner) return 'draw';
  return winner === color ? 'win' : 'loss';
};

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0');

/**
 * One correspondence game in progress from the profile owner's side: whether it waits on them, the opponent, the game
 * and the time left for the move.
 */
const PlayingRow = ({ game, userId }: { game: GameSummary; userId: string }) => {
  const t = useT();
  const color: Color = game.players.white.user?.id === userId ? 'white' : 'black';
  const opponent = game.players[opposite(color)];
  const theirs = game.waitingOn.includes(color);
  const meta = [t.modes[game.mode], speedText(t, game), game.rated ? t.rated : t.casual, t.profile.moves(game.plies)].join(' · ');
  return (
    <li>
      <a class={`ligungi-game-row ligungi-game-row--playing${theirs ? ' is-their-move' : ''}`} href={`/${game.id}`}>
        <span class="ligungi-game-row__result">{theirs ? t.profile.toPlay : t.profile.waiting}</span>
        <span class="ligungi-game-row__main">
          <span class="ligungi-game-row__opponent">
            {t.profile.against(playerName(t, opponent))}
            {opponent.rating !== null && <span class="ligungi-game-row__rating"> {opponent.rating}</span>}
          </span>
          <span class="ligungi-game-row__meta">{meta}</span>
        </span>
        <span class="ligungi-game-row__diff" />
        <span class="ligungi-game-row__date">{game.deadlineIn !== null ? t.nav.timeLeft(formatClock(game.deadlineIn)) : ''}</span>
      </a>
    </li>
  );
};

/**
 * One game from the profile owner's side: result, opponent, how it went, rating change and date. A bookmarked game of
 * others belongs to neither side: it names both players and who won.
 */
const GameRow = ({ game, userId, note }: { game: GameSummary; userId: string; note?: string }) => {
  const t = useT();
  const played = game.players.white.user?.id === userId || game.players.black.user?.id === userId;
  const color: Color = game.players.white.user?.id === userId ? 'white' : 'black';
  const own = game.players[color];
  const opponent = game.players[opposite(color)];
  const result = resultOf(game, color);
  const labels = {
    win: t.profile.resultWin,
    loss: t.profile.resultLoss,
    draw: t.profile.resultDraw,
    aborted: t.profile.resultAborted,
    playing: t.profile.tabPlaying,
  };
  const winner = played ? null : (game.outcome?.winner ?? null);
  const label = winner ? { white: t.profile.resultWhite, black: t.profile.resultBlack }[winner] : labels[result];
  const reason = game.outcome ? t.reasons[game.outcome.reason] : null;
  const meta = [
    t.modes[game.mode],
    speedText(t, game),
    game.rated ? t.rated : t.casual,
    ...(reason ? [`${reason} · ${t.profile.moves(game.plies)}`] : []),
    ...(game.voided ? [t.profile.voided] : []),
  ].join(' · ');
  return (
    <li>
      <a class={`ligungi-game-row ligungi-game-row--${winner ? 'others' : result}`} href={`/${game.id}`}>
        <span class="ligungi-game-row__result">{label}</span>
        <span class="ligungi-game-row__main">
          <span class="ligungi-game-row__opponent">
            {played ? (
              <>
                {t.profile.against(playerName(t, opponent))}
                {opponent.rating !== null && <span class="ligungi-game-row__rating"> {opponent.rating}</span>}
              </>
            ) : (
              t.arena.vs(playerName(t, game.players.white), playerName(t, game.players.black))
            )}
          </span>
          <span class="ligungi-game-row__meta">{meta}</span>
          {note && <span class="ligungi-game-row__note">{note}</span>}
        </span>
        <span class="ligungi-game-row__diff">{played && own.ratingDiff !== null ? signed(own.ratingDiff) : ''}</span>
        <span class="ligungi-game-row__date">{formatDate(t, game.createdAt)}</span>
      </a>
    </li>
  );
};

/** One mode in the ratings list: rating, rank, leaderboard position and record, linking to that mode's ranking. */
const RatingRow = ({ profile, mode }: { profile: UserProfile; mode: Mode }) => {
  const t = useT();
  const rating = profile.ratings[mode];
  const rank = profile.ranks[mode];
  const { wins, draws, losses } = profile.records[mode];
  const total = wins + draws + losses;
  const share = (n: number) => `${(n / total) * 100}%`;
  // Off the leaderboard: provisional, or established but without a recent rated game in the mode.
  const inactive = rank === null && rating.games > 0 && !rating.provisional;
  const standing = rank !== null ? `#${rank}` : inactive ? t.profile.inactive : rating.games ? t.profile.provisional : '';
  return (
    <li>
      <a class={`ligungi-profile-rating${rating.games ? '' : ' ligungi-profile-rating--empty'}`} href={`/ranking/${mode}`}>
        <span class="ligungi-profile-rating__main">
          <span class="ligungi-profile-rating__mode">{t.modes[mode]}</span>
          <RankName rating={rating.games ? rating.rating : null} provisional={rating.provisional} class="ligungi-profile-rating__level" />
          <span class="ligungi-profile-rating__meta">
            {standing && (
              <>
                <span
                  class={rank !== null ? 'ligungi-profile-rating__rank' : undefined}
                  title={inactive ? t.profile.inactiveHint(LEADERBOARD_ACTIVE_DAYS) : undefined}
                >
                  {standing}
                </span>
                {' · '}
              </>
            )}
            {t.profile.ratedGames(rating.games)}
          </span>
          {total > 0 && (
            <>
              <span class="ligungi-rating-card__bar" aria-hidden="true">
                <span class="win" style={{ width: share(wins) }} />
                <span class="draw" style={{ width: share(draws) }} />
                <span class="loss" style={{ width: share(losses) }} />
              </span>
              <span class="ligungi-profile-rating__meta">{t.profile.record(wins, draws, losses)}</span>
            </>
          )}
        </span>
        <strong class="ligungi-profile-rating__value">
          {rating.rating}
          {rating.provisional ? '?' : ''}
        </strong>
      </a>
    </li>
  );
};

const readFilters = (search: string): GameFilters => {
  const parsed = parseGameFilters(new URLSearchParams(search));
  return isErrorCode(parsed) ? {} : parsed;
};

const hrefFor = (name: string, filters: GameFilters) => {
  const query = gameFiltersQuery(filters).toString();
  return `/@/${name}${query ? `?${query}` : ''}`;
};

/** Mode chips, then color and opponent; the result and rated filters live in the tabs above. */
const FilterForm = ({ name, filters }: { name: string; filters: GameFilters }) => {
  const t = useT();
  const [vs, setVs] = useState(filters.vs ?? '');
  useEffect(() => setVs(filters.vs ?? ''), [filters.vs]);
  const go = (patch: { [K in keyof GameFilters]?: GameFilters[K] | undefined }) => {
    const next: Record<string, unknown> = { ...filters, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === '') delete next[key];
    navigate(hrefFor(name, next as GameFilters), false, false);
  };
  const { mode, ...withoutMode } = filters;
  const active = Object.keys(filters).length > 0;
  return (
    <div class="ligungi-history-filters">
      <nav class="ligungi-chips" aria-label={t.common.mode}>
        <a class={`ligungi-chip${mode ? '' : ' active'}`} href={hrefFor(name, withoutMode)}>
          {t.profile.allModes}
        </a>
        {MODES.map((m) => (
          <a key={m} class={`ligungi-chip${mode === m ? ' active' : ''}`} href={hrefFor(name, { ...withoutMode, mode: m })}>
            {t.modes[m]}
          </a>
        ))}
      </nav>
      <form
        class="form3 ligungi-history-filters__form"
        onSubmit={(e) => {
          e.preventDefault();
          go({ vs: vs.trim() || undefined });
        }}
      >
        <Select
          ariaLabel={t.common.yourColor}
          value={filters.color ?? ''}
          options={[
            { value: '', label: t.profile.anyColor },
            { value: 'white', label: t.colors.white },
            { value: 'black', label: t.colors.black },
          ]}
          onChange={(value) => go({ color: (value || undefined) as GameFilters['color'] })}
        />
        <input
          class="form-control"
          type="search"
          placeholder={t.profile.opponent}
          aria-label={t.profile.opponent}
          maxLength={20}
          value={vs}
          onInput={(e) => setVs((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="button button-empty">
          {t.profile.filter}
        </button>
        {active && (
          <a class="ligungi-history-filters__clear" href={`/@/${name}`}>
            {t.profile.clearFilters}
          </a>
        )}
      </form>
    </div>
  );
};

export const ProfilePage = ({ name }: { name: string }) => {
  const t = useT();
  const { user: me, moderator } = useStore(session);
  const { search } = useLocation();
  const filters = readFilters(search);
  const filterKey = gameFiltersQuery(filters).toString();
  const userPath = `/api/users/${encodeURIComponent(name)}`;
  const { data: profile, error: failed, reload, set } = useLoad(`${name} ${me?.id}`, () => api.get<UserProfile>(userPath));
  const setProfile = (next: UserProfile) => set(() => next);
  // `?bookmarks=1` on one's own profile lists the games they bookmarked instead of the history.
  const showBookmarks = Boolean(me && me.name.toLowerCase() === name.toLowerCase()) && new URLSearchParams(search).get('bookmarks') === '1';
  const bookmarks = useLoad(showBookmarks ? 'bookmarks' : null, () => api.get<BookmarkedGame[]>('/api/bookmarks'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [challenging, setChallenging] = useState(false);
  // In one column the side comes whole before the rest, so the achievements move up beside who the player is.
  const oneColumn = useMediaQuery('(max-width: 979.9px)');
  // What the player has won comes before the long list of games, unless the link that led here asked for some of them.
  // Decided once per profile: filtering must not move the list being filtered.
  const gamesFirst = useMemo(() => filterKey !== '' || /[?&](view|bookmarks|playing)=/.test(search), [name]);
  // On a narrow screen the tabs scroll sideways: the one open is brought into view.
  useEffect(() => {
    const active = document.querySelector<HTMLElement>('#profile-games .ligungi-segmented a.active');
    const tabs = active?.parentElement;
    if (!active || !tabs || tabs.scrollWidth <= tabs.clientWidth) return;
    tabs.scrollLeft += active.getBoundingClientRect().left - tabs.getBoundingClientRect().left - 16;
  }, [search, profile]);

  // What was refused on another player's profile is not about this one.
  useEffect(() => setError(null), [name]);
  useEffect(() => setMoreError(null), [name, filterKey]);

  const gamesUrl = (before?: number) => {
    const params = new URLSearchParams(filterKey);
    if (before) params.set('before', String(before));
    const query = params.toString();
    return `${userPath}/games${query ? `?${query}` : ''}`;
  };

  // The tabs count the games the other filters (mode, color, opponent) leave; without them, the profile's own counts.
  const { result: _result, rated: _rated, ...countFilters } = filters;
  const countsKey = gameFiltersQuery(countFilters).toString();
  const filteredCounts = useLoad(countsKey ? `${name}?${countsKey}` : null, () => api.get<GameCounts>(`${userPath}/counts?${countsKey}`));

  const history = useLoad(`${name}?${filterKey}`, async () => {
    const games = await api.get<GameSummary[]>(gamesUrl());
    return { games, more: games.length === PAGE };
  });
  const games = history.data?.games ?? null;

  if (failed && !profile) {
    return (
      <main class="page-small box box-pad page">
        <h1 class="box__top">{name}</h1>
        <LoadError error={failed} onRetry={reload} />
      </main>
    );
  }
  if (!profile) return <main class="ligungi-page ligungi-profile" />;

  const loadMore = async () => {
    const last = games?.[games.length - 1];
    if (!last) return;
    setMoreError(null);
    try {
      const next = await api.get<GameSummary[]>(gamesUrl(last.createdAt));
      // A second click while the page was on its way must not add it twice.
      history.set((current) => current && (current.games.at(-1) === last ? { games: [...current.games, ...next], more: next.length === PAGE } : current));
    } catch (err) {
      setMoreError((err as Error).message);
    }
  };

  const toggleFollow = async () => {
    setBusy(true);
    try {
      const path = `/api/users/${encodeURIComponent(profile.user.name)}/follow`;
      const result = profile.followed
        ? await api.delete<{ followed: boolean; canFollow: boolean; followers: number }>(path)
        : await api.post<{ followed: boolean; canFollow: boolean; followers: number }>(path);
      setProfile({ ...profile, followed: result.followed, canFollow: result.canFollow, followers: result.followers });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  type BlockResult = { blocked: boolean; followed: boolean; canFollow: boolean; canChallenge: boolean; followers: number };
  /** Blocking asks for a second click; unblocking does not. */
  const toggleBlock = async () => {
    if (!profile.blocked && !confirmBlock) return setConfirmBlock(true);
    setConfirmBlock(false);
    setBusy(true);
    try {
      const path = `/api/users/${encodeURIComponent(profile.user.name)}/block`;
      const result = profile.blocked ? await api.delete<BlockResult>(path) : await api.post<BlockResult>(path);
      setProfile({ ...profile, ...result });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // While the filtered counts load (a slow connection), the tabs show a dash rather than the unfiltered numbers.
  const counts: GameCounts | null = countsKey ? filteredCounts.data : profile.counts;
  const isMe = me?.id === profile.user.id;
  const { result, rated, ...rest } = filters;
  // Games at the board stay on top, as they can be watched now; correspondence games, which may be many, have a tab.
  const live = profile.playing.filter((game) => game.daysPerMove === null);
  const ownColor = (game: GameSummary): Color => (game.players.white.user?.id === profile.user.id ? 'white' : 'black');
  const theirMove = (game: GameSummary) => game.waitingOn.includes(ownColor(game));
  const correspondence = profile.playing
    .filter((game) => game.daysPerMove !== null)
    .sort((a, b) => Number(theirMove(b)) - Number(theirMove(a)) || (a.deadlineIn ?? Infinity) - (b.deadlineIn ?? Infinity));
  const waitingOnThem = correspondence.filter(theirMove).length;
  const showPlaying = correspondence.length > 0 && new URLSearchParams(search).get('playing') === '1';
  const playingHref = `/@/${profile.user.name}?playing=1`;
  const openPlaying = (event: MouseEvent) => {
    event.preventDefault();
    navigate(playingHref);
    requestAnimationFrame(() => document.getElementById('profile-games')?.scrollIntoView({ block: 'start' }));
  };

  const tab = (label: string, count: number | undefined, patch: { result?: ResultFilter; rated?: boolean }) => {
    const activeTab = !showBookmarks && !showPlaying && result === patch.result && rated === patch.rated;
    return (
      <a class={activeTab ? 'active' : ''} href={hrefFor(profile.user.name, { ...rest, ...patch })}>
        {label} <strong>{count ?? '-'}</strong>
      </a>
    );
  };

  const played = MODES.some((mode) => profile.ratings[mode].games > 0);
  const view: 'games' | 'history' = played && new URLSearchParams(search).get('view') === 'history' ? 'history' : 'games';

  const achievements = <ProfileAchievements profile={profile} own={isMe} />;
  const gamesSection = (
    <>
      {played && (
        <nav class="ligungi-card ligungi-profile__tabs" aria-label={t.profile.sectionsLabel}>
          <a href={hrefFor(profile.user.name, filters)} class={view === 'games' ? 'active' : ''} aria-current={view === 'games' ? 'page' : undefined}>
            {t.profile.gamesTitle} <strong>{profile.counts.games}</strong>
          </a>
          <a href={`/@/${profile.user.name}?view=history`} class={view === 'history' ? 'active' : ''} aria-current={view === 'history' ? 'page' : undefined}>
            {t.profile.historyTitle}
          </a>
        </nav>
      )}

      {view === 'history' ? (
        <RatingHistory profile={profile} titleHidden />
      ) : (
        <section class="ligungi-card ligungi-profile__games" id="profile-games">
          <div class="ligungi-profile__games-head">
            <h2 class={played ? 'ligungi-sr-only' : undefined}>{t.profile.gamesTitle}</h2>
            <nav class="ligungi-segmented" aria-label={t.profile.result}>
              {tab(t.profile.tabAll, counts?.games, {})}
              {tab(t.profile.tabRated, counts?.rated, { rated: true })}
              {tab(t.profile.tabWins, counts?.wins, { result: 'win' })}
              {tab(t.profile.tabLosses, counts?.losses, { result: 'loss' })}
              {tab(t.profile.tabDraws, counts?.draws, { result: 'draw' })}
              {correspondence.length > 0 && (
                <a class={showPlaying ? 'active' : ''} href={playingHref} aria-current={showPlaying ? 'page' : undefined}>
                  {t.profile.tabPlaying} <strong>{correspondence.length}</strong>
                </a>
              )}
              {isMe && (
                <a class={showBookmarks ? 'active' : ''} href={`/@/${profile.user.name}?bookmarks=1`}>
                  <span aria-hidden="true">★</span> {t.profile.tabBookmarks} {bookmarks.data && <strong>{bookmarks.data.length}</strong>}
                </a>
              )}
            </nav>
          </div>
          {showPlaying ? (
            <ul class="ligungi-game-list ligungi-profile__playing">
              {correspondence.map((game) => (
                <PlayingRow key={game.id} game={game} userId={profile.user.id} />
              ))}
            </ul>
          ) : showBookmarks ? (
            bookmarks.error && !bookmarks.data ? (
              <LoadError error={bookmarks.error} onRetry={bookmarks.reload} />
            ) : bookmarks.data === null ? (
              <p class="ligungi-notice ligungi-profile__empty">{t.common.loading}</p>
            ) : bookmarks.data.length === 0 ? (
              <p class="ligungi-notice ligungi-profile__empty">{t.profile.noBookmarks}</p>
            ) : (
              <ul class="ligungi-game-list">
                {bookmarks.data.map((bookmark) => (
                  <GameRow key={bookmark.game.id} game={bookmark.game} userId={profile.user.id} note={bookmark.note} />
                ))}
              </ul>
            )
          ) : (
            <>
              <FilterForm name={profile.user.name} filters={filters} />
              {games === null &&
                (history.error ? (
                  <LoadError
                    error={history.error}
                    onRetry={() => {
                      history.reload();
                      filteredCounts.reload();
                    }}
                  />
                ) : (
                  <p class="ligungi-notice ligungi-profile__empty">{t.common.loading}</p>
                ))}
              {games?.length === 0 && <p class="ligungi-notice ligungi-profile__empty">{filterKey ? t.profile.noMatch : t.profile.noGames}</p>}
              {games && games.length > 0 && (
                <ul class="ligungi-game-list">
                  {games.map((game) => (
                    <GameRow key={game.id} game={game} userId={profile.user.id} />
                  ))}
                </ul>
              )}
            </>
          )}
          {!showBookmarks && !showPlaying && history.data?.more && (
            <div class="ligungi-profile__more">
              <button type="button" class="button button-empty" onClick={loadMore}>
                {t.profile.loadMore}
              </button>
              {moreError && (
                <p class="error" role="alert">
                  {moreError}
                </p>
              )}
            </div>
          )}
          <p class="ligungi-profile__games-foot">
            <a class="text" href={`/games?player=${encodeURIComponent(profile.user.name)}`} data-icon={icons.Search}>
              {t.gameSearch.linkFromProfile}
            </a>
          </p>
        </section>
      )}
    </>
  );

  return (
    <main class="ligungi-page ligungi-profile">
      <div class="ligungi-profile__side">
        <section class="ligungi-card ligungi-profile__hero">
          <div class="ligungi-profile__block ligungi-profile__identity">
            <Avatar name={profile.user.name} look={profile.look} size="large" online={profile.online} />
            <h1>
              {profile.user.name} <Flag country={profile.details.country} />
            </h1>
            <PlayerTitle look={profile.look} />
            <ContributorMark areas={profile.contributions} />
            <p class="ligungi-profile__since">
              {profile.details.country && <>{countryName(t, profile.details.country)} · </>}
              <span class={profile.online ? 'ligungi-profile__online' : ''}>{profile.online ? t.common.online : t.common.offline}</span> ·{' '}
              {t.profile.memberSince(formatDate(t, profile.createdAt))}
            </p>
            <p>
              <strong>{profile.followers}</strong> {t.profile.followers(profile.followers)} · <strong>{profile.following}</strong> {t.profile.following}
            </p>
            {!isMe && me && (
              <p>
                <a href={hrefFor(me.name, { vs: profile.user.name })}>{t.profile.vsLink}</a>
              </p>
            )}
          </div>
          <div class="ligungi-profile__block ligungi-profile__actions">
            {!isMe && me && (
              <button
                type="button"
                class="button text ligungi-button-good"
                data-icon={icons.Swords}
                disabled={!profile.canChallenge}
                title={profile.canChallenge ? '' : t.profile.challengeRefused}
                onClick={() => setChallenging(true)}
              >
                {t.profile.challenge}
              </button>
            )}
            {!isMe && me && (
              <button
                type="button"
                class="button button-empty text"
                data-icon={profile.followed ? icons.X : icons.User}
                disabled={busy || (!profile.followed && !profile.canFollow)}
                title={profile.followed || profile.canFollow ? '' : t.profile.followRefused}
                onClick={toggleFollow}
              >
                {profile.followed ? t.profile.unfollow : t.profile.follow}
              </button>
            )}
            {!isMe && !me && (
              <a class="button button-empty text" href="/login" title={t.profile.loginToFollow} data-icon={icons.User}>
                {t.profile.follow}
              </a>
            )}
            {!isMe && me && (
              <button
                type="button"
                class={`button button-empty text${confirmBlock ? ' button-red' : ''}`}
                data-icon={icons.Cancel}
                disabled={busy}
                onClick={() => void toggleBlock()}
                onBlur={() => setConfirmBlock(false)}
              >
                {profile.blocked ? t.profile.unblock : confirmBlock ? t.profile.blockConfirm : t.profile.block}
              </button>
            )}
            {!isMe && me && <ReportButton username={profile.user.name} />}
            {isMe && (
              <a class="button button-empty text" href="/account" data-icon={icons.Pencil}>
                {t.profile.edit}
              </a>
            )}
          </div>
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          {!isMe && profile.blocked && (
            <p class="ligungi-profile__blocked" role="status">
              {t.profile.blockedNotice}
            </p>
          )}
        </section>

        {oneColumn && achievements}

        <ProfileAbout details={profile.details} />

        {!isMe && me && <Crosstable a={me.name} b={profile.user.name} allHref={hrefFor(me.name, { vs: profile.user.name })} />}

        <section class="ligungi-card ligungi-profile__ratings" aria-labelledby="profile-ratings">
          <h2 id="profile-ratings">{t.profile.ratingsLabel}</h2>
          <ul>
            {MODES.map((mode) => (
              <RatingRow key={mode} profile={profile} mode={mode} />
            ))}
          </ul>
        </section>

        <ActivityTimeline name={profile.user.name} />
      </div>

      <div class="ligungi-profile__main">
        {moderator && !isMe && (
          <ModPanel name={profile.user.name} onProfileCleared={() => setProfile({ ...profile, details: { ...profile.details, bio: '', links: {} } })} />
        )}

        {live.map((game) => (
          <section key={game.id} class="ligungi-card ligungi-live-strip">
            <span class="ligungi-live-badge">{t.profile.live}</span>
            <span class="ligungi-live-strip__text">
              {playerName(t, game.players.white)} × {playerName(t, game.players.black)} · {t.modes[game.mode]} · {speedText(t, game)}
            </span>
            <a class="button" href={`/${game.id}`}>
              {t.profile.watch}
            </a>
          </section>
        ))}
        {correspondence.length > 0 && (
          <section class="ligungi-card ligungi-live-strip">
            <span class="ligungi-live-badge is-correspondence">{t.profile.correspondence}</span>
            <span class="ligungi-live-strip__text">
              <strong>{t.profile.inProgress(correspondence.length)}</strong>
              {waitingOnThem > 0 && <> · {isMe ? t.profile.waitingOnYou(waitingOnThem) : t.profile.waitingOn(waitingOnThem, profile.user.name)}</>}
            </span>
            <a class="button button-empty" href={playingHref} onClick={openPlaying}>
              {t.profile.seePlaying}
            </a>
          </section>
        )}

        {gamesFirst && gamesSection}
        {!oneColumn && achievements}
        <ProfileArenas name={profile.user.name} own={isMe} />
        {!gamesFirst && gamesSection}

        <ProfilePuzzles name={profile.user.name} />

        <ProfileScheduled name={profile.user.name} />

        <ProfileStudies name={profile.user.name} />
      </div>
      {challenging && <CreateGame target="friend" to={profile.user.name} onClose={() => setChallenging(false)} />}
    </main>
  );
};
