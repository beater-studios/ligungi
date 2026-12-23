// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DISCORD_TIERS, type DiscordTier } from '@ligungi/protocol';
import { ConsoleTransport, parseSender, SmtpTransport, type MailTransport } from './mail.ts';
import { vapidKeys, type PushConfig } from './push.ts';

/**
 * Where the client IP comes from, for rate limiting:
 * - `none`: the TCP connection (the server faces the internet directly).
 * - `cloudflare`: the `CF-Connecting-IP` header. Only safe when the origin accepts traffic from Cloudflare alone
 *   (Cloudflare Tunnel or a firewall), otherwise anyone can forge the header.
 * - `proxy`: the last `X-Forwarded-For` entry, appended by a single trusted reverse proxy (nginx, Caddy).
 */
export type TrustProxy = 'none' | 'cloudflare' | 'proxy';

const TRUST_PROXY_VALUES: readonly TrustProxy[] = ['none', 'cloudflare', 'proxy'];

/** Ranks given by the bot, one Discord role id per tier (see `DISCORD_TIERS`). */
export interface DiscordBotConfig {
  readonly token: string;
  readonly guildId: string;
  readonly tierRoles: Readonly<Record<DiscordTier, string>>;
}

/** The Discord link (Linked Roles), on when the app's OAuth settings and the token key are set. */
export interface DiscordConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Where Discord sends the player back: `https://<site>/api/discord/callback`, registered in the app. */
  readonly redirectUri: string;
  /** 32 bytes that encrypt the stored tokens (AES-256-GCM). */
  readonly tokenKey: Buffer;
  /** Without it, players still get the Linked Roles connection but no rank roles. */
  readonly bot: DiscordBotConfig | null;
  /** Where the bot posts each new report for the moderators (`DISCORD_REPORTS_CHANNEL_ID`); off without it. */
  readonly reports?: { readonly token: string; readonly channelId: string } | null;
  /**
   * The weekly Arena on the server: the channel the bot posts in (`DISCORD_ARENA_CHANNEL_ID`), the optional role it
   * mentions an hour before (`DISCORD_ROLE_TOURNAMENTS`) and the one it gives the champion until the next Arena
   * (`DISCORD_ROLE_WEEKLY_CHAMPION`); off without the channel.
   */
  readonly arena?: {
    readonly token: string;
    readonly guildId: string;
    readonly channelId: string;
    readonly roleId: string | null;
    readonly championRoleId: string | null;
  } | null;
  /** Where the bot posts the games players choose to share (`DISCORD_MATCHMAKING_CHANNEL_ID`); off without it. */
  readonly matchmaking?: { readonly token: string; readonly channelId: string } | null;
}

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  /** SQLite file, or `:memory:`. */
  readonly databasePath: string;
  /** Built web app to serve, if any. */
  readonly staticDir: string | null;
  readonly secureCookies: boolean;
  /** Allow Cloudflare Web Analytics' beacon (injected by Cloudflare's edge) through the CSP. */
  readonly cloudflareWebAnalytics: boolean;
  readonly trustProxy: TrustProxy;
  /** A game is aborted if a player does not make their first move in time. */
  readonly abortAfterMs: number;
  /** A player may claim victory once the opponent has been away this long. */
  readonly claimAfterMs: number;
  readonly now: () => number;
  readonly discord: DiscordConfig | null;
  /** Notifications with the site closed (Web Push); null runs without them. */
  readonly push: PushConfig | null;
  /** Creates the weekly Arena and the Swiss tournament on their own (`ARENAS=off` turns both off). */
  readonly arenas: boolean;
  /** How the server reaches Discord; tests replace it. */
  readonly fetch: typeof fetch;
  /** Where emails go: an SMTP server when one is set, else the console (development); tests keep them in a list. */
  readonly mail: MailTransport;
  /** The site's address, for the links in emails (`SITE_ORIGIN`). */
  readonly siteOrigin: string;
  /** Emails sent in 24 hours at most (`MAIL_DAILY_CAP`), under the mail server's own limit. */
  readonly mailDailyCap: number;
  /** Emails asked from one IP per hour and per day, signups included; the tests, all from one address, raise them. */
  readonly mailIpLimits?: readonly [perHour: number, perDay: number];
}

const parseTrustProxy = (value: string | undefined): TrustProxy => {
  const mode = (value ?? 'none') as TrustProxy;
  if (!TRUST_PROXY_VALUES.includes(mode)) throw new Error(`TRUST_PROXY must be one of: ${TRUST_PROXY_VALUES.join(', ')}`);
  return mode;
};

const TIER_ENV: Readonly<Record<DiscordTier, string>> = {
  general: 'DISCORD_ROLE_GENERAL',
  lieutenantGeneral: 'DISCORD_ROLE_LIEUTENANT_GENERAL',
  majorGeneral: 'DISCORD_ROLE_MAJOR_GENERAL',
  samurai: 'DISCORD_ROLE_SAMURAI',
  soldier: 'DISCORD_ROLE_SOLDIER',
};

