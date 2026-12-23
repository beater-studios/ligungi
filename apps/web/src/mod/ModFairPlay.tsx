// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  FAIR_PLAY_DAYS,
  FAIR_PLAY_GAMES,
  KOMUGI_TRIES_DAYS,
  PAGE_SIGNAL_MARKS,
  type ModFairPlay as ModFairPlayView,
  type ModGameSignals,
  type ModKomugiTry,
} from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { formatDate, listText, useT, type Messages } from '../i18n/index.ts';
import { ModKomugiReport } from './ModKomugiReport.tsx';

type Words = Messages['mod']['fairPlay'];

const seconds = (t: Messages, ms: number): string => new Intl.NumberFormat(t.locale, { maximumFractionDigits: 1 }).format(ms / 1000);
const decimal = (t: Messages, value: number): string => new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(value);
const percent = (t: Messages, value: number): string => new Intl.NumberFormat(t.locale, { style: 'percent' }).format(value);
const minutes = (ms: number): string => {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** The move rhythm the server measured: the hint in words, then its numbers. */
const Rhythm = ({ game, t, f }: { game: ModGameSignals; t: Messages; f: Words }) => {
  const { rhythm } = game;
  if (!rhythm || rhythm.moves === 0) return <>{f.notMeasured}</>;
  const hint = rhythm.regular === true ? f.regular : rhythm.regular === false ? f.varied : f.fewMoves;
  const numbers =
    rhythm.measured === 0
      ? [f.measured(0, rhythm.moves)]
      : [
          f.median(seconds(t, rhythm.medianMs)),
          f.variation(decimal(t, rhythm.variation)),
          f.band(percent(t, rhythm.band)),
          rhythm.correlation === null ? f.correlationNone : f.correlation(decimal(t, rhythm.correlation)),
          f.measured(rhythm.measured, rhythm.moves),
        ];
  return (
    <>
      {rhythm.regular ? <strong class="ligungi-mod-fairplay__mark">{hint}</strong> : <span>{hint}</span>}
      <small>{numbers.join(' · ')}</small>
    </>
  );
};

/** What the page reported during the player's own turns, each unusual number said in words. */
const Page = ({ game, t, f }: { game: ModGameSignals; t: Messages; f: Words }) => {
  if (game.exempt.length > 0) {
    const reasons = game.exempt.map((reason) => (reason === 'screenReader' ? f.exemptScreenReader : f.exemptTyped));
    return <>{f.exempt(listText(t, reasons))}</>;
  }
  const parts: Array<{ text: string; unusual: boolean }> = [];
  if (game.leaves > 0) parts.push({ text: f.leaves(game.leaves), unusual: game.leaves >= PAGE_SIGNAL_MARKS.leaves });
  if (game.awayMs > 0) parts.push({ text: f.away(minutes(game.awayMs)), unusual: game.awayMs >= PAGE_SIGNAL_MARKS.awayMs });
  if (game.untrusted > 0) parts.push({ text: f.untrusted(game.untrusted), unusual: game.untrusted >= PAGE_SIGNAL_MARKS.untrusted });
  if (parts.length === 0) return <>{f.nothing}</>;
  return (
    <ul class="ligungi-mod-fairplay__page">
      {parts.map(({ text, unusual }) => (
        <li key={text}>{unusual ? <strong class="ligungi-mod-fairplay__mark">{f.unusual(text)}</strong> : text}</li>
      ))}
    </ul>
  );
};

const Try = ({ entry, t, f }: { entry: ModKomugiTry; t: Messages; f: Words }) => {
  const when = new Date(entry.at).toLocaleString(t.locale, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const { kind, id } = entry.tournament;
  return (
    <li>
      <span class="ligungi-mod-log__head">
        <a href={`/${kind}/${id}`}>{kind === 'arena' ? t.nav.arena : t.nav.swiss}</a> · {when}
      </span>
      <span class="ligungi-mod-log__details">{entry.match === 'account' ? f.tryAccount : entry.user ? f.tryNetworkAs(entry.user.name) : f.tryNetwork}</span>
      <small>{entry.browser ?? f.unknownBrowser}</small>
    </li>
  );
};

/**
 * The fair play signals of a player for the moderators: the move rhythm the server measured in their latest rated live
 * games, what their page reported during their turns, tries to load Komugi while the engines rested for a tournament,
 * and the comparison of their moves with Komugi's, run in the moderator's browser. Hints, never proof.
 */
export const ModFairPlay = ({ name }: { name: string }) => {
  const t = useT();
  const f = t.mod.fairPlay;
  const [view, setView] = useState<ModFairPlayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setView(null);
    setError(null);
    api
      .get<ModFairPlayView>(`/api/mod/users/${encodeURIComponent(name)}/fair-play`)
      .then(setView)
      .catch((err: Error) => setError(err.message));
  }, [name]);

  return (
    <section class="ligungi-mod-fairplay" aria-labelledby="mod-fairplay-title">
      <h3 id="mod-fairplay-title">{f.title}</h3>
      <p class="ligungi-notice">{f.intro}</p>
      {error && <p class="error">{error}</p>}
      {view && (
        <>
          <h4>{f.gamesTitle}</h4>
          <p class="ligungi-mod-fairplay__help">{f.gamesHelp(FAIR_PLAY_GAMES, FAIR_PLAY_DAYS)}</p>
          {view.games.length === 0 ? (
            <p>{f.gamesNone}</p>
          ) : (
            <div class="ligungi-mod-fairplay__scroll">
              <table class="slist ligungi-mod-fairplay__games">
                <caption class="ligungi-sr-only">{f.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{f.game}</th>
                    <th scope="col">{f.rhythm}</th>
                    <th scope="col">{f.page}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.games.map((game) => (
                    <tr key={game.id}>
                      <td>
                        <a href={`/${game.id}`}>{formatDate(t, game.endedAt)}</a>
                        <small>{f.against(game.opponent)}</small>
                      </td>
                      <td>
                        <Rhythm game={game} t={t} f={f} />
                      </td>
                      <td>
                        <Page game={game} t={t} f={f} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h4>{f.triesTitle}</h4>
          <p class="ligungi-mod-fairplay__help">{f.triesHelp(KOMUGI_TRIES_DAYS)}</p>
          {!view.networks && <p class="ligungi-notice">{f.triesNoNetworks}</p>}
          {view.tries.length === 0 ? (
            <p>{f.triesNone}</p>
          ) : (
            <ol class="ligungi-mod-log">
              {view.tries.map((entry) => (
                <Try key={`${entry.at}-${entry.tournament.id}-${entry.user?.id ?? ''}`} entry={entry} t={t} f={f} />
              ))}
            </ol>
          )}
          <h4>{f.komugiTitle}</h4>
          <ModKomugiReport name={name} games={view.games} />
        </>
      )}
    </section>
  );
};
