// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BARS, gradeOf, useLag } from '../core/lag.ts';
import { useT } from '../i18n/index.ts';

/** lila's signal bars. Decoration: the number is always beside them. */
export const Signal = ({ ping }: { readonly ping: number | null }) => {
  const bars = ping === null ? 0 : BARS[gradeOf(ping)];
  return (
    <signal class={`q${bars}`} aria-hidden="true">
      {[1, 2, 3, 4].map((bar) => (
        <i key={bar} class={bar > bars ? 'off' : ''} />
      ))}
    </signal>
  );
};

/** The last line of the account menu, as in lila's: the delay of the connection now, and the way to the page about it. */
export const LagStatus = () => {
  const t = useT();
  const { lag, state } = useLag();
  return (
    <a class="status ligungi-dasher__lag" href="/lag">
      <Signal ping={lag?.ping ?? null} />
      {lag ? (
        <>
          <span class="ping">{t.lag.connectionMs(lag.ping)}</span> <span class="server">{t.lag.serverMs(lag.server)}</span>
        </>
      ) : (
        <span class="ping">{state === 'down' ? t.lag.states.down : t.lag.states.measuring}</span>
      )}
    </a>
  );
};

/** The connection now, at the top of its page: the answer in words, then the two numbers. */
export const LagPanel = () => {
  const t = useT();
  const { lag, state } = useLag();
  return (
    <div class="ligungi-lag">
      <div class="ligungi-lag__now">
        <Signal ping={lag?.ping ?? null} />
        {/* Only the words are announced, when they change: the numbers move every couple of seconds. */}
        <p class="ligungi-lag__state" role="status">
          {t.lag.states[state]}
        </p>
      </div>
      <dl class="ligungi-lag__numbers">
        <div>
          <dt>{t.lag.connection}</dt>
          <dd>{lag ? t.lag.ms(lag.ping) : '...'}</dd>
          <dd class="ligungi-lag__note">{t.lag.connectionNote}</dd>
        </div>
        <div>
          <dt>{t.lag.server}</dt>
          <dd>{lag ? t.lag.ms(lag.server) : '...'}</dd>
          <dd class="ligungi-lag__note">{t.lag.serverNote}</dd>
        </div>
      </dl>
    </div>
  );
};

/**
 * Round trip of the network from each city to São Paulo, the median of a few connections each, rounded to tens.
 * Measured on 2026-12-29 with Globalping, to a public address there: a request to the site itself opens a new
 * connection inside Cloudflare every time, which takes about three times as long as a move over the open one.
 */
const REGIONS = [
  ['saoPaulo', 10],
  ['buenosAires', 30],
  ['newYork', 120],
  ['losAngeles', 180],
  ['london', 200],
  ['tokyo', 280],
  ['lagos', 290],
  ['mumbai', 310],
  ['sydney', 340],
] as const;

export const LagRegions = () => {
  const t = useT();
  return (
    <table class="ligungi-figures ligungi-lag__regions">
      <thead>
        <tr>
          <th scope="col">{t.lag.from}</th>
          <th scope="col">{t.lag.connection}</th>
        </tr>
      </thead>
      <tbody>
        {REGIONS.map(([city, ping]) => (
          <tr key={city}>
            <th scope="row">{t.lag.cities[city]}</th>
            <td>
              <span>{t.lag.ms(ping)}</span>
              <Signal ping={ping} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
