// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Ring } from './Emblem.tsx';

/** Bronze, silver, gold, then platinum from the fourth year on. */
const METAL: readonly (readonly [string, string])[] = [
  ['#e3a46c', '#8a4f22'],
  ['#eef1f4', '#8b929b'],
  ['#f8d969', '#a97812'],
  ['#e6f0ff', '#557aa6'],
];
/** From this level on the frame is double, with a gem at the top; the exact level is said in words. */
const CROWNED = 5;

/** The Veteran frame: the metal of the level and one mark a year on its lower edge, up to five. */
export const VeteranFrame = ({ level }: { readonly level: number }) => {
  const [face, edge] = METAL[Math.min(level, METAL.length) - 1]!;
  const marks = Math.min(level, CROWNED);
  return (
    <>
      <Ring inset={4.5} color={edge} width={8} />
      <Ring inset={4.5} color={face} width={5} />
      {level >= CROWNED && (
        <>
          <Ring inset={13.5} color={edge} width={5} />
          <Ring inset={13.5} color={face} width={2} />
        </>
      )}
      {Array.from({ length: marks }, (_, i) => {
        const x = 50 + (i - (marks - 1) / 2) * 12;
        return <path key={i} d={`M${x} 91l4.5 4.5-4.5 4.5-4.5-4.5Z`} fill={face} stroke={edge} stroke-width="1.3" />;
      })}
      {level >= CROWNED && (
        <>
          <path d="M50 0.8l6.6 6.6-6.6 6.6-6.6-6.6Z" fill="#7fd0ff" stroke={edge} stroke-width="1.6" />
          <path d="M50 4.4l3 3-3 3-3-3Z" fill="#e9f8ff" />
        </>
      )}
    </>
  );
};

/** One candle a birthday, up to three. */
export const CAKE_CANDLES = 3;

/** From the fourth birthday on, the cake keeps three candles and a seal in its corner says which one it is. */
export const CakeSeal = ({ level }: { readonly level: number }) =>
  level > CAKE_CANDLES ? (
    <>
      <circle cx="80" cy="80" r="15" fill="#fff6e8" stroke="#7a1f33" stroke-width="3" />
      <text x="80" y="86.5" text-anchor="middle" font-size={level > 9 ? 17 : 19} font-weight="800" fill="#7a1f33" font-family="system-ui, sans-serif">
        {level}
      </text>
    </>
  ) : null;
