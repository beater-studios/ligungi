# Security assessment

The threat model and assurance case of ligungi: its attack surface and critical paths, what could go wrong, how likely and how harmful each problem is, what already guards against it and what risk is left. It covers the released software (the site, the server and the packages in this repository), the way it is built and released, and the public deployment at https://ligungi.org.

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

## Attack surface and critical paths

The code where a mistake would hurt most, what an attacker controls there and what keeps it safe. A change to any of these paths gets a security look in its review, and tests for the guard it touches.

| Path | What an attacker controls | What keeps it safe | Code |
|---|---|---|---|
| Game chat | Messages of up to 140 characters, between two accounts of players 18 or older | Plain text with control and direction characters removed, never a link; read and written only by the two players, checked by account; 15 messages per minute, ready-made phrases only for accounts under 7 days old, mute, a setting that turns it off, reports; a chat with signs of a crime against a child is set apart by a server command only, with no route that reads it or tells the players | `apps/server/src/chat.ts`, `chatHold.ts`, `routes/chat.ts`, `packages/@ligungi/protocol/src/chat.ts` |
| Request handling | Method, path, headers, cookies, body | Body limit of 64 KiB, JSON only for writes, same `Origin`, every handler wrapped so no input throws past the error handler, security headers on every response | `apps/server/src/http.ts`, `apps/server/src/app.ts` |
| Sign-in, sign-up, sessions | Usernames, passwords, TOTP and recovery codes, the session cookie | scrypt, per-IP and per-account limits, single-use codes, two-step secrets encrypted and session tokens hashed at rest, session rotation, `__Host-` cookie | `apps/server/src/auth.ts`, `login-guard.ts`, `seal.ts`, `two-factor.ts`, `totp.ts`, `routes/auth.ts`, `routes/guards.ts`, `limits.ts` |
| Account changes and deletion | Password, profile texts, data export requests | Current password required for sensitive changes, length and format checks in the protocol package, export rate limit | `apps/server/src/routes/account.ts`, `packages/@ligungi/protocol` |
| Live play over WebSocket | Every message: moves, subscriptions, seeks, challenges | Same origin and a session to connect, 16 KiB messages, per-connection message limit, 32 topics, a move is applied only by its player on their turn and only if the engine finds it legal | `apps/server/src/ws.ts`, `hub.ts`, `room.ts`, `packages/@ligungi/engine` |
| Game rules | Any move or position sent, FEN in studies and the editor | The engine validates every move and position (`positionProblems`, `phaseProblems`) before the server accepts it; property-based tests | `packages/@ligungi/engine/src` |
| Ratings, Arena, puzzles | Results, timing, Puzzle Racer answers | Results come only from the server's own game state; puzzle answers are checked on the server, against the winning moves stored with each puzzle | `apps/server/src/glicko.ts`, `arenas.ts`, `racer.ts`, `puzzles.ts` |
| Push subscriptions | Endpoint and keys of a subscription | Only HTTPS addresses on the browsers' push services, no redirects, a timeout, keys checked by length and alphabet in linear time | `packages/@ligungi/protocol/src/push.ts`, `apps/server/src/push.ts`, `routes/push.ts` |
| Discord Activity | Requests through Discord's proxy, the OAuth code | Discord origins accepted only while the Discord variables are set, separate rate limits, the code exchanged on the server | `apps/server/src/discordActivity.ts`, `discord.ts`, `routes/discordActivity.ts` |
| Moderation | Reports from players; moderator actions | Moderators set only from the server's command line, reasons logged, no action on another moderator | `apps/server/src/moderation.ts`, `routes/moderation.ts`, `cli.ts` |
| Networks of accounts | The client address (through `TRUST_PROXY`) | Only an HMAC-SHA256 under `IP_HASH_KEY`, a key kept out of the database, is stored, never the address; IPv6 by its /64; Discord's shared proxy skipped; rows swept after 30 days unseen; moderators get the accounts sharing one, never the hash | `apps/server/src/networks.ts`, `routes/moderation.ts` |
| Fair play signals | The page's `signals` messages (counts and exemptions), the time each move arrives, refused requests for Komugi's files during a tournament (address, user agent, session) | Page reports kept only from a player of the game on their own turn in a rated live game in progress, at most one a second, totals that only grow and are capped, never a reply; think times from the server's own clock; a Komugi try keeps only the keyed network hash, a coarse browser family and the account, at most once per network, account and tournament every 5 minutes; swept after 90 and 30 days; moderators never get a hash | `apps/server/src/room.ts`, `game-signals.ts`, `komugi-tries.ts`, `routes/moderation.ts` |
| Database | Everything stored from the paths above | Bound parameters only, append-only migrations | `apps/server/src/db.ts` |
| The site in the browser | Texts other players wrote (names, profiles, chat, studies) | Preact escaping, the board's `escape.ts`, CSP, a Markdown subset with links only to known pages | `apps/web/src`, `packages/@ligungi/board/src` |
| Service worker | Push payloads | The payload carries only a kind, a path on the site, a name and a game mode, turned into text by the site's own messages | `apps/web/scripts/sw.js` |
| Build and release | Pull requests, dependencies, actions | Required checks, locked actions, read-only tokens except the release job, releases only from `main` after `check` and `audit` | `.github/workflows/`, `scripts/release.ts` |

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
- **Guards:** scrypt password hashes, upgraded on login; per-IP limits on sign-in and sign-up, and limits per account on wrong passwords and codes, from one address and from all of them; optional two-step verification (TOTP, each code works once, secrets encrypted under a key kept out of the database, hashed recovery codes); session tokens and the links sent by email are stored only as hashes; the `__Host-sid` cookie is `HttpOnly`, `Secure` and `SameSite=Lax` (`SameSite=None; Partitioned` only for the Discord Activity) and is rotated on sign-in; a new password ends the other sessions, the links sent by email and the sign-in through a linked Discord account; the owner is told by email of a change of address and of a linked Discord account; HSTS; suspended accounts lose their sessions at once.
- **Left:** passwords reused from other sites are not checked against known leaks; two-step verification is optional.

