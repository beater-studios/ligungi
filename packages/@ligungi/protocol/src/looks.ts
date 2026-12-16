// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ErrorCode } from './errors.ts';

/** The symbols of a profile emblem, by group. None is a Gungi piece, so an emblem never looks like one of the game's. */
export const EMBLEM_GROUPS = {
  animals: ['fox', 'tiger', 'owl', 'rabbit', 'cat', 'crane', 'carp', 'turtle', 'butterfly', 'dragonfly'],
  nature: ['wave', 'moon', 'mountain', 'bamboo', 'pine', 'blossom', 'ginkgo', 'snow'],
  masks: ['kitsune', 'oni', 'tengu', 'noh'],
  objects: ['fan', 'lantern', 'bell', 'umbrella', 'kettle', 'daruma'],
  rewards: ['beetle', 'flame', 'dragon', 'phoenix'],
} as const;
export type EmblemGroup = keyof typeof EMBLEM_GROUPS;
export type EmblemSymbol = (typeof EMBLEM_GROUPS)[EmblemGroup][number];

export const EMBLEM_SYMBOLS: readonly EmblemSymbol[] = Object.values(EMBLEM_GROUPS).flat();
export const EMBLEM_COLORS = ['indigo', 'carmine', 'moss', 'plum', 'charcoal', 'teal', 'sand', 'rose', 'sky', 'saffron', 'gold', 'night'] as const;
export const EMBLEM_PATTERNS = ['plain', 'waves', 'stars', 'scales', 'checks', 'rings'] as const;
export const EMBLEM_FRAMES = ['plain', 'double', 'braided', 'bronze', 'silver', 'gold'] as const;

export interface Emblem {
  readonly symbol: EmblemSymbol;
  readonly color: (typeof EMBLEM_COLORS)[number];
  readonly pattern: (typeof EMBLEM_PATTERNS)[number];
  readonly frame: (typeof EMBLEM_FRAMES)[number];
}
export type EmblemPart = keyof Emblem;

export const EMBLEM_PARTS: { readonly [P in EmblemPart]: readonly Emblem[P][] } = {
  symbol: EMBLEM_SYMBOLS,
  color: EMBLEM_COLORS,
  pattern: EMBLEM_PATTERNS,
  frame: EMBLEM_FRAMES,
};

/** Every achievement, in the order they are listed. Each one also gives a title, named after it. */
export const ACHIEVEMENTS = [
  'arenaChampion',
  'arenaSecond',
  'arenaThird',
  'seasonChampion',
  'unstoppable',
  'dragon',
  'giantSlayer',
  'traitor',
  'shadow',
  'steady',
] as const;
export type AchievementId = (typeof ACHIEVEMENTS)[number];

/** `giantSlayer`: how far above the winner the loser's rating has to be, both established. */
export const GIANT_RATING_GAP = 200;
/** `unstoppable`: wins in a row in one Arena. */
export const UNSTOPPABLE_WINS = 5;

/** The emblem parts each achievement unlocks. The gold color is the exception: it belongs to the champion of the latest Arena only. */
export const UNLOCKS: Readonly<Record<AchievementId, Partial<Emblem>>> = {
  arenaChampion: { frame: 'gold', color: 'gold' },
  arenaSecond: { frame: 'silver' },
  arenaThird: { frame: 'bronze' },
  seasonChampion: { symbol: 'phoenix' },
  unstoppable: { symbol: 'flame' },
  dragon: { symbol: 'dragon' },
  giantSlayer: { symbol: 'beetle' },
  traitor: { frame: 'braided' },
  shadow: { color: 'night' },
  steady: { frame: 'double' },
};

/** The achievement an emblem part comes from, `null` for the ones open to everyone. */
export const unlockedBy = <P extends EmblemPart>(part: P, value: Emblem[P]): AchievementId | null =>
  ACHIEVEMENTS.find((id) => UNLOCKS[id][part] === value) ?? null;

/** Whether a player with these achievements may wear the part; `champion`: they won the latest Arena. */
export const mayWear = <P extends EmblemPart>(part: P, value: Emblem[P], earned: ReadonlySet<AchievementId>, champion: boolean): boolean => {
  const needed = unlockedBy(part, value);
  return needed === null || (part === 'color' && value === 'gold' ? champion : earned.has(needed));
};

/** The emblem of a player who has not chosen one: always the same for the same name, with parts open to everyone. */
export const defaultEmblem = (name: string): Emblem => {
  let hash = 2166136261;
  for (const char of name.toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  let rest = (hash ^ (hash >>> 13)) >>> 0;
  const pick = <P extends EmblemPart>(part: P): Emblem[P] => {
    const open = EMBLEM_PARTS[part].filter((value) => unlockedBy(part, value) === null);
    const value = open[rest % open.length]!;
    rest = Math.floor(rest / open.length);
    return value;
  };
  return { symbol: pick('symbol'), color: pick('color'), pattern: pick('pattern'), frame: 'plain' };
};

/** Validates an emblem; whether the player may wear each part is checked apart. */
export const parseEmblem = (input: unknown): Emblem | ErrorCode => {
  if (typeof input !== 'object' || input === null) return 'invalidEmblem';
  const value = input as Record<string, unknown>;
  const read = <P extends EmblemPart>(part: P): Emblem[P] | undefined => EMBLEM_PARTS[part].find((option) => option === value[part]);
  const [symbol, color, pattern, frame] = [read('symbol'), read('color'), read('pattern'), read('frame')];
  return symbol && color && pattern && frame ? { symbol, color, pattern, frame } : 'invalidEmblem';
};

/** How a player shows beside their name. */
export interface PlayerLook {
  /** `null` until they choose one: the page draws the one their name gives (`defaultEmblem`). */
  readonly emblem: Emblem | null;
  /** The achievement whose title they show. */
  readonly title: AchievementId | null;
}

export interface AchievementView {
  readonly id: AchievementId;
  readonly at: number;
  /** The game it was earned in, when it was one. */
  readonly game: string | null;
}

/** `GET /api/achievements`: how many players have each one, and the viewer's own (`null` without an account). */
export interface AchievementsView {
  readonly players: Readonly<Record<AchievementId, number>>;
  readonly yours: readonly AchievementView[] | null;
}

/** `GET /api/account/look`: the player's look and what they may choose from. */
export interface AccountLook extends PlayerLook {
  readonly achievements: readonly AchievementView[];
  /** They won the latest Arena, so the gold color is theirs until the next one. */
  readonly champion: boolean;
}
