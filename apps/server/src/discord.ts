// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DISCORD_TIERS, discordTier, type DiscordLinkResult, type DiscordLinkView, type DiscordTier } from '@ligungi/protocol';
import type { DiscordConfig } from './config.ts';
import { transaction, type Db } from './db.ts';
import { DiscordCleanups, type Cleanup, type LinkStep } from './discord-cleanups.ts';
import { randomId } from './ids.ts';
import { seal, unseal } from './seal.ts';
import type { Users } from './users.ts';

const API = 'https://discord.com/api/v10';
const AUTHORIZE = 'https://discord.com/oauth2/authorize';
const SCOPES = 'identify role_connections.write';
const PLATFORM = 'ligungi';
const STATE_TTL_MS = 10 * 60_000;
/** A token this close to expiring is renewed before use. */
const REFRESH_MARGIN_MS = 60_000;
/** How long the members of a call are taken from the last answer, and how long they stand in for one Discord did not give. */
const INSTANCE_FRESH_MS = 30_000;
const INSTANCE_KEPT_MS = 10 * 60_000;
/** A player missing from the last answer is looked for again after this long. */
const INSTANCE_RECHECK_MS = 3_000;
/** Discord's error code when the user is not a member of the server. */
const UNKNOWN_MEMBER = 10007;

/**
 * The fields of the Linked Roles connection, registered once with `node src/cli.ts discord metadata`. Types: 2 is
 * "at least" for a number, 5 is "at least this many days ago" for a date.
 */
export const DISCORD_METADATA = [
  { key: 'rating', name: 'Rating', description: 'Best established rating on ligungi, across the modes', type: 2 },
  { key: 'rated_games', name: 'Rated games', description: 'Rated games played on ligungi', type: 2 },
  { key: 'member_since', name: 'Days on ligungi', description: 'Days since the ligungi account was created', type: 5 },
] as const;

interface LinkRow {
  user_id: string;
  discord_id: string;
  discord_name: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  tier: string | null;
  metadata: string | null;
  paused: number;
  linked_at: number;
  /** 0 once the account's password changed or its other devices were signed out: Discord no longer signs it in. */
  sign_in: number;
}

interface Tokens {
  readonly access_token: string;
  readonly refresh_token: string;
  readonly expires_in: number;
}

class DiscordError extends Error {
  readonly status: number;
  readonly code: number | null;
  constructor(status: number, code: number | null) {
    super(`Discord answered ${status}${code === null ? '' : ` (code ${code})`}`);
    this.status = status;
    this.code = code;
  }
}

const unknownMember = (error: unknown): boolean => error instanceof DiscordError && error.status === 404 && error.code === UNKNOWN_MEMBER;

/** An answer that will not change by asking again: the token or the grant is no longer good. */
const grantGone = (error: unknown): boolean => error instanceof DiscordError && (error.status === 400 || error.status === 401);

/** A refusal no later try would change, unlike too many requests or a failure of Discord's own. */
const refusedForGood = (error: unknown): boolean => error instanceof DiscordError && error.status >= 400 && error.status < 500 && error.status !== 429;

const logFailure = (what: string, error: unknown): void => {
  console.warn(`discord: ${what} failed: ${error instanceof Error ? error.message : String(error)}`);
};

/**
 * The link between a ligungi account and a Discord account: the OAuth sign-in, the Linked Roles connection (the
 * Verified player role and the connection on the Discord profile) and the rank role the bot gives from the rating.
 * Discord is only called when something changed, after the game is saved; a failure is logged and the next rated
 * game tries again. A player who left the Discord server is paused until they check again from their account.
 */
export interface DiscordLinksOptions {
  /** The app's settings; null runs the site without Discord. */
  readonly config: DiscordConfig | null;
  /** Calls Discord's API; tests pass a fake. */
  readonly fetch: typeof fetch;
  readonly now: () => number;
}

/**
 * A page the Discord sign-in can return to instead of the account page: the Create a game dialog (`create`), or the home
 * page, where a quick game waits (`home`).
 */