### 4. Denial of service

- **Likelihood:** medium. **Impact:** medium (the site and live games stop).
- **Guards:** Cloudflare in front; rate limits on writes, searches, exports, reports and the Activity ([limits.ts](../apps/server/src/limits.ts)); request bodies up to 64 KiB and WebSocket messages up to 16 KiB; a per-connection message limit that drops and then closes floods; at most 32 topics per connection, 10 connections per session and 100 per network, and 1 MiB waiting to be read per connection; bounded caches; no input can throw outside the error handler, and a failure in a timer or a WebSocket message is logged without ending the process; regular expressions on user input checked by CodeQL (two ReDoS alerts fixed in 0.15.0).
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

## Assurance case

Why the security requirements in [SECURITY.md](../SECURITY.md) and this document hold. The claim: ligungi keeps accounts, games and players' data safe from the threats above, as far as the residual risks listed with each one allow. It rests on four arguments: the trust boundaries are known and every one is guarded, the design follows secure design principles, the common implementation weaknesses are ruled out one by one, and all of this is checked continuously.

### Trust boundaries

| Boundary | What crosses it | Treated as | Guard |
|---|---|---|---|
| Browser to server, over the internet and through Cloudflare | HTTP requests, WebSocket messages, cookies | Untrusted | TLS 1.3 only, same `Origin` and a JSON body for writes, a session for the WebSocket, size and rate limits, validation in `packages/@ligungi/protocol` and the engine before anything is applied |
| Discord's proxy to server (Activity) | The same, from Discord's own origin | Untrusted | Accepted only while the Discord variables are set, its own rate limits, the OAuth code exchanged on the server |
| Server to outside services (push services, Discord API) | Outgoing requests and their answers | Answers untrusted | Only allowlisted HTTPS hosts, certificates verified by Node, no redirects, timeouts, answers parsed and checked |
| Server to database | SQL | Trusted store, untrusted values | Bound parameters only, migrations append-only, the file only inside the container |
| Page to its workers (the computer, the service worker) | Positions and moves, push payloads | Same origin, but payloads are data | Workers come only from the site (`worker-src 'self'`); a push carries a kind, a path on the site, a name and a mode, turned into text by the site's own messages |
| Operator to server | The command line, environment secrets | Trusted, maintainer only | Run on the server itself; moderators are set only there; secrets never in the repository ([GOVERNANCE.md](../GOVERNANCE.md)) |
| Contributors to repository and CI | Pull requests, dependencies, actions | Untrusted until reviewed | Required checks, read-only workflow tokens, locked actions, signed commits, the release job only on `main` |

