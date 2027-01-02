# Contributing to ligungi

Thanks for wanting to help. Bug reports, rule corrections, translations and code are all welcome.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs and ideas:** open an issue using one of the templates. For anything larger than a small fix, open an issue first so we can agree on the approach before you write code.
- **Security issues:** never open a public issue. Follow [SECURITY.md](SECURITY.md).
- **Rules:** the game follows the official 2022 rules. Read [docs/rules.md](docs/rules.md) before proposing a rule change (see [Rules](#rules) below).

## Setup

Requires Node 24.24.0 or newer and npm 11.19 or newer (the exact version is in [.nvmrc](.nvmrc); with nvm, run `nvm use`).

```sh
npm install
npm run dev        # server on :4000 and site on http://localhost:5173
```

Before opening a pull request, make sure these pass. CI runs the same checks, plus CodeQL, a scan of the dependencies with [vet](https://github.com/safedep/vet), a scan of the Docker image with Trivy and checks of the workflows (zizmor, actionlint and the actions lockfile), the license of every file ([REUSE](https://reuse.software/)), the coverage floor of each workspace (`npm run coverage`, see [Tests](#tests)), and CodeRabbit may leave review comments:

```sh
npm run typecheck
npm test
npm run build
npm run format:check   # npm run format fixes it
```

[docs/architecture.md](docs/architecture.md) explains how the packages fit together and [docs/api.md](docs/api.md) documents the API. [docs/accessibility.md](docs/accessibility.md) maps what each screen will need for screen readers: update it when you add a screen or change how one is played or read.

## Tests

Each workspace has a [Vitest](https://vitest.dev/) suite in its `test/` folder: the rules engine (with property-based tests), the board, the computer, the lessons, practice positions and puzzles (each one is solved and checked), the protocol, the server (routes, WebSocket, security checks, push, the Arena) and the site (components, translations, accessibility, prerendered pages). Run them all with `npm test`, one workspace with `npm test -w @ligungi/engine`, or in watch mode with `npx vitest` inside a workspace. `npm run coverage` measures, per workspace, how much of `src` the tests run (statements, branches and functions), with `@vitest/coverage-v8`. Each workspace's `coverage` script has a floor (`--coverage.thresholds.statements`) and fails below it, in CI too: when your change raises the coverage, raise the floor to the new whole number; never lower it.

The site's screens are tested with the whole site mounted in jsdom against a fake server: [apps/web/test/support/site.tsx](apps/web/test/support/site.tsx) opens a page as a player (`openSite`), the server answers the routes the test sets (`server.get('/api/games/:id', ...)`), takes what the site sends over the WebSocket (`server.sent('resign')`) and pushes messages to it (`server.push(...)`). Each answer of the fake server is written with `satisfies` and its protocol type (`{ ... } satisfies GameView`), so the test data has the shape the real server sends; example data with the protocol's types is in [fixtures.ts](apps/web/test/support/fixtures.ts), and [gamePage.test.tsx](apps/web/test/game/gamePage.test.tsx) shows a complete example. A failing test prints its file, its name and how the actual value differs from the expected one; the run passes only when every test does.

CI runs the whole suite in the `check` job on every pull request and every push to `main`, and a pull request cannot be merged until it passes.

Every change to how the software behaves adds or updates tests: a new feature gets tests of what it does, a bug fix gets a test that fails without the fix, and a rule change gets an engine test that reproduces the rulebook or FAQ example. Changes only to texts, styles or documentation need none.

## Rules

[docs/rules.md](docs/rules.md) is the source of truth for the engine: if the code and the document disagree, one of them is wrong.

- Sources, in order of authority: the official rulebook, then the official Universal Music FAQ, then everything else (other engines, sites, fan rulesets). Pre-2022 fan rules are not used.
- A rule change must cite its source (rulebook page or FAQ question) in the issue or pull request.
- When a rule is ambiguous and we pick an interpretation, record it in section 11 of [docs/rules.md](docs/rules.md).
- Every rule change needs engine tests in `packages/@ligungi/engine/test`, ideally reproducing the rulebook or FAQ example.
- A rule change also writes the conformance vectors again with `npm run conformance` (it takes about a minute): they are what the ports in `ports/` are checked against, and the tests fail until they match the engine. So does a change to the search or the weights of the computer's levels 4 and 5, or to the mate search (`packages/@ligungi/bot`), which the ports that carry them are checked against too. See [ports/conformance/README.md](ports/conformance/README.md).

## Code conventions

- **TypeScript, strict.** All code is in English: file names, identifiers, database schema, routes, environment variables and log messages.
- **Comments only when needed**, to explain a why that the code does not make clear, and always in English.
- **Server syntax:** the server runs TypeScript directly on Node (type stripping), so it uses only erasable syntax: no `enum`, `namespace` or constructor parameter properties.
- **Dependencies:** [.npmrc](.npmrc) pins exact versions, only installs releases at least 7 days old, never runs dependency install scripts and only accepts registry packages. Do not bypass these settings. A new dependency must work without install scripts and needs a reason in the pull request.
- **Workflows:** actions are locked in `.github/workflows/actions.lock`. If you change a file in `.github/workflows/`, run `gh actions-lock` (from the GitHub CLI extension `github/gh-actions-lock`) and commit the updated lockfile in the same change; never edit it by hand.
- **Server dependencies:** the server has a single runtime dependency (`ws`). Discuss in an issue before adding another one, since each dependency is more surface to keep secure.
- **Text shown to users** goes through the locale files in `apps/web/src/i18n/locales/`, one JSON file per language in [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/). `en.json` is the source: a new text is a new key there, and a text that takes arguments (`{name}`, a plural, a select or a `<tag>` around a link) is also declared in `apps/web/src/i18n/schema.tsx`, with its arguments in the order the code passes them. Add the Portuguese and Spanish texts too when you can; otherwise leave them to the translators, and the site shows English until then.
- **Server errors** are stable codes in `packages/@ligungi/protocol/src/errors.ts`, translated by the site. Never send free-form error text that the client has to display.
- **UI components:** forms use the shared components in `apps/web/src/components/ui.tsx`. Run the site with `npm run dev` and open `/design` to see every component, color and pattern before building a screen; the page exists only in development and is not in the production build.
- **Look and feel:** the site reuses lichess's styles. The SCSS in `apps/web/vendor/lila` is copied unmodified from lila (see its `NOTICE.md`). Our own styles live in the partials under `apps/web/src/styles/ligungi/`, one per area, imported in order by `apps/web/src/styles/ligungi.scss`.
- **Assets:** never add HUNTER×HUNTER artwork, logos or depictions of its characters, nor the lichess name, logo or favicon. A name that is also an ordinary word (such as Komugi, "wheat" in Japanese) may be used on its own, never with the character's image or the series' branding. Any new asset (image, font, sound) must have a license compatible with the AGPL. The repository follows [REUSE](https://reuse.software/): a file from elsewhere is declared in [REUSE.toml](REUSE.toml) with its copyright and license, with the license text in `LICENSES/`, and CI checks every file with `reuse lint` (run it locally with `uvx reuse lint` or `pipx run reuse lint`).
- **License headers:** each source file of our own (TypeScript, JavaScript, styles, Python, HTML and the Dockerfile) starts with its copyright and license in two SPDX lines, as the others do: `SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors` and `SPDX-License-Identifier: AGPL-3.0-or-later`, in the file's comment syntax (in a test, after its `@vitest-environment` lines). `npm run lint:headers` checks it, in CI too.

## Translations

The site is translated by volunteers. The plan is [Weblate](https://weblate.org/), which checks the messages and sends its changes to the repository on its own; its free plan for open source asks for three months of active development, so it opens around February 2027 (see [docs/roadmap.md](docs/roadmap.md)). Until then, translate with a pull request: copy `apps/web/src/i18n/locales/en.json` to a file named by the language code (`fr.json`, `pt-PT.json`), translate the messages and leave the ones you did not translate as empty strings, so they show in English and do not count as translated.

- Each message is written in ICU MessageFormat. Keep the arguments in braces (`{name}`) as they are, and the tags around a part of the text (`<login>Sign in</login>`) around the matching words. A plural lists the forms your language needs: `{n, plural, one {# day} other {# days}}`, where `#` is the number. A select picks a text by a value, such as the side to move: `{color, select, white {White} other {Black}}`, so each language can agree the words with it.
- A message that is missing, or that Weblate's checks would reject, shows in English on the site, so a half-translated language still works.
- A language appears in the language menu once 80% of its messages are translated.
- The messages under `pieces` are the piece names: `names` in full, `short` for the move list (an abbreviation only for names longer than 9 letters, otherwise the same name) and `letters`, two letters for the letters piece style. No two pieces may share their name or their letters, or the site keeps the English set.
- The game terms are defined once, in the glossary of the rules page (`learn.terms`); use the same words for them in every other message of your language, so a player meets one name for each idea.
- The lists under `blind.words` are other words a player may type in the screen reader mode, one per line, written without accents. The English words always work too.
- The long pages (about, FAQ, contact, friendly sites, mentions, press kit, terms, privacy, the rule sources and the rules questions of the rules page) are Markdown files in `apps/web/src/i18n/content/<language>/`, one per page, translated from the English ones in `en/`. Keep the links as they are: the part in parentheses names a page of the site (`/learn`) or an address the site knows (`lila`), and other links are not shown. Keep `{email}`, `{sources}` and `{assets}` too. In the FAQ, each `## ` heading is a question. A page you have not translated shows in English. The news of each version are in the `news/` folder beside them, one file per version: a title, one sentence for the home page's card and a list.

## Commits and pull requests

Commit messages follow the [Karma convention](https://karma-runner.github.io/latest/dev/git-commit-msg.html), with a short description and no body other than the sign-off line:

```
feat: add friends list
fix(engine): block archer jumps over taller towers
docs: explain the free draft option
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

Every commit is signed off: a `Signed-off-by: Your Name <you@example.com>` line with the commit author's name and email, which `git commit -s` adds. By signing off you certify that you wrote the change or otherwise have the right to submit it under the project's license, as the [Developer Certificate of Origin](DCO) states. The `DCO` check fails on a pull request with a commit that is not signed off: fix earlier commits with `git rebase --signoff main` and push again. Signing off is not the same as signing a commit with a key.

Pull requests are squash merged, and the commit takes the pull request title, so write the title in the same format.

In the pull request:

- describe what changed and why, and link the issue;
- add tests for changes to the engine, the protocol or the server;
- add screenshots for visual changes, in both the light and dark themes when relevant.

## Code review

Every pull request into `main` is reviewed before it is merged. [CodeRabbit](https://coderabbit.ai/) reviews it first, with the instructions in [.coderabbit.yaml](.coderabbit.yaml), and the maintainer reviews it in full; the maintainer aims to give a first review within a week. The checks required on `main` run on every pull request, and a pull request cannot be merged while one fails or a review conversation is still open.

The review checks that:

- the change does what the pull request says, for a reason a player or a contributor would agree with, and nothing else rides along;
- a rule change cites the rulebook or the FAQ and updates [docs/rules.md](docs/rules.md), with engine tests that reproduce the example;
- the behavior is tested: new features have tests of what they do, a bug fix has a test that fails without it ([Tests](#tests));
- the code follows the [code conventions](#code-conventions): strict TypeScript without `any` or unchecked casts, English identifiers, comments only for a why;
- no security check is weakened (origin and content type checks, CSP and the other headers, the session cookie, rate limits, bound SQL parameters), and every input from the network is validated;
- texts shown to users go through the locale files, in English and, when possible, Portuguese and Spanish;
- a new screen or a change to how one is played follows the accessibility checklist in [docs/accessibility.md](docs/accessibility.md), and visual changes work in both themes;
- documentation, the changelog (`[Unreleased]`) and `REUSE.toml` are updated in the same change, and a new dependency comes with a reason;
- something new for players on the site (a page, a way to play, a setting, a rule option) has its row in [ports/features.md](ports/features.md), which says what each port has of the site, and a change to the puzzles, the lessons, the practice positions, how they are judged or what the site says of them comes with [ports/content](ports/content/README.md) written again by `npm run content`;
- every commit is signed off ([DCO](DCO)).

A change is accepted when all of the above holds, every required check passes, the review conversations are resolved and the maintainer approves it. It is then squash merged, with the pull request title as the commit message.

## Versions and releases

The site, the server and the ports share one version, in the root `package.json`, following [Semantic Versioning](https://semver.org/): bump the patch for fixes, the minor for new features and the major for breaking changes (for example to the API or to stored data). Each build records its version and git commit; the site shows them in the footer and the server answers them at `GET /api/version`.

Every user-visible change gets a line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md). A release moves those lines under the new version and bumps `package.json` in the same commit. Once the checks pass on `main`, CI tags that commit (or, if its checks failed, the first later one that passed) `vX.Y.Z` and publishes a GitHub release with the version's changelog notes ([scripts/release.ts](scripts/release.ts)); `[Unreleased]` is never published. The release carries the game for the Nintendo DS built from that commit (`ligungi-ds.zip`), so a change its players will notice gets its line too, in a section named after the port (`### Nintendo DS`) after the site's.

### Reproducing a build

The site's build is reproducible: the same commit, built twice, gives bit-for-bit the same files. To check it, build a clean checkout of a release tag with the pinned toolchain and compare the hashes of every file:

```sh
git checkout vX.Y.Z
nvm use                    # the Node version in .nvmrc
npm ci                     # the exact dependencies of package-lock.json
npm run build
(cd apps/web/dist && find . -type f | sort | xargs shasum -a 256) > build-1.txt
npm run build
(cd apps/web/dist && find . -type f | sort | xargs shasum -a 256) > build-2.txt
diff build-1.txt build-2.txt && echo identical
```

The version and commit shown in the footer come from git, so build from a checkout without local changes. The site at ligungi.org is built with the Cloudflare Web Analytics token (`VITE_CF_ANALYTICS_TOKEN`), which changes the files that load it; build with the same token, which is public in the site's pages, to get the same files as production.

## License

ligungi is licensed under the [GNU AGPL-3.0](LICENSE) or any later version. By contributing, you agree that your contribution is licensed under the same terms.
