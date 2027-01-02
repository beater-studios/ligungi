# AGENTS.md

Guidance for AI coding agents working on ligungi. `CLAUDE.md` is a symlink to this file. Humans should read [CONTRIBUTING.md](CONTRIBUTING.md); everything there applies to agents too.

## Project

ligungi is a lichess-style site to play Gungi (the HUNTER×HUNTER board game) with the official 2022 rules. TypeScript monorepo with npm workspaces:

| Path | What it is |
|---|---|
| `packages/@ligungi/engine` | Rules engine, no dependencies. Shared by browser and server. |
| `packages/@ligungi/board` | Framework-free DOM board (like chessground). |
| `packages/@ligungi/bot` | Computer opponent, runs in a Web Worker, with a mate search for the lessons, the analysis and the puzzle generator. |
| `packages/@ligungi/content` | Lessons, practice positions and puzzles, with the rules each one is judged by. |
| `packages/@ligungi/protocol` | Types, validation and error codes shared by server and site. |
| `apps/server` | Node 24 server: `node:http`, `ws`, `node:sqlite`. |
| `apps/web` | Preact site with lila's (lichess) markup and styles. |
| `ports` | ligungi on machines that cannot run the site, each port in a folder of its own outside the workspaces. `ports/conformance` holds the vectors every port's engine is checked against, `ports/content` the site's puzzles, lessons, practice positions and texts for learning as the ports carry them, `ports/core` the rules, a computer opponent and the judging of the puzzles and the lessons in C that the ports share (`make -C ports/core test`), `ports/gameboy` the test ROMs that prove them on a Game Boy, and `ports/ds` the game for the Nintendo DS and DSi (`make -C ports/ds check` plays it on a computer). |

Read [docs/architecture.md](docs/architecture.md) before structural changes, [docs/rules.md](docs/rules.md) before touching game logic and [docs/api.md](docs/api.md) before changing routes or messages.

## Commands

```sh
npm install
npm run dev                      # server :4000 + Vite :5173
npm run typecheck                # all workspaces and scripts/
npm test                         # all workspaces (vitest) and scripts/ (node --test)
npm test -w @ligungi/engine      # one workspace
npm run coverage                 # statement coverage per workspace (@vitest/coverage-v8)
npm run build                    # builds apps/web/dist
npm run format                   # formats the code with Prettier (format:check only checks)
npm run a11y:browser             # WCAG checks in headless Chrome, after npm run build
npm run conformance              # writes ports/conformance again, after a change to the rules or to the computer's search
npm run content                  # writes ports/content again from the site's puzzles, lessons and texts, after a change to them
```

Node and npm versions are enforced (`.nvmrc`, `engines`, `devEngines`, `engine-strict`). Never use `--force`, `--ignore-engines`, `--dangerously-allow-all-scripts` or similar flags to get past an install error.

