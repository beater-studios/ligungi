// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DAY_MS, DISCORD_TIERS, MAIL_FLOWS, MAIL_PLANS, type DiscordTier, type MailFlow, type MailPlan } from '@ligungi/protocol';
import { MAIL_PLAN_LIMITS } from './emails.ts';
import { systemMailDns, type MailDnsResolver } from './mail-domains.ts';
import { ConsoleTransport, parseSender, SmtpTransport, type MailRoute, type MailRoutes } from './mail.ts';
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
  /**
   * Where each flow's emails go and which mailbox they count against: an SMTP account when one is set, else the
   * console (development); tests keep them in a list.
   */
  readonly mail: MailRoutes;
  /** The site's address, for the links in emails (`SITE_ORIGIN`). */
  readonly siteOrigin: string;
  /** The mail provider's plan (`MAIL_PLAN`), which sets the caps below unless they are given. */
  readonly mailPlan: MailPlan;
  /** Emails each mailbox sends in 24 hours at most (`MAIL_DAILY_CAP`, else the plan's), under the provider's own limit. */
  readonly mailDailyCap: number;
  /** The last of a mailbox's cap kept for password resets when it sends other flows too (the plan's). */
  readonly mailResetReserve: number;
  /** Emails asked from one IP per hour and per day, signups included; the tests, all from one address, raise them. */
  readonly mailIpLimits?: readonly [perHour: number, perDay: number];
  /** Where the domain of a new address is looked up (whether it receives mail); tests answer from a list. */
  readonly mailDns: MailDnsResolver;
  /**
   * The key of the networks kept with each account (`IP_HASH_KEY`, at least 32 bytes in base64): only an HMAC of the
   * address under it is stored. Without it no network is recorded.
   */
  readonly ipHashKey?: Buffer | null;
  /**
   * 32 bytes that encrypt the keys of the authenticator apps (`TWO_FACTOR_KEY`); without it they are stored as they are.
   */
  readonly twoFactorKey?: Buffer | null;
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

/** A variable left empty, as in a copy of `.env.example`, is one that is not set. */
const withoutEmpty = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));

/** A variable with one of a few values, `fallback` when not set; anything else stops the server. */
const parseChoice = <T extends string>(env: NodeJS.ProcessEnv, name: string, values: readonly T[], fallback: T): T => {
  const value = env[name];
  if (value === undefined) return fallback;
  const found = values.find((candidate) => candidate === value);
  if (!found) throw new Error(`${name} must be ${values.join(' or ')}`);
  return found;
};

const parseFlag = (env: NodeJS.ProcessEnv, name: string): boolean => parseChoice(env, name, ['true', 'false'], 'false') === 'true';

/** A whole number from `min` to `max`, `fallback` when not set. */
const parseWhole = (env: NodeJS.ProcessEnv, name: string, min: number, max: number, fallback: number): number => {
  const value = env[name];
  if (value === undefined) return fallback;
  const number = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(number >= min && number <= max)) throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  return number;
};

const parsePort = (env: NodeJS.ProcessEnv, name: string, fallback: number, min = 1): number => parseWhole(env, name, min, 65_535, fallback);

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
 * default on port 465, or `starttls`, the default on any other port) and optionally `MAIL_REPLY_TO`, where replies go,
 * shared by every flow. Each flow sends from its own account when `SMTP_<FLOW>_USER` and `SMTP_<FLOW>_PASSWORD` are
 * set, else from the default one (`SMTP_USER`, `SMTP_PASSWORD`), as `MAIL_<FLOW>_FROM`, else `MAIL_FROM`. Without
 * `SMTP_HOST` the messages go to the console, for development.
 */
const parseMail = (env: NodeJS.ProcessEnv): MailRoutes => {
  const host = env.SMTP_HOST;
  const port = parsePort(env, 'SMTP_PORT', 465);
  const security = env.SMTP_SECURITY ?? (port === 465 ? 'tls' : 'starttls');
  const replyTo = env.MAIL_REPLY_TO || null;
  if (host) {
    if (security !== 'tls' && security !== 'starttls') throw new Error('SMTP_SECURITY must be tls or starttls');
    if (!env.SITE_ORIGIN) throw new Error('SITE_ORIGIN must be set with SMTP_HOST, for the links in emails');
    if (replyTo !== null && !parseSender(replyTo)) throw new Error('MAIL_REPLY_TO must be an address or Name <address>');
  }
  const consoleTransport = new ConsoleTransport();
  const passwords = new Map<string, string | null>();
  const route = (flow: MailFlow): MailRoute => {
    const name = flow.toUpperCase();
    const ownUser = env[`SMTP_${name}_USER`] || null;
    const ownPassword = env[`SMTP_${name}_PASSWORD`] || null;
    if (host && ownUser === null && ownPassword !== null) throw new Error(`SMTP_${name}_PASSWORD needs SMTP_${name}_USER`);
    if (host && ownUser !== null && ownPassword === null) throw new Error(`SMTP_${name}_PASSWORD must be set with SMTP_${name}_USER`);
    const user = ownUser ?? (env.SMTP_USER || null);
    const password = ownUser !== null ? ownPassword : env.SMTP_PASSWORD || null;
    const fromVariable = env[`MAIL_${name}_FROM`] ? `MAIL_${name}_FROM` : 'MAIL_FROM';
    const from = env[fromVariable] || null;
    const sender = from === null ? null : parseSender(from);
    if (host && from === null) throw new Error(`MAIL_FROM (or MAIL_${name}_FROM) must be set with SMTP_HOST`);
    if (host && sender === null) throw new Error(`${fromVariable} must be an email address, optionally as Name <address>`);
    const mailbox = (user ?? sender?.address ?? 'console').toLowerCase();
    if (!host) return { mailbox, transport: consoleTransport };
    // Two flows on one account share its mailbox and its cap; with two passwords one of them could never send.
    if (passwords.has(mailbox) && passwords.get(mailbox) !== password) throw new Error(`the flows sending as ${mailbox} must use the same password`);
    passwords.set(mailbox, password);
    return { mailbox, transport: new SmtpTransport({ host, port, security: security as 'tls' | 'starttls', user, password, from: from!, replyTo }) };
  };
  return Object.fromEntries(MAIL_FLOWS.map((flow) => [flow, route(flow)])) as Record<MailFlow, MailRoute>;
};

