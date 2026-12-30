// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { defaultEmblem, parseEmblem, type Emblem as EmblemParts, type EmblemLevels, type PlayerLook } from '@ligungi/protocol';
import { useId } from 'preact/hooks';
import { cake, COLORS, DRAWINGS, METALS, paperCranes, PATTERNS } from './drawings.ts';
import { FestiveFrame, isFestive } from './FestiveFrame.tsx';
import { CAKE_CANDLES, CakeSeal, VeteranFrame } from './MilestoneArt.tsx';

/** Below this size a background pattern is only noise. */
const PATTERN_FROM = 32;

export const Ring = ({ inset, color, width, dashes, opacity }: { inset: number; color: string; width: number; dashes?: string; opacity?: number }) => (
  <rect
    x={inset}
    y={inset}
    width={100 - 2 * inset}
    height={100 - 2 * inset}
    rx={22 - inset}
    fill="none"
    stroke={color}
    stroke-width={width}
    stroke-dasharray={dashes}
    opacity={opacity}
  />
);

const Frame = ({ frame, ground, symbol, levels }: { frame: EmblemParts['frame']; ground: string; symbol: string; levels: EmblemLevels | undefined }) => {
  // A thin line keeps the emblem apart from a page of the same tone.
  if (frame === 'plain') return <Ring inset={0.75} color={symbol} width={1.5} opacity={0.28} />;
  if (frame === 'double')
    return (
      <>
        <Ring inset={2} color={symbol} width={3} />
        <Ring inset={6.5} color={symbol} width={1.5} />
      </>
    );
  if (frame === 'braided')
    return (
      <>
        <Ring inset={3.5} color={ground} width={7} />
        <Ring inset={3.5} color={symbol} width={5} dashes="7 4" />
      </>
    );
  if (isFestive(frame)) return <FestiveFrame frame={frame} />;
  if (frame === 'veteran') return <VeteranFrame level={levels?.veteran ?? 1} />;
  const [face, edge] = METALS[frame];
  return (
    <>
      <Ring inset={3.5} color={edge} width={7} />
      <Ring inset={3} color={face} width={3.5} />
    </>
  );
};

/** The symbol, as many times as its level says for the ones that show it. */
const drawingOf = (symbol: EmblemParts['symbol'], levels: EmblemLevels | undefined): string => {
  if (symbol === 'cake') return cake(Math.min(levels?.ligungiBirthday ?? 1, CAKE_CANDLES));
  if (symbol === 'paperCrane') return paperCranes(levels?.dayByDay ?? 1);
  return DRAWINGS[symbol];
};

/** An emblem as a picture. Decoration: the player's name is always beside it. */
/** `levels`: the ones the player reached, for the parts that show them. */
export const EmblemPicture = ({
  emblem,
  size,
  levels,
}: {
  readonly emblem: EmblemParts;
  readonly size: number;
  readonly levels?: EmblemLevels | undefined;
}) => {
  const id = useId();
  const { ground, symbol, shine } = COLORS[emblem.color];
  const pattern = size >= PATTERN_FROM ? PATTERNS[emblem.pattern] : null;
  return (
    <svg class="ligungi-emblem" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ color: symbol, '--emblem-ground': ground }}>
      <defs>
        {pattern && (
          <pattern
            id={`${id}-pattern`}
            width={pattern.width}
            height={pattern.height}
            patternUnits="userSpaceOnUse"
            dangerouslySetInnerHTML={{ __html: pattern.tile }}
          />
        )}
        {shine && (
          <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color={shine[0]} />
            <stop offset="0.38" stop-color={ground} />
            <stop offset="0.66" stop-color={ground} />
            <stop offset="1" stop-color={shine[1]} />
          </linearGradient>
        )}
      </defs>
      <rect width="100" height="100" rx="22" fill={shine ? `url(#${id}-shine)` : ground} />
      {pattern && <rect width="100" height="100" rx="22" fill={`url(#${id}-pattern)`} />}
      <g
        transform={`translate(50 50) scale(${emblem.frame === 'plain' ? 0.82 : 0.72}) translate(-50 -50)`}
        dangerouslySetInnerHTML={{ __html: drawingOf(emblem.symbol, levels) }}
      />
      <Frame frame={emblem.frame} ground={ground} symbol={symbol} levels={levels} />
      {emblem.symbol === 'cake' && <CakeSeal level={levels?.ligungiBirthday ?? 1} />}
    </svg>
  );
};

/** A page left open since before a new version does not have the drawings of the parts that came with it. */
const known = (emblem: EmblemParts | null): EmblemParts | null => {
  const parsed = parseEmblem(emblem);
  return typeof parsed === 'string' ? null : parsed;
};

/** A player's emblem: the one they chose, or the one their name gives. */
export const PlayerEmblem = ({ name, look, size }: { readonly name: string; readonly look: PlayerLook; readonly size: number }) => (
  <EmblemPicture emblem={known(look.emblem) ?? defaultEmblem(name)} size={size} levels={look.levels} />
);
