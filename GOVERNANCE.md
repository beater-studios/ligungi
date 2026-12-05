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

## Granting access

Before anyone gets more than a contributor's access (write or merge rights on the repository, a moderator role, or any resource in the table above), the maintainer reviews them, and the access is granted only if all of these hold:

- they have contributed to ligungi regularly for at least three months, through reviewed pull requests or moderation work, and the maintainer knows who they are beyond a username (for example a real identity confirmed on a call, or a known link to a trusted organization);
- their GitHub account, and the account of any other service involved, uses two-factor authentication;
- they get only the access the task needs, for a set purpose, and it is reviewed when the purpose ends;
- the grant is recorded in this file, in the same change that gives the access.

Access is removed at once if an account may be compromised, and when someone leaves the project; the secrets they could read are then rotated (see below).

## Secrets and credentials

- **Where they live:** only where they are used. The production secrets (the push keys, the Discord bot and app secrets, the backup keys) are environment files on the production server, outside the repository; the key that decrypts the backups never goes to the server and is kept by the maintainer, with a copy in a password manager. The repository holds no secrets: CI uses only GitHub's short-lived `GITHUB_TOKEN`, and GitHub's secret scanning with push protection blocks a pushed secret. The `.env` files used locally are ignored by git.
- **Who can read them:** the people listed for each resource in the table above, and no one else. They are never pasted in issues, pull requests, chats or logs, and an example file lists the variable names without values.
- **When they change:** at once if one may have leaked or someone who could read it leaves the project; otherwise when the service that issued it asks for it. Changing the push keys turns off every player's push notifications until they turn them on again, so they change only for those reasons.

## Decisions

The maintainer decides, after hearing the people involved in the issue, the pull request or on Discord. Changes to the game rules need a cited source (the official rulebook or the official FAQ) and are recorded in [docs/rules.md](docs/rules.md). Ideas wait in [docs/backlog.md](docs/backlog.md) until the maintainer confirms them for the roadmap.

## Becoming a maintainer

There is one maintainer today. Someone who has contributed regularly and well may be invited to join, after the review in [Granting access](#granting-access); the invitation, the role and each access are added to this file in the same change.
