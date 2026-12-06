// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { discordTier, rankOf, shownRank, DISCORD_TIERS } from '../src/index.ts';

const short = (rating: number) => {
  const rank = rankOf(rating);
  return `${rank.level}${rank.kind === 'dan' ? 'd' : 'k'}`;
};

describe('ranks', () => {
  it('gives 1 dan from 1800 and a rank for every 100 points', () => {
    expect(short(1800)).toBe('1d');
    expect(short(1899)).toBe('1d');
    expect(short(1900)).toBe('2d');
    expect(short(2399)).toBe('6d');
    expect(short(1799)).toBe('1k');
    expect(short(1700)).toBe('1k');
    expect(short(1699)).toBe('2k');
  });

  it('starts every player at 3 kyu', () => {
    expect(short(1500)).toBe('3k');
    expect(short(1599)).toBe('3k');
    expect(short(1499)).toBe('4k');
  });

  it('stops at 7 dan and 15 kyu', () => {
    expect(short(2400)).toBe('7d');
    expect(short(3100)).toBe('7d');
    expect(short(400)).toBe('14k');
    expect(short(399)).toBe('15k');
    expect(short(0)).toBe('15k');
  });

  it('rounds the rating as it is shown', () => {
    expect(short(1799.5)).toBe('1d');
    expect(short(1799.4)).toBe('1k');
  });

  it('shows no rank without a rating or while it is provisional', () => {
    expect(shownRank(null, false)).toBeNull();
    expect(shownRank(undefined, undefined)).toBeNull();
    expect(shownRank(1500, true)).toBeNull();
    expect(shownRank(1500, false)).toEqual({ kind: 'kyu', level: 3 });
    expect(shownRank(1500, undefined)).toEqual({ kind: 'kyu', level: 3 });
  });

  it('groups the ranks into the Discord roles', () => {
    expect(DISCORD_TIERS.map((tier) => tier.group)).toEqual(['3 dan and up', '1-2 dan', '1-3 kyu', '4-6 kyu', '7 kyu and below']);
    expect(discordTier(2000)).toBe('general');
    expect(discordTier(1999)).toBe('lieutenantGeneral');
    expect(discordTier(1800)).toBe('lieutenantGeneral');
    expect(discordTier(1799)).toBe('majorGeneral');
    expect(discordTier(1500)).toBe('majorGeneral');
    expect(discordTier(1499)).toBe('samurai');
    expect(discordTier(1200)).toBe('samurai');
    expect(discordTier(1199)).toBe('soldier');
    expect(discordTier(null)).toBeNull();
  });

  it('matches each Discord group to the ranks of its ratings', () => {
    const spans = DISCORD_TIERS.map((tier, index) => {
      const top = index === 0 ? 3000 : DISCORD_TIERS[index - 1]!.min! - 1;
      return `${short(top)} to ${short(tier.min ?? 0)}`;
    });
    expect(spans).toEqual(['7d to 3d', '2d to 1d', '1k to 3k', '4k to 6k', '7k to 15k']);
  });
});
