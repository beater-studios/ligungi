// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Ranks on the community Discord server for players who link their account: one role per player, named after a piece
 * (Gungi's pieces are military ranks), from their best established rating across the modes. Each role covers a group
 * of the site's kyu and dan ranks (ranks.ts), named in its role. A provisional rating gives no rank, only the Verified
 * player role of Discord's Linked Roles. Highest first.
 */
export const DISCORD_TIERS = [
  { id: 'general', kanji: '大', name: 'General', group: '3 dan and up', min: 2000 },
  { id: 'lieutenantGeneral', kanji: '中', name: 'Lieutenant General', group: '1-2 dan', min: 1800 },
  { id: 'majorGeneral', kanji: '小', name: 'Major General', group: '1-3 kyu', min: 1500 },
  { id: 'samurai', kanji: '侍', name: 'Samurai', group: '4-6 kyu', min: 1200 },
  { id: 'soldier', kanji: '兵', name: 'Soldier', group: '7 kyu and below', min: null },
] as const satisfies ReadonlyArray<{ readonly id: string; readonly kanji: string; readonly name: string; readonly group: string; readonly min: number | null }>;

export type DiscordTier = (typeof DISCORD_TIERS)[number]['id'];

/** The role's name on the Discord server, as created there: "大 General (3 dan and up)". */
export const discordRoleName = (tier: (typeof DISCORD_TIERS)[number]): string => `${tier.kanji} ${tier.name} (${tier.group})`;

/** The Linked Roles role on the Discord server, for linked players whose ratings are all still provisional. */
export const DISCORD_VERIFIED_ROLE = 'Verified player';

/** The rank for a best established rating, or null while every rating of the player is provisional. */
export const discordTier = (rating: number | null): DiscordTier | null => {
  if (rating === null) return null;
  return DISCORD_TIERS.find((tier) => tier.min === null || Math.round(rating) >= tier.min)!.id;
};

/** What the account page shows about the Discord link. */
export interface DiscordLinkView {
  /** The site runs with the Discord settings; without them there is nothing to link. */
  readonly enabled: boolean;
  /** The bot posts games in the server's matchmaking channel ("Post on Discord" in Create a game). */
  readonly matchmaking: boolean;
  readonly link: {
    readonly discordName: string;
    readonly tier: DiscordTier | null;
    /** The player left the Discord server: nothing is sent until they come back and check again. */
    readonly paused: boolean;
    /** Discord stopped signing the player in (a new password, the other devices signed out), and linking again brings it back. */
    readonly relink: boolean;
    readonly linkedAt: number;
  } | null;
}

/** Results of the Discord sign-in, sent back to the account page as `?discord=<result>`. */
export const DISCORD_LINK_RESULTS = ['linked', 'denied', 'failed', 'taken', 'disabled'] as const;
export type DiscordLinkResult = (typeof DISCORD_LINK_RESULTS)[number];