/** `MAIL_PLAN`: `free` (the default) or `business`. */
const parsePlan = (value: string | undefined): MailPlan => {
  const plan = (value ?? 'free') as MailPlan;
  if (!MAIL_PLANS.includes(plan)) throw new Error(`MAIL_PLAN must be one of: ${MAIL_PLANS.join(', ')}`);
  return plan;
};

/** `MAIL_DAILY_CAP`: a positive whole number, the plan's cap when not set. */
const parseCap = (value: string | undefined, plan: MailPlan): number => {
  const cap = Number(value ?? MAIL_PLAN_LIMITS[plan].dailyCap);
  if (!Number.isInteger(cap) || cap < 1) throw new Error('MAIL_DAILY_CAP must be a positive whole number');
  return cap;
};

/** `IP_HASH_KEY`: null when not set, so the server runs without recording networks. */
const parseIpHashKey = (value: string | undefined): Buffer | null => {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  if (key.length < 32) throw new Error('IP_HASH_KEY must be at least 32 bytes in base64 (openssl rand -base64 32)');
  return key;
};

/** `TWO_FACTOR_KEY`: null when not set, so development needs no key. */
const parseTwoFactorKey = (value: string | undefined): Buffer | null => {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('TWO_FACTOR_KEY must be 32 bytes in base64 (openssl rand -base64 32)');
  return key;
};

/** The site's origin, `https://host` (or `http://` for development), without a path. */
const parseOrigin = (value: string | undefined): string => {
  if (!value) return 'http://localhost:5173';
  const url = new URL(value);
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== value.replace(/\/$/, ''))
    throw new Error('SITE_ORIGIN must be an origin, such as https://example.org');
  return url.origin;
};

/** What in the settings puts the players at risk without stopping the server, for whoever runs it to see at the start. */
export const configWarnings = (config: ServerConfig, env: NodeJS.ProcessEnv = process.env): string[] => [
  ...(config.siteOrigin.startsWith('https:') && !config.secureCookies
    ? ['SECURE_COOKIES is not true and SITE_ORIGIN is https: the session cookies also travel without encryption']
    : []),
  ...(env.NODE_ENV === 'production' && !env.SMTP_HOST ? ['SMTP_HOST is not set: no email is sent, and each one, with its link, is printed in this log'] : []),
];

export const loadConfig = (environment: NodeJS.ProcessEnv = process.env): ServerConfig => {
  const env = withoutEmpty(environment);
  const mailPlan = parsePlan(env.MAIL_PLAN);
  return {
    // 0 takes any free port.
    port: parsePort(env, 'PORT', 4000, 0),
    host: env.HOST ?? '0.0.0.0',
    databasePath: env.DATABASE_PATH ?? 'data/ligungi.db',
    staticDir: env.STATIC_DIR ?? null,
    secureCookies: parseFlag(env, 'SECURE_COOKIES'),
    cloudflareWebAnalytics: parseFlag(env, 'CLOUDFLARE_WEB_ANALYTICS'),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    abortAfterMs: parseWhole(env, 'ABORT_AFTER_MS', 1000, DAY_MS, 60_000),
    claimAfterMs: parseWhole(env, 'CLAIM_AFTER_MS', 1000, DAY_MS, 30_000),
    now: Date.now,
    discord: parseDiscord(env),
    push: parsePush(env),
    arenas: parseChoice(env, 'ARENAS', ['on', 'off'], 'on') === 'on',
    fetch: (input, init) => fetch(input, init),
    mail: parseMail(env),
    siteOrigin: parseOrigin(env.SITE_ORIGIN),
    mailPlan,
    mailDailyCap: parseCap(env.MAIL_DAILY_CAP, mailPlan),
    mailResetReserve: MAIL_PLAN_LIMITS[mailPlan].resetReserve,
    mailDns: systemMailDns(),
    ipHashKey: parseIpHashKey(env.IP_HASH_KEY),
    twoFactorKey: parseTwoFactorKey(env.TWO_FACTOR_KEY),
  };
};
