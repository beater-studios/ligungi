// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SWISS_RESULTS, nextSwissStart, type SwissPairing, type SwissSheetEntry, type SwissSummary, type SwissView } from '@ligungi/protocol';
import { useState } from 'preact/hooks';
import { arenaTime, countdown, timeZone } from '../arena/arena.ts';
import { LoadError } from '../components/LoadError.tsx';
import { Ticking } from '../components/Ticking.tsx';
import { api } from '../core/api.ts';
import { serverNow } from '../core/serverClock.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { formatDate, refName, speedText, useT, type Messages } from '../i18n/index.ts';
import { RankTag } from '../players/Rank.tsx';
import { UserName } from '../players/UserName.tsx';
import { boardResult, canceledByOutage, swissNext, swissNumber, useSwiss } from '../swiss/swiss.ts';

const meta = (t: Messages, view: SwissView) =>
  [t.modes[view.mode], speedText(t, { timeControl: view.timeControl, daysPerMove: null }), t.rated, t.swiss.rounds(view.rounds)].join(' · ');

/** The rounds paired so far, the first first. */
const roundNumbers = (view: SwissView): number[] => view.pairings.map((_, i) => i + 1);

/** One round on a player's sheet: its mark, with the result in words for screen readers and a pointer, and the game. */
const SheetCell = ({ entry }: { entry: SwissSheetEntry | undefined }) => {
  const t = useT();
  const s = t.swiss;
  if (!entry) return <td class="num" />;
  const word = s.results[entry.result];
  const label = entry.opponent ? s.resultAgainst(word, refName(t, entry.opponent)) : word;
  const content = (
    <>
      <span aria-hidden="true">{s.marks[entry.result]}</span>
      <span class="ligungi-sr-only">{label}</span>
    </>
  );
  return (
    <td class={`num ligungi-swiss__cell is-${entry.result}`}>
      {entry.game ? (
        <a href={`/${entry.game}`} title={label}>
          {content}
        </a>
      ) : (
        <span title={label}>{content}</span>
      )}
    </td>
  );
};

