# ligungi

[![CI](https://github.com/beater-studios/ligungi/actions/workflows/ci.yml/badge.svg)](https://github.com/beater-studios/ligungi/actions/workflows/ci.yml)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![Uptime](https://incidents.betterstack.com/status-badges/v2/monitor/3448b.svg)](https://beaterstudios.betteruptime.com/)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/17331/badge)](https://www.bestpractices.dev/projects/17331)
[![OpenSSF Baseline](https://www.bestpractices.dev/projects/17331/baseline.svg)](https://www.bestpractices.dev/projects/17331)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/beater-studios/ligungi/badge)](https://scorecard.dev/viewer/?uri=github.com/beater-studios/ligungi)
[![REUSE status](https://api.reuse.software/badge/github.com/beater-studios/ligungi)](https://api.reuse.software/info/github.com/beater-studios/ligungi)
[![Software Heritage](https://archive.softwareheritage.org/badge/origin/https://github.com/beater-studios/ligungi/)](https://archive.softwareheritage.org/browse/origin/?origin_url=https://github.com/beater-studios/ligungi)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24883665.svg)](https://doi.org/10.5281/zenodo.24883665)

A free platform to play Gungi (軍儀), the board game from HUNTER×HUNTER, online, with a lichess-inspired interface and the official 2022 rules.

- Real-time online games: lobby with automatic pairing, challenge links, clocks with increment, draw offers, rematch, abort, and claiming victory when the opponent leaves.
- Optional accounts, Glicko-2 rating per mode, leaderboards, following other players, and profiles with a filterable game history.
- Play against the computer (in the browser), analysis board, live games, and a rules page with diagrams and an interactive piece trainer.
- All 4 official modes: Introductory, Beginner, Intermediate and Advanced (with the draft).
- Interface in Portuguese, English and Spanish, open to more languages translated by volunteers.

## Documentation

- [docs/rules.md](docs/rules.md): the rules specification, with sources and interpretations.
- [docs/architecture.md](docs/architecture.md): packages, the flow of an online game, and technical decisions.
- [docs/api.md](docs/api.md): HTTP and WebSocket API.
- [docs/security-assessment.md](docs/security-assessment.md): the likeliest and most harmful security problems, how they are guarded against and what risk is left.
- [docs/roadmap.md](docs/roadmap.md): work confirmed for upcoming versions.
- [docs/backlog.md](docs/backlog.md): candidate work and ideas, not committed to.

## Structure

| Folder | What it is |
|---|---|
| [packages/@ligungi/engine](packages/@ligungi/engine) | Rules engine in TypeScript, no dependencies. Used by both the browser and the server. |
| [packages/@ligungi/board](packages/@ligungi/board) | Framework-free board component (the equivalent of chessground). |
| [packages/@ligungi/bot](packages/@ligungi/bot) | Computer opponent, 5 levels (the strongest search with alpha-beta in a time budget). |
| [packages/@ligungi/content](packages/@ligungi/content) | Lessons, practice positions and puzzles. |
| [packages/@ligungi/protocol](packages/@ligungi/protocol) | Types and validation shared by the server and the site. |
| [apps/server](apps/server) | Node server: HTTP, WebSocket and SQLite (built into Node). |
| [apps/web](apps/web) | The site, in Preact. |
| [ports](ports) | ligungi as native games for machines that cannot run the site, with the rules written again in C for all of them. See [Ports](#ports). |

## Ports

ligungi is also being taken to machines that cannot open the site, as native games that play by the same rules. Each port has a folder of its own in [ports/](ports/README.md), with a README that says what it has, how to play it and how to build it:

| Port | What it is today |
|---|---|
| [Nintendo DS and DSi](ports/ds/README.md) | A whole game, offline: against the computer or between two people on one console, with the site's puzzles, lessons, analysis board and board editor. It runs in an emulator and was not yet tried on a console. The ROM comes with each release of the project, from the one after 0.32.3, as `ligungi-ds.zip` among the files of [the latest release](https://github.com/beater-studios/ligungi/releases/latest). |
| [Game Boy](ports/gameboy/README.md) | No game yet: test ROMs that prove the rules and the computer opponent on the console. |

[ports/features.md](ports/features.md) says what each port already has of the site and what it still lacks. The ports are fan projects like the site, not affiliated with, endorsed by or sponsored by the makers of the consoles.

## Development

Requires Node 24.24.0 or newer and npm 11.19 or newer (the exact version is in [.nvmrc](.nvmrc); with nvm, run `nvm use`).

```sh
npm install
npm run dev        # server on :4000 and site on http://localhost:5173
npm test
npm run typecheck
```

The Komugi opponent comes from the npm package [`@komugi-ai/engine`](https://www.npmjs.com/package/@komugi-ai/engine) (MIT), which `npm install` installs from the npm registry. Its network and runtime files are not committed: after `npm install`, run `scripts/komugi-assets.sh` to download the published model release from GitHub and install it into `apps/web/public/komugi/` (git-ignored), before `npm run dev` or `npm run build`. To install a release you already have, pass its directory (`scripts/komugi-assets.sh <release-dir>`) or set `KOMUGI_RELEASE_DIR`. Without these files the site shows Komugi disabled. See [docs/architecture.md](docs/architecture.md#komugi-opponent-komugi-aiengine).

## Production

```sh
npm run build      # builds apps/web/dist
npm start          # server on :4000 serving the site and the API
```

Server environment variables. One left empty is not set, and one with a value it cannot have stops the server with a message that names it:

| Variable | Default | Use |
|---|---|---|
| `PORT` | `4000` | HTTP port. |
| `HOST` | `0.0.0.0` | Interface. |
| `DATABASE_PATH` | `data/ligungi.db` | SQLite file. |
| `STATIC_DIR` | (none) | Folder of the built site. |
| `SECURE_COOKIES` | `false` | Use `true` behind HTTPS (`true` or `false`). The server warns at the start when `SITE_ORIGIN` is https and this is not `true`. |
| `TRUST_PROXY` | `none` | Where the client IP comes from, for rate limiting: `none` (the TCP connection), `cloudflare` (`CF-Connecting-IP`) or `proxy` (last `X-Forwarded-For` entry, from one trusted reverse proxy). |
| `IP_HASH_KEY` | (none) | At least 32 random bytes in base64 (`openssl rand -base64 32`), the key of the networks kept with each account for the moderators (an HMAC of the address under it, never the address). Keep it secret and out of the database and its backups. Without it nothing is recorded and the moderators' view says so; changing it starts the comparison over, since old fingerprints no longer match new ones. |
| `TWO_FACTOR_KEY` | (none) | 32 random bytes in base64 (`openssl rand -base64 32`) that encrypt the stored secrets of two-step verification. Keep it secret and out of the database and its backups, with a copy: without it, or with another one, the codes from the players' apps stop working and only their recovery codes do. Without a key the secrets are stored as they are, and the server says so when it starts; those already there are encrypted once it is set. |
| `CLOUDFLARE_WEB_ANALYTICS` | `false` | `true` lets Cloudflare Web Analytics' beacon through the CSP. |
| `ABORT_AFTER_MS` | `60000` | Time for the first move before the game is aborted, from 1000 to a day. |
| `CLAIM_AFTER_MS` | `30000` | Time the opponent must be away before victory can be claimed, from 1000 to a day. |
| `ARENAS` | `on` | `off` creates no Arenas or Swiss tournaments. |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | (none) | The Discord application's OAuth2 credentials, for linking accounts to Discord. Without them (or the two below) the feature is off. |
| `DISCORD_REDIRECT_URI` | (none) | `https://<site>/api/discord/callback`, registered as a redirect in the Discord application. |
| `DISCORD_TOKEN_KEY` | (none) | 32 random bytes in base64 (`openssl rand -base64 32`) that encrypt the stored Discord tokens. Changing it drops every link's tokens. |
| `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` | (none) | The bot and the server where it gives the rank roles. Optional: without them players still get the Linked Roles connection. |
| `DISCORD_REPORTS_CHANNEL_ID` | (none) | A channel of the server where the bot posts each new report for the moderators, with a link to what was reported. Optional, and needs `DISCORD_BOT_TOKEN`; the bot must be able to send messages there. |
| `DISCORD_ROLE_GENERAL`, `DISCORD_ROLE_LIEUTENANT_GENERAL`, `DISCORD_ROLE_MAJOR_GENERAL`, `DISCORD_ROLE_SAMURAI`, `DISCORD_ROLE_SOLDIER` | (none) | The role id of each rank (`DISCORD_TIERS`). All five are needed for the bot to give ranks. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | (none) | The key pair that signs notifications sent with the site closed (Web Push), in base64url. Generate it once with `node src/cli.ts push keys` (in `apps/server`) and keep the private key secret. Without both (and the subject) the feature is off. Changing them makes every device turn the notifications on again. |
| `VAPID_SUBJECT` | (none) | A contact for the browsers' push services, `mailto:` or `https:` (for example `https://ligungi.org`). |
| `SITE_ORIGIN` | `http://localhost:5173` | The site's address (`https://<site>`), which the links in emails start with. Required with `SMTP_HOST`. |
| `SMTP_HOST` | (none) | The SMTP server emails are sent through (account confirmation, password reset, security notices), shared by every flow. Without it, each email is printed to the console with its link, for development, and the server warns about it in production. |
| `SMTP_PORT` | `465` | The SMTP server's port. |
| `SMTP_SECURITY` | `tls` on port 465, else `starttls` | `tls` encrypts from the first byte (implicit TLS); `starttls` upgrades the connection before anything else is sent and refuses a server that does not offer it. The server's certificate is always checked. |
| `SMTP_USER`, `SMTP_PASSWORD` | (none) | The default SMTP account (AUTH PLAIN or LOGIN), for the flows without one of their own. Keep the password secret. |
| `MAIL_FROM` | (none) | The default sender, `address` or `Name <address>`. Required with `SMTP_HOST` unless every flow has its own. |
| `SMTP_SIGNUP_USER`, `SMTP_SIGNUP_PASSWORD`, `MAIL_SIGNUP_FROM` | the default account and sender | The account and sender of the account confirmation emails (at signup, when an address is added and sent again). The user and password go together; the sender falls back to `MAIL_FROM` on its own. |
| `SMTP_PASSWORD_USER`, `SMTP_PASSWORD_PASSWORD`, `MAIL_PASSWORD_FROM` | the default account and sender | The same for the password reset emails. |
| `SMTP_EMAIL_USER`, `SMTP_EMAIL_PASSWORD`, `MAIL_EMAIL_FROM` | the default account and sender | The same for the confirmation of a new address and the notice to the old one. |
| `MAIL_REPLY_TO` | (none) | Where replies to the emails go, `address` or `Name <address>`, when the sender is an address nobody reads. Shared by every flow. |
| `MAIL_PLAN` | `free` | The email provider's plan, which sets the cap of each mailbox: `free` sends 95 emails per mailbox in any 24 hours (for a provider limit of 100), `business` 980 (for 1,000). |
| `MAIL_DAILY_CAP` | the plan's | Emails each mailbox sends in any 24 hours at most, in place of the plan's; past it, the flows of that mailbox ask players to try again later. Keep it under the provider's own limit. |

Emails are sent in three flows (account confirmation, password reset, email change), each counted against the daily cap of the mailbox it sends from: two flows on the same account share one mailbox and its cap. A provider's limit is usually per mailbox, so on a small plan give each flow a mailbox of its own on the site's domain, for example `noreply-signup@`, `noreply-password@` and `noreply-email@`, so that one busy flow cannot stop the others. When the password flow shares a mailbox with other flows, the last emails of its cap are kept for password resets (10 on the free plan, 80 on the business one). The moderators see each mailbox's sends on the moderation page. See Email in [docs/architecture.md](docs/architecture.md#email).

Linking accounts to Discord is optional: set the Discord variables above, add the redirect URI and the Linked Roles verification URL (`https://<site>/api/discord/link`) in the Discord application, then register the Linked Roles fields once with `node src/cli.ts discord metadata` (run in `apps/server`, with the same variables). The bot's role must sit above the rank roles. See Discord ranks in [docs/architecture.md](docs/architecture.md#discord-ranks).

The same application can run the site as a Discord Activity, inside a voice call. In the Discord Developer Portal, under Activities: turn Activities on, and add a URL mapping from `/` to the site's host (`ligungi.org`). Under Rich Presence, upload the logo as an asset with the key `ligungi`, which the player's status shows. The Activity's sign-in uses no redirect, but Discord asks for at least one in the application, and the account linking one above already counts. The bot variables are needed too, to check who is in a call. Only the application's team can start the Activity until it is published. See Discord Activity in [docs/architecture.md](docs/architecture.md#discord-activity).

Visit statistics are optional: build the site with `VITE_CF_ANALYTICS_TOKEN` (the public token of a Cloudflare Web Analytics site set up for manual install) and run the server with `CLOUDFLARE_WEB_ANALYTICS=true`. The site then asks for consent and only loads the beacon after the visitor accepts; without the token there is no notice and no analytics.

The site footer links to the source code at https://github.com/beater-studios/ligungi (an AGPL requirement for anyone running the site publicly). If you publish a fork, point to your own code by setting `VITE_SOURCE_URL` at build time.

Behind HTTPS (a reverse proxy or a CDN in front of the server), use `SECURE_COOKIES=true`. The proxy must forward WebSocket on `/ws` and the `Host` or `X-Forwarded-Host` header.

Set `TRUST_PROXY` to match how traffic reaches the server, otherwise rate limits and the networks kept for the moderators see every user as the same IP (behind a proxy) or can be fooled with forged headers. Use `cloudflare` only when the origin accepts traffic from Cloudflare alone (Cloudflare Tunnel or a firewall limited to Cloudflare's IP ranges); if the origin is reachable directly, anyone can forge `CF-Connecting-IP`.

There is a [Dockerfile](Dockerfile) that builds an image with the server and the site, with the database in `/data`. The build context has no `.git`, so pass the commit for the footer and `/api/version`: `docker build --build-arg LIGUNGI_COMMIT=$(git rev-parse --short HEAD) .` Every commit of `main` is also published, built by CI and with a build provenance attestation, as `ghcr.io/beater-studios/ligungi:<commit>`, with Komugi's model and runtime installed by `scripts/komugi-assets.sh`; see "The server image" in [SECURITY.md](SECURITY.md) to check one.

## Versions

The site, the server and the ports share one version, following semver; see [CHANGELOG.md](CHANGELOG.md). The footer of the site shows the running version and commit.

To upgrade a running copy, back up the SQLite file, check out the latest release (its tag, `vX.Y.Z`), run `npm ci` and `npm run build`, and restart the server. The database is migrated when the server starts: migrations run in order and are only ever added, never changed, so a database from any older version moves forward on its own. Read the changelog entries between your version and the new one first, for new or changed environment variables. Only the latest release receives fixes, security fixes included ([SECURITY.md](SECURITY.md#supported-versions)).

## Contributing

Contributions are welcome: bug reports, rule corrections backed by a source, translations and code. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Every commit is signed off under the [Developer Certificate of Origin](DCO). Who runs the project and holds which access is in [GOVERNANCE.md](GOVERNANCE.md). To report a security issue, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

ligungi is made by [Beater Studios](https://beaterstudios.com/).

Copyright (C) 2026 Beater Studios. Open source under the [GNU AGPL-3.0](LICENSE) (or any later version), like lichess and its derivatives. The files in `apps/web/vendor/lila` remain copyright of the lila authors, under the same license (see their [NOTICE](apps/web/vendor/lila/NOTICE.md)). The documentation (this README, `docs/` and the other guides) and the texts of the site (`apps/web/src/i18n`) are under the same license, except the [code of conduct](CODE_OF_CONDUCT.md), adapted from the Contributor Covenant under CC BY 4.0.

The repository follows the [REUSE](https://reuse.software/) specification: [REUSE.toml](REUSE.toml) gives the copyright and license of every file, and the license texts are in [LICENSES](LICENSES). The sounds, fonts and images have their own free licenses, listed next to them: [sounds](apps/web/src/assets/sound/README.md), [fonts](apps/web/src/assets/font/README.md), [kanji fonts](apps/web/src/assets/font/kanji/README.md), [flags](apps/web/src/assets/flags/README.md) and [brand images](apps/web/brand/README.md). The Komugi opponent's engine (`@komugi-ai/engine`), its model and onnxruntime-web, installed by `scripts/komugi-assets.sh`, are under the MIT license. The engine's mate solver, WebAssembly inside the Komugi worker's script, also holds parts of the Rust standard library, hashbrown, dlmalloc and compiler_builtins, under the MIT and Apache-2.0 licenses (compiler_builtins with the LLVM exception) and, for the standard library's Unicode tables, the Unicode License v3, as the package's `NOTICE` lists. The icons of the official profiles in the footer come from [Simple Icons](https://simpleicons.org/), in the public domain (CC0 1.0), as noted in `apps/web/src/layout/SocialLinks.tsx`.

Gungi and HUNTER×HUNTER belong to their owners (Yoshihiro Togashi, Shueisha, Universal Music). ligungi is not affiliated with them and uses no characters, artwork or logos from the series.