### Secure design principles

The principles of Saltzer and Schroeder, as the Best Practices criteria list them:

- **Economy of mechanism:** one runtime dependency on the server (`ws`), Node's own HTTP, crypto and SQLite, a rules engine with no dependency.
- **Fail-safe defaults:** a request is refused unless every check passes; the CSP starts from `default-src 'self'`; unknown WebSocket topics, unknown push hosts and invalid positions are refused, not ignored.
- **Complete mediation:** every write goes through the same session, origin and content type checks, and every move through the engine on the server, never the client's word.
- **Open design:** the code, this assessment and the protocol are public; nothing relies on being hidden.
- **Separation of privilege:** moderator powers come only from the server's command line; turning off two-step verification needs the password and a code.
- **Least privilege:** the app runs in its container as a non-root user; workflow tokens are read-only except the release job; moderators cannot act on each other.
- **Least common mechanism:** reads that need no session get a throwaway one; each connection has its own limits.
- **Psychological acceptability:** no email address needed, an account optional, two-step verification with any authenticator app, security that does not get in the way of playing.
- **Input validation with allowlists:** usernames, profile links, positions, moves, push endpoints and keys are checked against what is allowed, not against what is forbidden.

### Common implementation weaknesses

The OWASP Top 10 (2021), with the related CWE Top 25 entries:

| Weakness | Why it does not apply |
|---|---|
| Broken access control (A01; CWE-862, CWE-863) | Every route that needs an account calls the guards in `routes/guards.ts`; a move is applied only for the player whose seat and turn it is; private studies never reach a moderator |
| Cryptographic failures (A02; CWE-327) | TLS 1.3 only and HSTS; scrypt for passwords with their parameters stored; two-step secrets and Discord tokens encrypted with AES-256-GCM; random ids and codes from Node's CSPRNG with no bias; Web Push encrypted per RFC 8291 |
| Injection (A03; CWE-89, CWE-79, CWE-78) | SQL only with bound parameters; no shell command anywhere in the server; Preact escapes text and the board escapes the HTML it writes; the CSP refuses inline scripts and `<style>` elements |
| Insecure design (A04) | This threat model, reviewed at each minor release |
| Security misconfiguration (A05) | Security headers set in one place (`app.ts`) and checked by `security.test.ts`; Mozilla Observatory A+ |
| Vulnerable and outdated components (A06; CWE-1104) | `npm audit`, `npm audit signatures`, vet and Dependabot on every change, with the deadlines in SECURITY.md |
| Identification and authentication failures (A07; CWE-287, CWE-307) | Per-IP and per-account limits on sign-in, optional TOTP with single-use codes, `__Host-` session cookie rotated at sign-in |
| Software and data integrity failures (A08; CWE-494) | Lockfile integrity and registry signatures, actions locked to commits, signed commits on `main`, releases with signed attestations and an SBOM |
| Security logging and monitoring failures (A09) | Every moderator action logged with its reason; uptime monitoring; code scanning alerts reviewed against the deadlines in SECURITY.md |
| Server-side request forgery (A10; CWE-918) | The only outgoing requests built from user input are push sends, limited to the browsers' push services, over HTTPS, without redirects |
| Path traversal (CWE-22) | Static files are resolved inside the site's folder and refused if they would leave it or contain a null byte |
| Uncontrolled resource consumption and ReDoS (CWE-400, CWE-1333) | Body and message size limits, rate limits, bounded caches, and CodeQL on every change (two ReDoS alerts found and fixed in 0.15.0) |
| Prototype pollution (CWE-1321) | Cookies are read into a `Map` and lookups use `Object.hasOwn`, so names like `__proto__` are plain keys |

### Evidence that it keeps holding

The required checks on every change (tests, including `security.test.ts`, CodeQL, the dependency scans, zizmor, the DCO and REUSE checks), the code scanning alerts, the Trivy scan of the image, the public scores (OpenSSF Scorecard, Best Practices, Mozilla Observatory, internet.nl) and this document's review at each minor release.

## Follow-up

- Watch the cheating reports: if they grow, consider automatic signals for moderators before any prize is awarded.
- Consider checking new passwords against known leaks without sending them out (k-anonymity range queries).
- Add a second maintainer or moderator when someone fits, so actions can be reviewed and admin access does not rest on one account.