/** The standings: points, the tiebreaks and each round's result, with a key to the marks. */
const Standings = ({ view, youId }: { view: SwissView; youId: string | null }) => {
  const t = useT();
  const s = t.swiss;
  const a = t.arena;
  const rounds = roundNumbers(view);
  return (
    <section class="ligungi-card ligungi-arena__table ligungi-swiss__table">
      <table>
        <caption>{view.status === 'finished' ? s.finalStandings : s.standings}</caption>
        <thead>
          <tr>
            <th scope="col">{a.rank}</th>
            <th scope="col">{a.player}</th>
            {rounds.map((round) => (
              <th key={round} scope="col" class="num">
                <abbr title={s.roundTitle(round)}>{s.roundShort(round)}</abbr>
              </th>
            ))}
            <th scope="col" class="num">
              {a.points}
            </th>
            <th scope="col" class="num">
              <abbr title={s.buchholz}>{s.buchholzShort}</abbr>
            </th>
            <th scope="col" class="num">
              <abbr title={s.sonnebornBerger}>{s.sonnebornBergerShort}</abbr>
            </th>
            <th scope="col" class="num">
              {s.wins}
            </th>
          </tr>
        </thead>
        <tbody>
          {view.standings.map((standing) => (
            <tr key={standing.user.id} class={`${standing.user.id === youId ? 'is-you' : ''}${standing.withdrawn ? ' is-withdrawn' : ''}`}>
              <td class="rank">{standing.rank}</td>
              <td>
                <span class="ligungi-arena__player">
                  <UserName user={standing.user} />
                  <RankTag rating={standing.rating} provisional={standing.provisional} />
                  <span class="ligungi-arena__rating">
                    {standing.rating}
                    {standing.provisional ? '?' : ''}
                  </span>
                  {standing.withdrawn && <span class="ligungi-arena__note">({s.withdrawnTag})</span>}
                </span>
              </td>
              {rounds.map((round) => (
                <SheetCell key={round} entry={standing.sheet.find((entry) => entry.round === round)} />
              ))}
              <td class="num">
                <strong>{swissNumber(t, standing.points)}</strong>
              </td>
              <td class="num">{swissNumber(t, standing.buchholz)}</td>
              <td class="num">{swissNumber(t, standing.sonnebornBerger)}</td>
              <td class="num">{standing.wins}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rounds.length > 0 && (
        <div class="ligungi-swiss__legend">
          <h2>{s.legendTitle}</h2>
          <ul>
            {SWISS_RESULTS.map((result) => (
              <li key={result}>
                <span class="ligungi-swiss__mark" aria-hidden="true">
                  {s.marks[result]}
                </span>{' '}
                {s.results[result]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

/** One board: the two players (or the bye), the result in words and the game. */
const Board = ({ pairing, youId }: { pairing: SwissPairing; youId: string | null }) => {
  const t = useT();
  const s = t.swiss;
  const result = boardResult(pairing);
  const you = pairing.white.id === youId || pairing.black?.id === youId;
  const names = pairing.black ? s.board(refName(t, pairing.white), refName(t, pairing.black)) : s.byeBoard(refName(t, pairing.white));
  return (
    <li class={`${you ? 'is-you ' : ''}is-${result}`}>
      {pairing.game ? <a href={`/${pairing.game}`}>{names}</a> : <span>{names}</span>}
      <span class="ligungi-swiss__result">{s.boardResult(result)}</span>
    </li>
  );
};

/** Every round's boards, the latest first. */
const Pairings = ({ view, youId }: { view: SwissView; youId: string | null }) => {
  const s = useT().swiss;
  return (
    <section class="ligungi-card ligungi-swiss__pairings">
      <h2>{s.pairingsTitle}</h2>
      {view.pairings.length === 0 ? (
        <p class="ligungi-arena__note">{s.noPairings}</p>
      ) : (
        [...view.pairings]
          .map((boards, i) => ({ boards, round: i + 1 }))
          .reverse()
          .map(({ boards, round }) => (
            <section key={round} class="ligungi-swiss__round">
              <h3>{s.roundTitle(round)}</h3>
              <ol>
                {boards.map((pairing) => (
                  <Board key={pairing.game ?? `bye-${pairing.white.id}`} pairing={pairing} youId={youId} />
                ))}
              </ol>
            </section>
          ))
      )}
    </section>
  );
};

const How = () => {
  const s = useT().swiss;
  return (
    <section class="ligungi-card ligungi-arena__how">
      <h2>{s.howTitle}</h2>
      <ul>
        {s.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
};

const RecentList = ({ recent }: { recent: readonly SwissSummary[] }) => {
  const t = useT();
  if (recent.length === 0) return null;
  return (
    <section class="ligungi-card ligungi-arena__recent">
      <h2>{t.swiss.recentTitle}</h2>
      <ul>
        {recent.map((swiss) => (
          <li key={swiss.id}>
            <a href={`/swiss/${swiss.id}`}>
              <span>{formatDate(t, swiss.startsAt)}</span>
              <span>{swiss.status === 'canceled' ? t.arena.statusCanceled : t.swiss.playersCount(swiss.players)}</span>
              <span>{swiss.winner ? t.arena.winner(refName(t, swiss.winner)) : ''}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

/**
 * The Swiss tournament: before the start, a countdown with the join button and who joined; while it runs, the round
 * being played or the countdown to the next, the viewer's game, the standings and the pairings; once over, the final
 * standings. `/swiss` shows the one running or the next, with the previous ones below.
 */
export const SwissPage = ({ id }: { id?: string }) => {
  const t = useT();
  const s = t.swiss;
  const a = t.arena;
  const { user } = useStore(session);
  const { view, setView, recent, missing, error: failed, reload } = useSwiss(id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Before the data arrives (and in the prerendered page crawlers read), what the Swiss is and how it works.
  if (!view) {
    return (
      <main class="ligungi-page ligungi-arena ligungi-swiss">
        <section class="ligungi-card ligungi-arena__head">
          <div class="ligungi-arena__title">
            <h1>{s.title}</h1>
          </div>
        </section>
        {failed ? (
          <LoadError error={failed} onRetry={reload} />
        ) : (
          <p class="ligungi-notice">{!missing ? t.common.loading : id ? t.errors.swissNotFound : swissNext(t, nextSwissStart(serverNow()))}</p>
        )}
        <How />
        {!id && <RecentList recent={recent} />}
      </main>
    );
  }

  const act = async (action: 'join' | 'withdraw') => {
    setBusy(true);
    setError(null);
    try {
      setView(await api.post<SwissView>(`/api/swiss/${view.id}/${action}`));
      setConfirming(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const you = view.you;
  const youId = user?.id ?? null;
  const over = view.status === 'finished' || view.status === 'canceled';
  const inBreak = view.status === 'started' && view.nextRoundAt !== null;
  const header = (
    <section class="ligungi-card ligungi-arena__head">
      <div class="ligungi-arena__title">
        <div>
          <h1>{over ? s.heading(formatDate(t, view.startsAt)) : s.title}</h1>
          <span class="ligungi-arena__meta">
            {meta(t, view)}
            {view.status === 'finished'
              ? ` · ${a.statusFinished} · ${s.playersCount(view.standings.length)}`
              : view.status === 'canceled'
                ? ` · ${a.statusCanceled}`
                : ''}
          </span>
        </div>
      </div>
      {view.status === 'started' && (
        <div class="ligungi-arena__clock ligungi-swiss__clock">
          {inBreak && view.nextRoundAt !== null ? (
            <>
              <span>{s.nextRoundIn(view.round + 1)}</span>
              <strong>
                <Ticking>{(now) => countdown(view.nextRoundAt! - now)}</Ticking>
              </strong>
            </>
          ) : (
            <>
              <span>{s.roundsLabel}</span>
              <strong>{s.roundOn(view.round, view.rounds)}</strong>
            </>
          )}
        </div>
      )}
    </section>
  );

  if (view.status === 'created') {
    const joinedCount = view.standings.length;
    return (
      <main class="ligungi-page ligungi-arena ligungi-swiss">
        <div class="ligungi-arena__layout">
          <aside class="ligungi-arena__aside">
            <section class="ligungi-card ligungi-arena__info">
              <div class="ligungi-arena__title">
                <div>
                  <h1>{s.title}</h1>
                  <span class="ligungi-arena__meta">{meta(t, view)}</span>
                </div>
              </div>
              <dl>
                <dt>{a.startLabel}</dt>
                <dd>{arenaTime(t, view.startsAt)}</dd>
                <dt>{s.roundsLabel}</dt>
                <dd>{view.rounds}</dd>
              </dl>
              <p class="ligungi-arena__note">{a.timezone(timeZone())}</p>
            </section>
            <How />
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
                    onClick={() => void act(you?.joined ? 'withdraw' : 'join')}
                  >
                    {you?.joined ? s.leave : a.join}
                  </button>
                ) : (
                  <p>{a.loginToJoin}</p>
                )}
                {you?.joined && <span class="ligungi-arena__note">{s.joinedNote}</span>}
              </div>
            </section>
            {error && <p class="error">{error}</p>}
            <section class="ligungi-card ligungi-arena__facts">
              <p>
                <Ticking>{(now) => (now >= view.startsAt ? a.waitingStart(view.minPlayers) : a.minPlayers(view.minPlayers, joinedCount))}</Ticking>
              </p>
            </section>
            <section class="ligungi-card ligungi-arena__joined">
              <h2>{a.playersTitle(joinedCount)}</h2>
              <ul>
                {view.standings.map((standing) => (
                  <li key={standing.user.id} class={standing.user.id === youId ? 'is-you' : ''}>
                    <UserName user={standing.user} />
                    <RankTag rating={standing.rating} provisional={standing.provisional} />
                    <span class="ligungi-arena__rating">
                      {standing.rating}
                      {standing.provisional ? '?' : ''}
                    </span>
                    {standing.user.id === youId && <span class="ligungi-arena__note">{a.you}</span>}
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
    const round = view.pairings[view.round - 1] ?? [];
    const bye = round.some((pairing) => pairing.status === 'bye' && pairing.white.id === youId);
    const playing = Boolean(you?.joined && !you.withdrawn && you.game);
    const bar = !you?.joined
      ? { text: s.closedBar, tone: '' }
      : you.withdrawn
        ? { text: s.withdrawnBar, tone: 'is-away' }
        : you.game
          ? { text: s.playingBar, tone: 'is-playing' }
          : { text: bye ? s.byeBar : s.doneBar, tone: 'is-waiting' };
    return (
      <main class="ligungi-page ligungi-arena ligungi-swiss">
        {header}
        <section class={`ligungi-arena__bar ${bar.tone}`} role="status">
          <span>{confirming ? s.withdrawConfirm : bar.text}</span>
          {playing && !confirming && (
            <a class="button" href={`/${you!.game!}`}>
              {a.goToGame}
            </a>
          )}
          {you?.joined && !you.withdrawn && (
            <span class="ligungi-swiss__actions">
              {confirming ? (
                <>
                  <button type="button" class="button button-red" disabled={busy} onClick={() => void act('withdraw')}>
                    {s.withdrawYes}
                  </button>
                  <button type="button" class="button button-empty" onClick={() => setConfirming(false)}>
                    {s.withdrawNo}
                  </button>
                </>
              ) : (
                <button type="button" class="button button-empty" onClick={() => setConfirming(true)}>
                  {s.withdraw}
                </button>
              )}
            </span>
          )}
        </section>
        {error && <p class="error">{error}</p>}
        <Standings view={view} youId={youId} />
        <Pairings view={view} youId={youId} />
      </main>
    );
  }

  return (
    <main class="ligungi-page ligungi-arena ligungi-arena--over ligungi-swiss">
      {header}
      {view.status === 'canceled' ? (
        <p class="ligungi-card ligungi-arena__canceled">{canceledByOutage(view) ? s.canceledLate : s.canceled(view.minPlayers)}</p>
      ) : (
        <>
          <Standings view={view} youId={youId} />
          <Pairings view={view} youId={youId} />
        </>
      )}
      {failed && <LoadError error={failed} onRetry={reload} />}
      <p class="ligungi-arena__actions">
        {/* On its own page the address stays the same, so the link alone would change nothing. */}
        <a class="button" href="/swiss" onClick={() => !id && reload()}>
          {s.seeNext}
        </a>
      </p>
      {!id && <RecentList recent={recent} />}
    </main>
  );
};
