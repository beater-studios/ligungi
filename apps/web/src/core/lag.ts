// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from 'preact/hooks';
import { online } from './connection.ts';
import { socket, type Lag } from './socket.ts';
import { useStore } from './store.ts';

/** From this on, the delay is said to come from the server. */
const SLOW_SERVER_MS = 100;
/** The site's server is in São Paulo: these leave players from most of the world at "good". */
const LIMITS = [
  [150, 'great'],
  [400, 'good'],
  [700, 'slow'],
] as const;

export type LagGrade = (typeof LIMITS)[number][1] | 'poor';
export type LagState = LagGrade | 'server' | 'measuring' | 'down';

/** Bars of the signal, from 1 to 4; none lit without a measurement. */
export const BARS: Readonly<Record<LagGrade, 1 | 2 | 3 | 4>> = { great: 4, good: 3, slow: 2, poor: 1 };

export const gradeOf = (ping: number): LagGrade => LIMITS.find(([limit]) => ping <= limit)?.[1] ?? 'poor';

const MEASURE_MS = 2000;

/** The delay of the connection, measured again and again while the component that shows it is on the screen. */
export const useLag = (): { readonly lag: Lag | null; readonly state: LagState } => {
  const lag = useStore(socket.lag);
  const status = useStore(socket.status);
  const isOnline = useStore(online);
  useEffect(() => {
    if (status !== 'open') return;
    const measure = () => {
      if (!document.hidden) socket.measure();
    };
    measure();
    const timer = setInterval(measure, MEASURE_MS);
    return () => clearInterval(timer);
  }, [status]);
  // Before the first connection of the page there is nothing lost to get back.
  if (!isOnline || (status !== 'open' && socket.connection > 0)) return { lag: null, state: 'down' };
  if (!lag) return { lag: null, state: 'measuring' };
  return { lag, state: lag.server >= SLOW_SERVER_MS ? 'server' : gradeOf(lag.ping) };
};
