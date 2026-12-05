# Governance

ligungi is made by [Beater Studios](https://beaterstudios.com/) and developed in the open in this repository. This document lists who takes part in the project, what each role may do and who has access to its sensitive resources. It is updated in the same change that adds or removes a member or an access.

## Roles

### Maintainer

The maintainer runs the project:

- sets its direction and decides what goes into the [roadmap](docs/roadmap.md);
- reviews and merges pull requests, and pushes directly to `main` with signed commits when needed;
- prepares releases (the version bump and the changelog) and deploys the site at https://ligungi.org;
- answers security reports and publishes advisories, as described in [SECURITY.md](SECURITY.md);
- manages the repository settings, the production server and the accounts listed below;
- moderates the site and the Discord server, following [docs/moderation.md](docs/moderation.md) and the [code of conduct](CODE_OF_CONDUCT.md).

### Contributors

Anyone who opens an issue or a pull request, translates the site or helps on Discord. Contributors have no write access: their changes go through pull requests, reviewed by the maintainer, under the requirements of [CONTRIBUTING.md](CONTRIBUTING.md), and every commit is signed off under the [Developer Certificate of Origin](DCO).

### Moderators

Moderators enforce the code of conduct on the site and on the Discord server. On the site the role is set only with the server command, never from the site, and every action is logged with its reason ([docs/moderation.md](docs/moderation.md)). Moderators have no access to the repository, the server or the accounts below.

## Members

| Member | Role |
|---|---|
| [@davydmaker](https://github.com/davydmaker) | Maintainer, moderator |

## Access to sensitive resources

| Resource | What the access allows | Who |
|---|---|---|
| GitHub repository and the `beater-studios` organization (admin) | Settings, rulesets and their bypass, secrets, security advisories, releases | @davydmaker |
| Production server | The running site, its database and backups, and its secrets (the push and Discord keys among them) | @davydmaker |
| Domain, DNS and Cloudflare | Where ligungi.org points, TLS and Web Analytics | @davydmaker |
| Off-site backups | The encrypted database copies and the key that decrypts them | @davydmaker |
| Discord server (owner) and the ligungi bot and app | The community server, the bot's token and the Discord Activity | @davydmaker |
| Monitoring and alerts | Uptime monitor, status page and alert channels | @davydmaker |
| Donations | The Beater Studios Ko-fi page linked from the site | @davydmaker |

Automated accounts act within narrow limits: GitHub Actions has read-only access except the release job, which creates tags and releases ([ci.yml](.github/workflows/ci.yml)); Dependabot opens pull requests; CodeRabbit reviews pull requests and cannot push.

Access is given only to someone who needs it for a task, and taken back when they no longer do. Each account with access uses two-factor authentication where the service offers it.

## Decisions

The maintainer decides, after hearing the people involved in the issue, the pull request or on Discord. Changes to the game rules need a cited source (the official rulebook or the official FAQ) and are recorded in [docs/rules.md](docs/rules.md). Ideas wait in [docs/backlog.md](docs/backlog.md) until the maintainer confirms them for the roadmap.

## Becoming a maintainer

There is one maintainer today. Someone who has contributed regularly and well may be invited to join; the invitation, the role and each access are added to this file in the same change.
