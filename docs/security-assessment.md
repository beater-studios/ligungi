# Security assessment

What could go wrong with ligungi's security, how likely and how harmful each problem is, what already guards against it and what risk is left. It covers the released software (the site, the server and the packages in this repository), the way it is built and released, and the public deployment at https://ligungi.org.

Last reviewed for version 0.15.0, on 2026-12-05. It is reviewed again at each minor release and whenever a change adds an entry point, stores a new kind of data or changes who can do what. The controls themselves are described in [architecture.md](architecture.md#security); how to report a problem is in [SECURITY.md](../SECURITY.md).

## What we protect

- **Accounts:** usernames, password hashes, two-step verification secrets and recovery codes, sessions.
- **Fair games and ratings:** game results, ratings, Arena standings and season ranks.
- **Players' data:** games, studies, friends and blocks, preferences, push subscriptions, reports and moderation records. The site asks for no email address and no real name.
- **Availability:** a single server runs the site, live games and correspondence clocks.
- **The code and its releases:** the repository, its dependencies, the CI pipeline and the published releases.
- **Moderator powers** and the **production secrets** (database, push and Discord keys, backups).

## Who could cause harm

- Anonymous visitors and players with an account, through the site, the HTTP API and the WebSocket.
- A player who wants to win unfairly, with an engine or a second account.
- Another website, trying to act with a visitor's session (cross-site requests, framing).
- Someone able to watch or change traffic between a player and the site.
- The author of a malicious or compromised dependency, GitHub Action or pull request.
- Someone who takes over the maintainer's accounts or the production server.
- A moderator who abuses the role.

## Entry points

The HTTP API and the WebSocket ([api.md](api.md)), the static site and its service worker, push notifications sent to the browsers' push services, the Discord Activity (the site inside Discord, through Discord's proxy), the server's command line (only on the server itself), and the CI workflows that build and release the code.

## Threats

Ordered from the highest risk (likelihood and impact together) to the lowest.

### 1. Cheating in rated games

- **Likelihood:** high. **Impact:** medium (ratings, rankings and the Arena lose meaning; future season prizes would raise it).
- **Guards:** fair play rules; reports from players with reasons; fair play signals for moderators; voiding games won by cheating, with the rating changes undone; suspensions ([moderation.md](moderation.md)).
- **Left:** cheating is judged by people; there is no automatic engine detection, so a careful cheater can go unnoticed.

### 2. Supply chain: a malicious dependency, action or pull request

- **Likelihood:** medium. **Impact:** high (code running in every player's browser or on the server).
- **Guards:** one runtime dependency on the server (`ws`); exact versions, a 7-day release age, no install scripts and registry-only packages (`.npmrc`); lockfile integrity checked by lockfile-lint and `npm audit signatures`; vet flags malicious packages and incompatible licenses; Dependabot; Actions locked to exact commits, transitive ones included (`actions.lock`); zizmor and actionlint on workflows; read-only workflow tokens; CodeQL; every pull request reviewed by the maintainer and by CodeRabbit, with required checks and signed commits on `main`; CODEOWNERS on CI and dependency files.
- **Left:** a malicious release older than 7 days that no scanner knows yet; a careful malicious change that review misses.

### 3. Taking over accounts (credential stuffing, guessing, stolen sessions)

- **Likelihood:** medium. **Impact:** medium (games played in someone's name, their data, a moderator's powers).
- **Guards:** scrypt password hashes, upgraded on login; per-IP limits on sign-in and sign-up and a per-username limit on failed sign-ins from any IP; optional two-step verification (TOTP, each code works once, hashed recovery codes); the `__Host-sid` cookie is `HttpOnly`, `Secure` and `SameSite=Lax` (`SameSite=None; Partitioned` only for the Discord Activity) and is rotated on sign-in; HSTS; suspended accounts lose their sessions at once.
- **Left:** passwords reused from other sites are not checked against known leaks; two-step verification is optional.

### 4. Denial of service

- **Likelihood:** medium. **Impact:** medium (the site and live games stop).
- **Guards:** Cloudflare in front; rate limits on writes, searches, exports, reports and the Activity ([limits.ts](../apps/server/src/limits.ts)); request bodies up to 64 KiB and WebSocket messages up to 16 KiB; a per-connection message limit that drops and then closes floods; at most 32 topics per connection; bounded caches; no input can throw outside the error handler; regular expressions on user input checked by CodeQL (two ReDoS alerts fixed in 0.15.0).
- **Left:** one small server: a large distributed attack that passes Cloudflare, or a costly path not yet limited, can still slow it down.

### 5. Cross-site attacks (CSRF, cross-site WebSocket, clickjacking, XSS)

- **Likelihood:** medium. **Impact:** medium.
- **Guards:** writes require a JSON content type and the site's own `Origin`; the WebSocket requires a session and the same origin; strict CSP (`default-src 'self'`, scripts only from the site and its analytics, `base-uri 'none'`, `connect-src 'self'`); no framing (`frame-ancestors`, `X-Frame-Options: DENY`) except by Discord for the Activity; Preact escapes text, and the board escapes every value it writes as HTML (`escape.ts`); long pages use a small Markdown subset of our own, with links only to the site's pages and known addresses.
- **Left:** an escaping mistake in new code; the Discord exception relies on Discord's own domains.

### 6. Server compromise and leaked secrets

- **Likelihood:** low. **Impact:** high (every account and the data).
- **Guards:** the app runs in a container as a non-root user with a health check; secrets live only in environment files on the server, never in the repository; secret scanning and push protection on GitHub; SQL only with bound parameters; push notifications go only to the browsers' push services, over HTTPS and without redirects, so a subscription cannot make the server reach another host; database backups are encrypted before they leave the server.
- **Left:** a flaw in Node, the operating system or the container runtime between their release and our update (Dependabot and the Trivy scan of the image shorten that window).

### 7. Tampering with the repository or releases

- **Likelihood:** low. **Impact:** high.
- **Guards:** rulesets on `main` (pull requests, required checks, linear history, signed commits) and on release tags (no moving or deleting them); immutable releases with signed attestations (`gh release verify`); tags and releases created only by CI from the changelog; every commit signed off under the DCO; the GitHub organization requires two-factor authentication ([GOVERNANCE.md](../GOVERNANCE.md)).
- **Left:** a single maintainer with admin rights: a takeover of that account could bypass the rulesets.

### 8. Abuse of moderator powers

- **Likelihood:** low. **Impact:** medium.
- **Guards:** the role is set only with the server command, never from the site; moderators cannot act on each other; every action is logged with its reason.
- **Left:** with one moderator, nobody else reviews the log today.

### 9. Privacy leaks

- **Likelihood:** low. **Impact:** low to medium.
- **Guards:** no email address or real name is collected; players can export their data and delete their account; analytics are Cloudflare's, without cookies; the privacy page lists what is stored and why.
- **Left:** game records and usernames are public by design.

## Follow-up

- Watch the cheating reports: if they grow, consider automatic signals for moderators before any prize is awarded.
- Consider checking new passwords against known leaks without sending them out (k-anonymity range queries).
- Add a second maintainer or moderator when someone fits, so actions can be reviewed and admin access does not rest on one account.