A change is not done until `npm run typecheck`, `npm test`, `npm run build` and `npm run format:check` pass. CI runs the same checks plus `npm audit --omit=dev --audit-level=high`, `npm run lint:lockfile` (every package from the npm registry over HTTPS, with an integrity hash), CodeQL (`.github/workflows/codeql.yml`) and vet, which flags malicious packages, serious vulnerabilities and licenses that cannot be combined with the AGPL (`.github/workflows/vet.yml`, policy in `.github/vet/policy.yml`). Pull requests into `main` need `check`, `audit`, `vet`, both CodeQL `analyze` jobs, `verify` (the actions lockfile), `zizmor`, `actionlint`, `dco` (every commit signed off, `dco.yml`), `reuse` (every file has its copyright and license) and `coverage` (each workspace's coverage floor, `npm run coverage`) and `a11y` (WCAG checks in a real browser, `npm run a11y:browser`) to pass. Other workflows: zizmor and actionlint (`zizmor.yml`), the actions lockfile check (`actions-lock.yml`), hadolint and a Trivy scan of the built image (`docker.yml`, on every pull request; its `publish` job on `main` pushes the image to `ghcr.io/beater-studios/ligungi` with a build provenance attestation, the deploy runs only that image, and its weekly `published` job scans the one in production), the weekly check of the tools pinned by hand (`tools.yml`), OpenSSF Scorecard (`scorecard.yml`), and the ports' C code built with Clang and GCC, for the Game Boy with GBDK and for the Nintendo DS with BlocksDS, and run against the conformance vectors when something under `ports/` changes (`ports.yml`; GBDK and the PyBoy and DeSmuME emulators are pinned by hash there and in each port's `test/requirements.txt`, with a line each in `tools.yml`, and the BlocksDS image in `.github/tools/Dockerfile`). CodeRabbit reviews pull requests with the instructions in `.coderabbit.yaml`; keep them in line with this file.

## Game rules

- `docs/rules.md` is the source of truth. If code and spec disagree, one of them is wrong: fix it, do not paper over it.
- Source priority: official rulebook > official Universal Music FAQ > everything else. Never use pre-2022 fan rules, gungi.io or Komugi behavior as a source when they differ from the rulebook.
- Do not change a rule without a cited source. Record any interpretation in section 11 of `docs/rules.md`.
- Every rule change needs tests in `packages/@ligungi/engine/test`, ideally reproducing a rulebook or FAQ example.
- Every rule change also writes the conformance vectors again (`npm run conformance`, see `ports/conformance/README.md`): they are what the ports are checked against, and `scripts/conformance/vectors.test.ts` fails until they match the engine. Never edit them by hand. A change to the search or the weights of the computer's levels 4 and 5 (`packages/@ligungi/bot/src/search.ts`, `eval.ts`) writes them again too: `ports/conformance/computer` has what that search answers, and `scripts/conformance/computer.test.ts` fails until it matches. The same goes for what makes a position valid (`packages/@ligungi/engine/src/validate.ts`) and for the mate search (`packages/@ligungi/bot/src/mate.ts`, `findMate` in `apps/web/src/pages/analysis/mateSearch.ts`), with `ports/conformance/analysis` and `scripts/conformance/analysis.test.ts`.
- Settled decisions (do not revisit without the maintainer): moves that expose your own Marshal are not offered and having no safe move is a loss; betrayal is all or nothing (partial betrayal is a casual-only option) and also works on an own-topped tower with enemy pieces below; White always moves first in rated games (the rulebook draws who starts, but every mode is symmetric, so we follow the chess convention; casual games can draw it as an unofficial rule; see section 11 of `docs/rules.md`); the draft follows the rulebook (second player's "done" ends it), with "free draft" and the other draft variants as casual-only options.

## Conventions

- All code is in English: file names, identifiers, database schema, routes, environment variables, log messages. Only user-facing text is translated.
- Write comments only for a why that the code does not make clear, in English. The exception is the SPDX license header every source file starts with (see "License headers" in CONTRIBUTING.md), checked by `npm run lint:headers`.
- Strict TypeScript with `exactOptionalPropertyTypes`. Avoid `any` and unchecked casts.
- Repository docs (README, `docs/`, templates) are in English. In Markdown, do not hard-wrap paragraphs and do not use em or en dashes.

### Dependencies

- `.npmrc` enforces exact versions (`save-exact`), a 7-day release age (`min-release-age`), no install scripts (`ignore-scripts`) and registry-only packages. Never override these settings.
- Ask before adding any dependency. Prefer Node built-ins and the existing stack. Each workspace declares the tools it uses (`typescript`, `vitest`), with exact versions.
- The Node version is pinned in `.nvmrc` and the Dockerfile image, and the `engines` floor is the latest patched release. When a Node security release comes out, bump all three together.
- The Dockerfile image is pinned by tag and digest (`node:<version>-alpine@sha256:...`); keep both parts when changing it, so Dependabot still sees the version, and never pin by digest alone. Container images run in workflows (`docker run`) are pinned the same way, in `.github/tools/Dockerfile`, where Dependabot sees them: a workflow asks `.github/tools/image.sh <name>` and never names one itself. A tool pinned anywhere else gets a line in `tools.yml`.
- Workflow actions use a full version tag (`actions/checkout@v7.0.1`) and are locked to exact commits, transitive dependencies included, in `.github/workflows/actions.lock`, which the runner checks at the start of every job. When you change a workflow or an `action.yml`, run `gh actions-lock` in the same change and commit the lockfile with it. Never edit `.github/workflows/actions.lock` by hand, never use `--accept-moved`, and treat a changed `owner_id` or `repo_id` in the lockfile as blocking until investigated.
- Workflows keep `permissions: contents: read` at the top and grant more only to the job that needs it; every job has `timeout-minutes`, checkout uses `persist-credentials: false`, event data never goes straight into `run:` (pass it through `env:`), and pull requests run with `pull_request`, never `pull_request_target`.
- The Docker image runs as a non-root user (`USER 1000:1000`) with a `HEALTHCHECK`; keep both.

### Server

- Node runs the TypeScript source directly (type stripping), so use only erasable syntax: no `enum`, `namespace` or constructor parameter properties.
- Runtime dependencies stay minimal (only `ws`). Do not add one without asking.
- Errors are stable codes from `packages/@ligungi/protocol/src/errors.ts` (`HttpError(code)`, WebSocket `{ t: 'error', code, message }`). Each code has one HTTP status, in `ERROR_STATUS` (`apps/server/src/errors.ts`). Add new codes there, with their English message both in `ERROR_MESSAGES` and in `apps/web/src/i18n/locales/en.json` (`errors`), the same text (a test checks it).
- SQL always uses bound parameters. Never interpolate user input into SQL.
- Writes that belong together go through `transaction` (`db.ts`), and those made with a new game through `Games.together`; tell players only after it. Work over every game runs with `inSlices`.
- Schema changes are new entries appended to `MIGRATIONS` in `apps/server/src/db.ts`. Never edit an existing migration.
- Do not weaken the security checks: JSON content type and same-origin for writes, origin check on WebSocket, and the headers in `app.ts` (CSP, `X-Frame-Options`, `Permissions-Policy`, HSTS behind HTTPS), the `__Host-sid` session cookie (`auth.ts`), and the rate limits (defined in `limits.ts`, applied in `routes/`).

### Web

- Styles: `apps/web/vendor/lila` is lila's SCSS copied unmodified (see its `NOTICE.md`). Never edit it. Our own styles go in the partials under `apps/web/src/styles/ligungi/` (one per area, imported in order by `styles/ligungi.scss`; a new area gets its own partial), using lila's theme variables so light and dark themes both work.
- Screens reuse lila's markup and class names so the vendored CSS applies. lila's custom tags (`i5d`, `bo3`, `app`, `z7yx`, `qzm`, `move`, `index`, `group`, `rating`, `name`, `line`, and the tree view's `interrupt`, `lines`, `branch`, `comment`, `inline`, `shapes`, `glyph`) must be written in lowercase and declared in `src/lila-elements.d.ts`.
- Never hardcode user-facing text. Use `useT()` and the locale files in `src/i18n/locales/` (ICU MessageFormat in nested JSON). `en.json` is the source of the keys and of the `Messages` type; a message with arguments, `<tag>` markup or one item per line is also declared in `src/i18n/schema.tsx` (arguments in the order the code passes them), and `test/i18n.test.tsx` checks both agree. Add the pt and es texts too; other languages come from volunteers (pull requests now, Weblate once the project qualifies, see `docs/roadmap.md`), and any missing or invalid translation falls back to English per message. Never write translations for a language other than pt and es, and never put logic in messages that ICU plural or select cannot express: split the message and join the parts in code.
- Long-form page content (about, FAQ, contact, other platforms, friendly sites, mentions, press kit, terms, privacy, rule sources, the rules questions of `/learn`) lives in `src/i18n/content/<lang>/<page>.md`, in the Markdown subset of `src/i18n/content/markdown.tsx`, read through `usePage()`. English is the source, and a page missing or invalid in a language falls back to English. Links name a page of the site (`/learn`) or a key of `LINKS`, never a raw address. The news for players (`/news` and the home page's card) are one file per version, `src/i18n/content/<lang>/news/<version>.md` (`# title`, one sentence for the card, a list of highlights), listed in `RELEASES` in `src/news/news.ts`: a version bump with something players will notice adds one, in en, pt and es, with the version and date of `CHANGELOG.md` (a test checks them). Shared external links and the repository URL (`SOURCE_URL`, set by `VITE_SOURCE_URL`) live in `src/i18n/content/shared.tsx` and `src/source.ts`; never hardcode them elsewhere.
- Data from the server is loaded with `useLoad` (`src/core/load.ts`) or `Loaded`, and a failure is shown with `LoadError`, never as an empty list or swallowed; an action that can fail (a button that posts) says why. Compare start times and deadlines with `serverNow()` (`src/core/serverClock.ts`), never `Date.now()`.
- Piece names come from `usePieceNames()` and board labels from `t.board`, so they follow the chosen language.
- Public pages are prerendered for crawlers (see "Search engines" in `docs/architecture.md`). A new page is registered in `src/routes.tsx` with `pageOnDemand`, so its code is a file of its own (see "Code on demand" there). A new public page goes in `PAGES` in `src/seo.ts` with its title and description in `t.seo`; code that runs while modules load or render must not assume a full browser (the prerender only shims a few globals).
- Forms are built only with the components in `src/components/ui.tsx` (Field, FieldRow, Select, Checkbox, RadioGroup, OptionCards, SubmitButton, SaveBar, Disclosure). The `/design` page (development only, with `npm run dev`; it is not in the production build) shows every component, color token and pattern; check it before building a screen and add new patterns there.
- The card beside the board (games, the computer, puzzles, practice, Streak, Storm, Racer, analysis, studies) is built only with `src/components/SideCard.tsx` (SideCard, SideHead, SideTask, SideBlock, SideProgress, SideLinks), the look of the game's card: every child is a block, since the card itself has no padding. Never put content straight into `.ligungi-game-info`.
- For UI changes, check both themes and at least two languages.
- A new screen, or a change to how one is played or read, updates the screen map in [docs/accessibility.md](docs/accessibility.md) (what the planned blind mode will need there) and follows its checklist.

### Ports

- [ports/features.md](ports/features.md) says what each port has of the site. A change that gives the site something new for players (a page, a way to play, a setting, a rule option) adds its row there in the same change, `pending` in each port, or `no` with the reason where the machine cannot have it. A change to how something works on the site turns the cell of each port that has it to `partly`, saying what the port lacks now. A change to a port updates its own cells.
- The ports carry the site's puzzles, lessons, practice positions and texts for learning as the files of `ports/content`, with every right answer worked out by the site's own judge. A change to the puzzles (`packages/@ligungi/content/src/puzzle-data.ts`), the lessons (`lessons.ts`), the practice positions (`practice.ts`), how any of them is judged (`judge.ts`, the mate search of `@ligungi/bot`), or an English, Portuguese or Spanish message of the parts of the locale files a port carries (`SECTIONS` in `scripts/content/texts.ts`: the texts for learning, the casual rule options, the short names of the pieces, the achievements a player earns alone and the names of the themes, piece shapes, piece colors and holiday looks) writes them again with `npm run content` (see `ports/content/README.md`), and `scripts/content/puzzles.test.ts` and `lessons.test.ts` fail until they match. Never edit them by hand. A text with a character the Nintendo DS has no picture of fails that port's test until its letters are drawn again (`ports/ds/README.md`).
- When work on a port starts again, read `CHANGELOG.md` from the version that file gives for the port to the current one, bring its tables up to date and move the port's version.

## Assets and legal

- License: AGPL-3.0-or-later. Any new asset (image, font, sound, code) must be AGPL-compatible.
- The repository follows the REUSE specification: a file from elsewhere, or with a license other than the project's, gets an annotation in `REUSE.toml` (its copyright and SPDX license) and its license text in `LICENSES/` (`reuse download <id>`), next to the README that says where it comes from. CI runs `reuse lint`.
- Never add HUNTER×HUNTER artwork, logos or depictions of its characters (images, likenesses, their story), nor the lichess name, logo or favicon. A name that is also an ordinary word may be used on its own, as Komugi ("wheat" in Japanese) for a computer opponent, but never together with the character's image or the series' branding.
- `references/` holds third-party material and is git-ignored except its README. Never commit its content.

## Planning

- `docs/backlog.md` lists candidate work (ideas, gaps, features seen on other lila-based sites). Only items the maintainer confirms move to `docs/roadmap.md`. Never move an item to the roadmap on your own.

## Versions

- One version for the whole project, in the root `package.json` (semver). Do not bump it unless asked; add user-visible changes under `[Unreleased]` in `CHANGELOG.md`.
- A minor release reviews [docs/security-assessment.md](docs/security-assessment.md) (new entry points, new kinds of data, who can do what) and updates the version and the date at its top.
- Tags and GitHub releases are published by the `release` job in `ci.yml` (`scripts/release.ts`) from the commit that moves `[Unreleased]` to a new version and bumps `package.json` (or the first later one whose checks passed); never create them by hand. The newest version in `CHANGELOG.md` must match `package.json`, or the job fails. Each release carries the game for the Nintendo DS built from its commit (`ligungi-ds.zip`, packed by `make -C ports/ds dist`), with its build provenance. A change players of a port will notice goes under `[Unreleased]` too, in a section named after the port (`### Nintendo DS`), after the site's.

## Git

- Commit messages follow the Karma convention, `type: description` or `type(scope): description`, with a short description and no body.
- Every commit is signed off (`git commit -s`, the Developer Certificate of Origin in `DCO`); the `dco` check requires it on pull requests.
- Do not add AI attribution (`Co-Authored-By` trailers or session links) to commits or pull requests.
- `main` keeps a linear history and takes only signed commits: pull requests are squash-merged (GitHub signs that commit), and a maintainer pushing directly signs their commits.