export type DiscordLinkBack = 'create' | 'home';

export class DiscordLinks {
  readonly #db: Db;
  readonly #users: Users;
  readonly #config: DiscordConfig | null;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #states = new Map<string, { readonly userId: string; readonly expiresAt: number; readonly back: DiscordLinkBack | null }>();
  /** One sync per player at a time, so two games ending together never race on the same roles. */
  readonly #running = new Map<string, Promise<void>>();
  /** Clean-ups left running after a request answered (a deleted account, a replaced Discord account). */
  readonly #background = new Set<Promise<void>>();
  readonly #cleanups: DiscordCleanups;
  /** Who was in each call when Discord last answered, and the questions under way. */
  readonly #instances = new Map<string, { readonly users: ReadonlySet<string>; readonly at: number }>();
  readonly #asking = new Map<string, Promise<ReadonlySet<string> | null>>();

  constructor(db: Db, users: Users, options: DiscordLinksOptions) {
    this.#db = db;
    this.#users = users;
    this.#config = options.config;
    this.#fetch = options.fetch;
    this.#now = options.now;
    this.#cleanups = new DiscordCleanups(db, options.now, (cleanup, save) => this.#clean(cleanup, save));
  }

  /** The application id, which is also the Activity's address (`<id>.discordsays.com`); null when not configured. */
  get clientId(): string | null {
    return this.#config?.clientId ?? null;
  }