const parseDiscord = (env: NodeJS.ProcessEnv): DiscordConfig | null => {
  const { DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret, DISCORD_REDIRECT_URI: redirectUri, DISCORD_TOKEN_KEY: key } = env;
  if (!clientId || !clientSecret || !redirectUri || !key) return null;
  const tokenKey = Buffer.from(key, 'base64');
  if (tokenKey.length !== 32) throw new Error('DISCORD_TOKEN_KEY must be 32 bytes in base64 (openssl rand -base64 32)');
  const roles = Object.fromEntries(DISCORD_TIERS.map((tier) => [tier.id, env[TIER_ENV[tier.id]] ?? ''])) as Record<DiscordTier, string>;
  const { DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: guildId } = env;
  const bot = token && guildId && Object.values(roles).every(Boolean) ? { token, guildId, tierRoles: roles } : null;
  const channelId = env.DISCORD_REPORTS_CHANNEL_ID;
  const reports = token && channelId ? { token, channelId } : null;
  const arenaChannel = env.DISCORD_ARENA_CHANNEL_ID;
  const arena =
    token && guildId && arenaChannel
      ? { token, guildId, channelId: arenaChannel, roleId: env.DISCORD_ROLE_TOURNAMENTS || null, championRoleId: env.DISCORD_ROLE_WEEKLY_CHAMPION || null }
      : null;
  const matchmakingChannel = env.DISCORD_MATCHMAKING_CHANNEL_ID;
  const matchmaking = token && matchmakingChannel ? { token, channelId: matchmakingChannel } : null;
  return { clientId, clientSecret, redirectUri, tokenKey, bot, reports, arena, matchmaking };
};

/**
 * The VAPID keys that sign each push (RFC 8292): the P-256 public key (65 bytes) and private key (32 bytes) in
 * base64url, from `node src/cli.ts push keys`, and a contact for the push services (`mailto:` or `https:`). Changing the
 * keys makes every device turn the notifications on again.
 */
const parsePush = (env: NodeJS.ProcessEnv): PushConfig | null => {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey || !privateKey || !subject) return null;
  if (!/^(mailto:|https:\/\/)\S+$/.test(subject)) throw new Error('VAPID_SUBJECT must be a mailto: or https: address');
  return { ...vapidKeys(publicKey, privateKey), subject };
};

/**
 * The SMTP server emails are sent through: `SMTP_HOST`, `SMTP_PORT` (465 by default), `SMTP_SECURITY` (`tls`, the
 * default on port 465, or `starttls`, the default on any other port), `SMTP_USER` and `SMTP_PASSWORD`, and the sender,
 * `MAIL_FROM`, and optionally `MAIL_REPLY_TO`, where replies go. Without `SMTP_HOST` the messages go to the console, for
 * development.
 */
const parseMail = (env: NodeJS.ProcessEnv): MailTransport => {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: password, MAIL_FROM: from } = env;
  if (!host) return new ConsoleTransport();
  const port = Number(env.SMTP_PORT ?? 465);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('SMTP_PORT must be a port number');
  const security = env.SMTP_SECURITY ?? (port === 465 ? 'tls' : 'starttls');
  if (security !== 'tls' && security !== 'starttls') throw new Error('SMTP_SECURITY must be tls or starttls');
  if (!from) throw new Error('MAIL_FROM must be set with SMTP_HOST');
  if (!env.SITE_ORIGIN) throw new Error('SITE_ORIGIN must be set with SMTP_HOST, for the links in emails');
  const replyTo = env.MAIL_REPLY_TO || null;
  if (replyTo !== null && !parseSender(replyTo)) throw new Error('MAIL_REPLY_TO must be an address or Name <address>');
  return new SmtpTransport({ host, port, security, user: user || null, password: password || null, from, replyTo });
};

/** `MAIL_DAILY_CAP`: a positive whole number, 900 by default. */
const parseCap = (value: string | undefined): number => {
  const cap = Number(value ?? 900);
  if (!Number.isInteger(cap) || cap < 1) throw new Error('MAIL_DAILY_CAP must be a positive whole number');
  return cap;
};

/** The site's origin, `https://host` (or `http://` for development), without a path. */
const parseOrigin = (value: string | undefined): string => {
  if (!value) return 'http://localhost:5173';
  const url = new URL(value);
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== value.replace(/\/$/, ''))
    throw new Error('SITE_ORIGIN must be an origin, such as https://example.org');
  return url.origin;
};

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): ServerConfig => ({
  port: Number(env.PORT ?? 4000),
  host: env.HOST ?? '0.0.0.0',
  databasePath: env.DATABASE_PATH ?? 'data/ligungi.db',
  staticDir: env.STATIC_DIR ?? null,
  secureCookies: env.SECURE_COOKIES === 'true',
  cloudflareWebAnalytics: env.CLOUDFLARE_WEB_ANALYTICS === 'true',
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  abortAfterMs: Number(env.ABORT_AFTER_MS ?? 60_000),
  claimAfterMs: Number(env.CLAIM_AFTER_MS ?? 30_000),
  now: Date.now,
  discord: parseDiscord(env),
  push: parsePush(env),
  arenas: env.ARENAS !== 'off',
  fetch: (input, init) => fetch(input, init),
  mail: parseMail(env),
  siteOrigin: parseOrigin(env.SITE_ORIGIN),
  mailDailyCap: parseCap(env.MAIL_DAILY_CAP),
});
