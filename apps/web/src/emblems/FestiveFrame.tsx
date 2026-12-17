// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Emblem } from '@ligungi/protocol';
import { Ring } from './Emblem.tsx';

const FESTIVE = ['frosted', 'lights', 'wreath', 'candy', 'shimenawa'] as const;
type Festive = (typeof FESTIVE)[number];

export const isFestive = (frame: Emblem['frame']): frame is Festive => (FESTIVE as readonly string[]).includes(frame);

/** `count` points at equal distances along the emblem's rounded edge, `inset` from it. */
const along = (count: number, inset: number): ReadonlyArray<readonly [number, number]> => {
  const radius = 22 - inset;
  const side = 100 - 2 * inset - 2 * radius;
  const arc = (Math.PI * radius) / 2;
  const round = (value: number) => Math.round(value * 10) / 10;
  return Array.from({ length: count }, (_, i) => {
    const distance = (i / count) * 4 * (side + arc);
    const corner = Math.floor(distance / (side + arc));
    const left = distance - corner * (side + arc);
    const angle = Math.max(0, left - side) / radius;
    let [x, y] =
      left < side ? [inset + radius + left - 50, inset - 50] : [50 - inset - radius + Math.sin(angle) * radius, inset + radius - 50 - Math.cos(angle) * radius];
    for (let turn = 0; turn < corner; turn++) [x, y] = [-y, x];
    return [round(x + 50), round(y + 50)] as const;
  });
};

const BULBS = along(20, 5);
const LEAVES = along(34, 5);
const DRIFTS = along(26, 8.5);
const LIGHTS = ['#ff5a4f', '#ffd257', '#57c26a', '#5aa9ff'] as const;

/** The frames of the holidays, in their own colors whatever the emblem's. */
export const FestiveFrame = ({ frame }: { readonly frame: Festive }) => {
  if (frame === 'candy')
    return (
      <>
        <Ring inset={4} color="#fff" width={8} />
        <Ring inset={4} color="#d33a32" width={8} dashes="7 7" />
      </>
    );
  if (frame === 'lights')
    return (
      <>
        <Ring inset={5} color="#2f5d3a" width={2.2} />
        {BULBS.map(([x, y], i) => (
          <g key={i} fill={LIGHTS[i % LIGHTS.length]}>
            <circle cx={x} cy={y} r="6" opacity=".3" />
            <circle cx={x} cy={y} r="3.6" />
          </g>
        ))}
      </>
    );
  if (frame === 'wreath')
    return (
      <>
        <Ring inset={5} color="#1e5a31" width={7} />
        {LEAVES.map(([x, y], i) => (
          <g key={i}>
            <ellipse cx={x} cy={y} rx="5.6" ry="2.8" fill={i % 2 ? '#3a9155' : '#2f7d46'} transform={`rotate(${i * 47} ${x} ${y})`} />
            {i % 5 === 2 && <circle cx={x} cy={y} r="2.7" fill="#e0483f" />}
          </g>
        ))}
        <g fill="#d33a32" stroke="#8e1d14" stroke-width=".8">
          <path d="M50 94L34 86V101ZM50 94L66 86V101Z" />
          <circle cx="50" cy="94" r="4" />
        </g>
      </>
    );
  if (frame === 'shimenawa')
    return (
      <>
        <Ring inset={5} color="#9c7632" width={9} />
        <Ring inset={5} color="#e0bf78" width={7.5} dashes="4 3.4" />
        {[26, 50, 74].map((x) => (
          <path key={x} d={`M${x - 2} 9h6v6l-6 1zM${x - 7} 15h6v6l-6 1zM${x - 2} 20h6v6l-6 1z`} fill="#fff" stroke="#bdb6a8" stroke-width=".6" />
        ))}
      </>
    );
  return (
    <>
      <Ring inset={4} color="#eef6fc" width={8} />
      {DRIFTS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={2 + (i % 3)} fill="#eef6fc" />
      ))}
      <Ring inset={1.2} color="#b9d3e6" width={1.4} />
    </>
  );
};