  /**
   * Inside the Activity: who the player is on Discord and the ligungi account linked to them, from the code the
   * Embedded App SDK got. The access token goes back to the Activity, which needs it to authenticate the SDK.
   */
  async activitySignIn(code: string): Promise<{ discordId: string; userId: string | null; allowed: boolean; accessToken: string } | null> {
    try {
      const tokens = await this.#token({ grant_type: 'authorization_code', code });
      const me = (await this.#call('GET', '/users/@me', { bearer: tokens.access_token })) as { id: string };
      const owner = this.#db.prepare('select user_id, sign_in from discord_links where discord_id = ?').get(me.id) as
        Pick<LinkRow, 'user_id' | 'sign_in'> | undefined;
      return { discordId: me.id, userId: owner?.user_id ?? null, allowed: owner?.sign_in === 1, accessToken: tokens.access_token };
    } catch (error) {
      logFailure('activity sign-in', error);
      return null;
    }
  }

  /** Stops the linked Discord account from signing the player in, until they link again. The link and its rank stay. */
  stopSignIn(userId: string): void {
    this.#db.prepare('update discord_links set sign_in = 0 where user_id = ?').run(userId);
  }

  /**
   * Whether a Discord user is in the call of an Activity instance. Without a bot nobody can tell, and everyone is taken
   * as in it; `unknown` is Discord not answering, with no recent answer to go by.
   */
  async inInstance(instanceId: string, discordId: string): Promise<'in' | 'out' | 'unknown'> {
    if (!this.#required().bot) return 'in';
    const known = this.#instances.get(instanceId);
    const age = known ? this.#now() - known.at : Number.POSITIVE_INFINITY;
    if (known?.users.has(discordId) && age < INSTANCE_FRESH_MS) return 'in';
    if (known && age < INSTANCE_RECHECK_MS) return 'out';
    let asking = this.#asking.get(instanceId);
    if (!asking) {
      asking = this.#instanceUsers(instanceId).finally(() => this.#asking.delete(instanceId));
      this.#asking.set(instanceId, asking);
    }
    const users = await asking;
    if (users) return users.has(discordId) ? 'in' : 'out';
    return known?.users.has(discordId) && age < INSTANCE_KEPT_MS ? 'in' : 'unknown';
  }

  /** The Discord users in an Activity instance (none once it ended), or null when Discord did not answer. */
  async #instanceUsers(instanceId: string): Promise<ReadonlySet<string> | null> {
    const config = this.#required();
    let users: ReadonlySet<string>;
    try {
      const path = `/applications/${config.clientId}/activity-instances/${encodeURIComponent(instanceId)}`;
      const data = (await this.#call('GET', path, { bot: config.bot!.token })) as { users?: unknown };
      users = new Set(Array.isArray(data.users) ? data.users.filter((id): id is string => typeof id === 'string') : []);
    } catch (error) {
      if (!(error instanceof DiscordError && error.status === 404)) {
        logFailure('activity instance', error);
        return null;
      }
      users = new Set();
    }
    const now = this.#now();
    for (const [id, entry] of this.#instances) if (now - entry.at >= INSTANCE_KEPT_MS) this.#instances.delete(id);
    this.#instances.set(instanceId, { users, at: now });
    return users;
  }

  get enabled(): boolean {
    return this.#config !== null;
  }

  /** The site's own address, from where Discord sends players back; for links in what the bot posts. */
  get siteOrigin(): string | null {
    return this.#config ? new URL(this.#config.redirectUri).origin : null;
  }

  /**
   * Posts a message for the moderators in the reports channel, when one is set. Nothing in it can mention anyone
   * (`allowed_mentions` empty) and links show no preview (flag 4), since part of the text is what a player wrote.
   */
  async notifyModerators(content: string): Promise<void> {
    const reports = this.#config?.reports;
    if (!reports) return;
    try {
      await this.#call('POST', `/channels/${reports.channelId}/messages`, {
        bot: reports.token,
        json: { content: content.slice(0, 2000), allowed_mentions: { parse: [] }, flags: 4 },
      });
    } catch (error) {
      console.error('discord: report notice failed', error);
    }
  }

  /** The Discord account a player linked, to mention them in Arena posts; null when not linked or paused. */
  linkedDiscordId(userId: string): string | null {
    if (!this.#config?.arena) return null;
    const row = this.#row(userId);
    return row && row.paused === 0 ? row.discord_id : null;
  }

  /** The bot posts games in the matchmaking channel. */
  get matchmaking(): boolean {
    return Boolean(this.#config?.matchmaking);
  }

  /** The Discord account a game is posted under: linked and still on the server; null otherwise or with no channel. */
  postingDiscordId(userId: string): string | null {
    if (!this.#config?.matchmaking) return null;
    const row = this.#row(userId);
    return row && row.paused === 0 ? row.discord_id : null;
  }

  /** Posts an embed in the matchmaking channel and returns the message's id. It mentions nobody, the player's @ included. */
  async postMatchmaking(embed: unknown): Promise<string | null> {
    const matchmaking = this.#config?.matchmaking;
    if (!matchmaking) return null;
    try {
      const message = (await this.#call('POST', `/channels/${matchmaking.channelId}/messages`, {
        bot: matchmaking.token,
        json: { embeds: [embed], allowed_mentions: { parse: [] } },
      })) as { id?: unknown } | null;
      return typeof message?.id === 'string' ? message.id : null;
    } catch (error) {
      logFailure('matchmaking post', error);
      return null;
    }
  }

  /** Replaces the embed of a matchmaking post (the game started, was taken or is no longer open). */
  async editMatchmaking(messageId: string, embed: unknown): Promise<void> {
    const matchmaking = this.#config?.matchmaking;
    if (!matchmaking) return;
    try {
      await this.#call('PATCH', `/channels/${matchmaking.channelId}/messages/${messageId}`, {
        bot: matchmaking.token,
        json: { embeds: [embed], allowed_mentions: { parse: [] } },
      });
    } catch (error) {
      if (!(error instanceof DiscordError && error.status === 404)) logFailure('matchmaking edit', error);
    }
  }

  /**
   * Removes a matchmaking post: its game is no longer open, or its player deleted their account or unlinked Discord.
   * `false` when Discord did not take it down (a post already gone counts as removed), so it can be tried again.
   */
  async deleteMatchmaking(messageId: string): Promise<boolean> {
    const matchmaking = this.#config?.matchmaking;
    if (!matchmaking) return false;
    try {
      await this.#call('DELETE', `/channels/${matchmaking.channelId}/messages/${messageId}`, { bot: matchmaking.token });
      return true;
    } catch (error) {
      if (error instanceof DiscordError && error.status === 404) return true;
      logFailure('matchmaking delete', error);
      return false;
    }
  }

  /** The role mentioned an hour before each Arena, if set. */
  get arenaRoleId(): string | null {
    return this.#config?.arena?.roleId ?? null;
  }

  /** Posts in the Arena channel, when one is set, mentioning only the roles and users given; links show no preview. */
  async postArena(message: { readonly content: string; readonly roles: readonly string[]; readonly users: readonly string[] }): Promise<void> {
    const arena = this.#config?.arena;
    if (!arena) return;
    try {
      await this.#call('POST', `/channels/${arena.channelId}/messages`, {
        bot: arena.token,
        json: { content: message.content.slice(0, 2000), allowed_mentions: { parse: [], roles: message.roles, users: message.users }, flags: 4 },
      });
    } catch (error) {
      logFailure('arena post', error);
    }
  }

  /** Moves the Weekly Champion role from the previous champion to the new one; either may be missing or not linked. */
  async passArenaChampion(previousUserId: string | null, nextUserId: string | null): Promise<void> {
    const arena = this.#config?.arena;
    if (!arena?.championRoleId) return;
    const role = (discordId: string) => `/guilds/${arena.guildId}/members/${discordId}/roles/${arena.championRoleId}`;
    const previous = previousUserId && previousUserId !== nextUserId ? this.#row(previousUserId)?.discord_id : undefined;
    const next = nextUserId ? this.#row(nextUserId)?.discord_id : undefined;
    if (previous) {
      try {
        await this.#call('DELETE', role(previous), { bot: arena.token });
      } catch (error) {
        if (!(error instanceof DiscordError && error.status === 404)) logFailure('arena champion role', error);
      }
    }
    if (next) {
      try {
        await this.#call('PUT', role(next), { bot: arena.token });
      } catch (error) {
        logFailure('arena champion role', error);
      }
    }
  }

  /** `twoFactor`: two-step verification is on, which keeps Discord from signing the player in, linked again or not. */
  view(userId: string, twoFactor: boolean): DiscordLinkView {
    const row = this.#config ? this.#row(userId) : undefined;
    return {
      enabled: this.enabled,
      matchmaking: this.matchmaking,
      link: row
        ? {
            discordName: row.discord_name,
            tier: DISCORD_TIERS.find((tier) => tier.id === row.tier)?.id ?? null,
            paused: row.paused === 1,
            relink: row.sign_in === 0 && !twoFactor,
            linkedAt: row.linked_at,
          }
        : null,
    };
  }

  /** What the data export shows: never the tokens. */
  exportFor(userId: string): { discordId: string; discordName: string; linkedAt: string; paused: boolean; signIn: boolean } | null {
    const row = this.#row(userId);
    if (!row) return null;
    return {
      discordId: row.discord_id,
      discordName: row.discord_name,
      linkedAt: new Date(row.linked_at).toISOString(),
      paused: row.paused === 1,
      signIn: row.sign_in === 1,
    };
  }

  /** The Discord page that asks the player to authorize ligungi, with a single-use state tied to their account. */
  authorizeUrl(userId: string, back: DiscordLinkBack | null = null): string {
    const config = this.#required();
    const now = this.#now();
    // One sign-in at a time per player: a new one ends the one they left open.
    for (const [key, pending] of this.#states) if (pending.expiresAt < now || pending.userId === userId) this.#states.delete(key);
    const state = randomId(24);
    this.#states.set(state, { userId, expiresAt: now + STATE_TTL_MS, back });
    const params = new URLSearchParams({ client_id: config.clientId, response_type: 'code', redirect_uri: config.redirectUri, scope: SCOPES, state });
    return `${AUTHORIZE}?${params}`;
  }

  /** Where the player goes once the sign-in that `state` started ends: back to what they were doing, or the account page. */
  backOf(state: string): DiscordLinkBack | null {
    return this.#states.get(state)?.back ?? null;
  }

  dropState(state: string): void {
    this.#states.delete(state);
  }

  /**
   * Finishes the sign-in: checks the state, trades the code for tokens, stores the link and sends everything once.
   * `signedIn` says whether the player's session is still open once Discord answered; `onLinked` hears the name of a
   * Discord account that can now sign the player in and could not before.
   */
  async complete(userId: string, state: string, code: string, signedIn: () => boolean, onLinked: (discordName: string) => void): Promise<DiscordLinkResult> {
    const config = this.#required();
    const pending = this.#states.get(state);
    this.#states.delete(state);
    if (!pending || pending.userId !== userId || pending.expiresAt < this.#now()) return 'failed';
    let tokens: Tokens;
    let me: { id: string; username: string };
    try {
      tokens = await this.#token({ grant_type: 'authorization_code', code, redirect_uri: config.redirectUri });
      me = (await this.#call('GET', '/users/@me', { bearer: tokens.access_token })) as { id: string; username: string };
    } catch (error) {
      logFailure('sign-in', error);
      return 'failed';
    }
    const owner = this.#db.prepare('select user_id from discord_links where discord_id = ?').get(me.id) as { user_id: string } | undefined;
    // Nothing to revoke when a link is already made: Discord would end every token of the authorization, its own included.
    if (!signedIn()) {
      if (!owner) this.#inBackground(this.#revoke(tokens.refresh_token));
      return 'failed';
    }
    if (owner && owner.user_id !== userId) return 'taken';
    const previous = this.#row(userId);
    // A different Discord account replaces the old one, which loses the rank given to it.
    const replaced = previous && previous.discord_id !== me.id ? previous : null;
    const cleanup = transaction(this.#db, () => {
      this.#db
        .prepare(
          `insert into discord_links (user_id, discord_id, discord_name, access_token, refresh_token, expires_at, linked_at)
         values (?, ?, ?, ?, ?, ?, ?)
         on conflict (user_id) do update set discord_id = excluded.discord_id, discord_name = excluded.discord_name,
           access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at,
           tier = null, metadata = null, paused = 0, sign_in = 1, linked_at = excluded.linked_at, synced_at = null`,
        )
        .run(
          userId,
          me.id,
          me.username,
          seal(config.tokenKey, tokens.access_token),
          seal(config.tokenKey, tokens.refresh_token),
          this.#now() + tokens.expires_in * 1000,
          this.#now(),
        );
      return replaced ? this.#cleanupOf(replaced) : null;
    });
    if (cleanup !== null) this.#inBackground(this.#cleanups.run(cleanup));
    if (previous?.discord_id !== me.id || previous.sign_in === 0) onLinked(me.username);
    await this.sync(userId, true).catch((error: unknown) => logFailure('first sync', error));
    return 'linked';
  }

  /** "Check again": a paused player who came back to the server gets their rank at once. */
  async check(userId: string): Promise<void> {
    const config = this.#required();
    const row = this.#row(userId);
    if (!row) return;
    if (row.paused && config.bot) {
      try {
        await this.#call('GET', `/guilds/${config.bot.guildId}/members/${row.discord_id}`, { bot: config.bot.token });
      } catch (error) {
        if (unknownMember(error)) return;
        throw error;
      }
    }
    this.#db.prepare('update discord_links set paused = 0 where user_id = ?').run(userId);
    await this.sync(userId, true);
  }

  /** Unlinks now and waits for Discord: the rank removed, the connection cleared, the grant revoked. */
  async unlink(userId: string): Promise<void> {
    const cleanup = this.#drop(userId);
    if (cleanup !== null) await this.#afterSync(userId, cleanup);
  }

  /** For a deleted account: the link goes at once and Discord is cleaned up in the background. */
  forget(userId: string): void {
    const cleanup = this.#drop(userId);
    if (cleanup !== null) this.#inBackground(this.#afterSync(userId, cleanup));
  }

  /** Deletes the link and writes what Discord has to undo, together; returns the clean-up, or null without a link. */
  #drop(userId: string, steps?: readonly LinkStep[]): number | null {
    return transaction(this.#db, () => {
      const row = this.#row(userId);
      if (!row) return null;
      this.#db.prepare('delete from discord_links where user_id = ?').run(userId);
      return this.#cleanupOf(row, steps);
    });
  }

  #cleanupOf(row: LinkRow, steps: readonly LinkStep[] = ['roles', 'connection', 'grant']): number {
    return this.#cleanups.add({
      kind: 'link',
      discordId: row.discord_id,
      accessToken: row.access_token,
      refreshToken: row.refresh_token,
      expiresAt: row.expires_at,
      steps,
    });
  }

  /** Cleans up once a sync already talking to Discord is done, so it cannot give a rank back after the clean-up. */
  async #afterSync(userId: string, cleanup: number): Promise<void> {
    await this.#running.get(userId)?.catch(() => undefined);
    await this.#cleanups.run(cleanup);
  }

  /** Takes a post down from the matchmaking channel, now or as soon as Discord answers. */
  takeDown(messageId: string): void {
    this.#inBackground(this.#cleanups.run(this.#cleanups.add({ kind: 'post', messageId })));
  }

  /** Tries again the clean-ups Discord did not confirm. */
  sweep(): void {
    if (!this.#config) return;
    for (const id of this.#cleanups.due()) this.#inBackground(this.#cleanups.run(id));
  }

  /** After a rated game (or a voided one) the players' ratings changed: their rank may have too. */
  ratingsChanged(userIds: readonly string[]): void {
    if (!this.#config) return;
    for (const userId of userIds) void this.sync(userId).catch((error: unknown) => logFailure('sync', error));
  }

  /** Sends what changed; `force` sends everything, as after linking. Queued behind any sync of the same player. */
  sync(userId: string, force = false): Promise<void> {
    const previous = this.#running.get(userId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => this.#syncNow(userId, force));
    this.#running.set(userId, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.#running.get(userId) === next) this.#running.delete(userId);
      });
    return next;
  }

  /** Resolves when no sync or clean-up is running (closing the server, tests). */
  async idle(): Promise<void> {
    while (this.#running.size || this.#background.size) await Promise.allSettled([...this.#running.values(), ...this.#background]);
  }

  #inBackground(task: Promise<void>): void {
    const tracked = task.catch((error: unknown) => logFailure('clean-up', error)).finally(() => this.#background.delete(tracked));
    this.#background.add(tracked);
  }

  /** Registers the Linked Roles fields with Discord, with the bot token. */
  async registerMetadata(): Promise<void> {
    const config = this.#required();
    if (!config.bot) throw new Error('DISCORD_BOT_TOKEN, DISCORD_GUILD_ID and the rank role ids are needed to register the fields');
    await this.#call('PUT', `/applications/${config.clientId}/role-connections/metadata`, { bot: config.bot.token, json: DISCORD_METADATA });
  }

  async #syncNow(userId: string, force: boolean): Promise<void> {
    const config = this.#config;
    const row = this.#row(userId);
    const user = this.#users.findById(userId);
    if (!config || !row || row.paused || !user) return;
    const ratings = this.#users.rankings.playedRatings([userId]).get(userId) ?? [];
    const established = ratings.filter((entry) => !entry.provisional).map((entry) => entry.rating);
    const best = established.length ? Math.max(...established) : null;
    const metadata = {
      rating: String(best ?? 0),
      rated_games: String(ratings.reduce((sum, entry) => sum + entry.games, 0)),
      member_since: new Date(user.createdAt).toISOString(),
    };
    const sent = JSON.stringify({ name: user.name, metadata });
    if (force || sent !== row.metadata) {
      const connect = (token: string) =>
        this.#call('PUT', `/users/@me/applications/${config.clientId}/role-connection`, {
          bearer: token,
          json: { platform_name: PLATFORM, platform_username: user.name, metadata },
        });
      const token = await this.#accessToken(row, config);
      if (token === null) return;
      try {
        await connect(token);
      } catch (error) {
        if (!(error instanceof DiscordError && error.status === 401)) throw error;
        // A token Discord ended before its time: a new one works, unless the player took ligungi out on Discord.
        const renewed = await this.#renew(row, config);
        if (renewed === null) return;
        await connect(renewed);
      }
      this.#db.prepare('update discord_links set metadata = ? where user_id = ?').run(sent, userId);
    }
    const tier = discordTier(best);
    if (config.bot && (force || tier !== row.tier)) {
      const { token, guildId, tierRoles } = config.bot;
      const role = (id: DiscordTier) => `/guilds/${guildId}/members/${row.discord_id}/roles/${tierRoles[id]}`;
      try {
        for (const other of DISCORD_TIERS) {
          if (other.id !== tier && (force || other.id === row.tier)) await this.#call('DELETE', role(other.id), { bot: token });
        }
        if (tier) await this.#call('PUT', role(tier), { bot: token });
        this.#db.prepare('update discord_links set tier = ? where user_id = ?').run(tier, userId);
      } catch (error) {
        if (!unknownMember(error)) throw error;
        this.#db.prepare('update discord_links set paused = 1, tier = null where user_id = ?').run(userId);
      }
    }
    this.#db.prepare('update discord_links set synced_at = ? where user_id = ?').run(this.#now(), userId);
  }

  /** A usable access token, renewed when it is about to expire; null when the player revoked ligungi on Discord. */
  async #accessToken(row: LinkRow, config: DiscordConfig): Promise<string | null> {
    return row.expires_at - REFRESH_MARGIN_MS > this.#now() ? unseal(config.tokenKey, row.access_token) : this.#renew(row, config);
  }

  async #renew(row: LinkRow, config: DiscordConfig): Promise<string | null> {
    let tokens: Tokens;
    try {
      tokens = await this.#token({ grant_type: 'refresh_token', refresh_token: unseal(config.tokenKey, row.refresh_token) });
    } catch (error) {
      if (!grantGone(error)) throw error;
      // The player may have unlinked, or linked another account, while Discord answered.
      const cleanup = this.#row(row.user_id)?.discord_id === row.discord_id ? this.#drop(row.user_id, ['roles']) : null;
      if (cleanup !== null) await this.#cleanups.run(cleanup);
      return null;
    }
    this.#db
      .prepare('update discord_links set access_token = ?, refresh_token = ?, expires_at = ? where user_id = ? and discord_id = ?')
      .run(
        seal(config.tokenKey, tokens.access_token),
        seal(config.tokenKey, tokens.refresh_token),
        this.#now() + tokens.expires_in * 1000,
        row.user_id,
        row.discord_id,
      );
    return tokens.access_token;
  }

  /** Does what a clean-up asks, step by step: a failure in one step does not stop the others. Returns what is left. */
  async #clean(cleanup: Cleanup, save: (cleanup: Cleanup) => void): Promise<Cleanup | null> {
    if (cleanup.kind === 'post') return (await this.deleteMatchmaking(cleanup.messageId)) ? null : cleanup;
    const relinked = () => this.#db.prepare('select 1 from discord_links where discord_id = ?').get(cleanup.discordId) !== undefined;
    let current = cleanup;
    const left: LinkStep[] = [];
    for (const step of cleanup.steps) {
      // Linked again since: the roles and the connection are the new link's, and so is the grant, which Discord ends whole.
      if (relinked()) return null;
      // Clearing the connection needs the grant, which ends only after it.
      if (step === 'grant' && left.includes('connection')) {
        left.push(step);
        continue;
      }
      try {
        if (step === 'roles') {
          if (!(await this.#removeRoles(cleanup.discordId))) left.push(step);
        } else if (step === 'connection') {
          await this.#clearConnection(current, (renewed) => {
            current = renewed;
            save(renewed);
          });
        } else await this.#revoke(unseal(this.#required().tokenKey, current.refreshToken));
      } catch (error) {
        logFailure(step === 'connection' ? 'clearing the connection' : 'revoke', error);
        if (!refusedForGood(error)) left.push(step);
      }
    }
    return left.length ? { ...current, steps: left } : null;
  }

  async #clearConnection(cleanup: Extract<Cleanup, { kind: 'link' }>, save: (cleanup: Extract<Cleanup, { kind: 'link' }>) => void): Promise<void> {
    const config = this.#required();
    let token: string;
    if (cleanup.expiresAt - REFRESH_MARGIN_MS > this.#now()) token = unseal(config.tokenKey, cleanup.accessToken);
    else {
      const tokens = await this.#token({ grant_type: 'refresh_token', refresh_token: unseal(config.tokenKey, cleanup.refreshToken) });
      token = tokens.access_token;
      // The old tokens no longer work: the next tries, and the revocation, need these.
      save({
        ...cleanup,
        accessToken: seal(config.tokenKey, tokens.access_token),
        refreshToken: seal(config.tokenKey, tokens.refresh_token),
        expiresAt: this.#now() + tokens.expires_in * 1000,
      });
    }
    await this.#call('PUT', `/users/@me/applications/${config.clientId}/role-connection`, {
      bearer: token,
      json: { platform_name: PLATFORM, metadata: {} },
    });
  }

  /** Takes the roles the bot gives (the ranks, the Weekly Champion) from a player; false when some may still be there. */
  async #removeRoles(discordId: string): Promise<boolean> {
    const { bot, arena } = this.#config ?? {};
    const roles = [
      ...(bot ? DISCORD_TIERS.map((tier) => ({ guildId: bot.guildId, token: bot.token, id: bot.tierRoles[tier.id] })) : []),
      ...(arena?.championRoleId ? [{ guildId: arena.guildId, token: arena.token, id: arena.championRoleId }] : []),
    ];
    let done = true;
    for (const role of roles) {
      try {
        await this.#call('DELETE', `/guilds/${role.guildId}/members/${discordId}/roles/${role.id}`, { bot: role.token });
      } catch (error) {
        if (unknownMember(error)) return true;
        if (error instanceof DiscordError && error.status === 404) continue;
        logFailure('removing a role', error);
        done = false;
      }
    }
    return done;
  }

  #token(fields: Record<string, string>): Promise<Tokens> {
    const config = this.#required();
    return this.#call('POST', '/oauth2/token', { form: { ...fields, client_id: config.clientId, client_secret: config.clientSecret } }) as Promise<Tokens>;
  }

  async #revoke(token: string): Promise<void> {
    const config = this.#required();
    await this.#call('POST', '/oauth2/token/revoke', {
      form: { token, token_type_hint: 'refresh_token', client_id: config.clientId, client_secret: config.clientSecret },
    });
  }

  async #call(method: string, path: string, options: { bearer?: string; bot?: string; json?: unknown; form?: Record<string, string> }): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
    if (options.bot) headers.authorization = `Bot ${options.bot}`;
    let body: string | undefined;
    if (options.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.json);
    } else if (options.form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(options.form).toString();
    }
    const res = await this.#fetch(`${API}${path}`, { method, headers, ...(body === undefined ? {} : { body }), signal: AbortSignal.timeout(10_000) });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    if (!res.ok) {
      const code = data && typeof data === 'object' && 'code' in data && typeof data.code === 'number' ? data.code : null;
      throw new DiscordError(res.status, code);
    }
    return data;
  }

  #row(userId: string): LinkRow | undefined {
    return this.#db.prepare('select * from discord_links where user_id = ?').get(userId) as LinkRow | undefined;
  }

  #required(): DiscordConfig {
    if (!this.#config) throw new Error('the Discord link is not configured');
    return this.#config;
  }
}
