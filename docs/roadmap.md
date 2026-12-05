# Roadmap

Work the maintainer has confirmed. Candidates and ideas live in [backlog.md](backlog.md); an item moves here only once it is confirmed, and leaves this file (for the changelog) once it ships.

It covers the next twelve months, through December 2027: the items below are what the project intends to do in that time, in no fixed order, and the list is reviewed with every minor release. What the project does not intend to do is under [Not planned](#not-planned).

Size: **S** (hours to a day), **M** (a few days), **L** (a week or more).

| Item | Why | Size | Notes |
|---|---|---|---|
| Game library (curated collections of notable games) | Study material once there are good games to show | M | Collections of games from the site or imported, opened in the analysis board. |
| Coaches directory | Connects learners with teachers | S | Profiles that opt in, with languages and contact links. |
| Videos library | Curated learning content | S | A curated list of links (YouTube and similar), filtered by language and level. |
| Streamers and broadcasts | Shows Gungi streams and events on the site | M | Only once there are Gungi streams or events to show. |
| Tournaments: Swiss, then calendar, shields, ladders, round robin and team battles | Main engagement driver on lichess-style sites | L | The weekly Arena is built (see the changelog), with seasons, berserk and the podium image. A second weekly slot only if turnout grows. Then Swiss; the rest only once those are in use. |
| More languages through a community translation platform | lichess has over 100 languages translated by volunteers; Gungi players are spread around the world | M | The interface texts are ICU MessageFormat in JSON with English as the source, a language is offered at 80% translated and anything missing shows in English. The long pages are Markdown per language, also with English for what is missing. Still to do: the Weblate project (Hosted Weblate, libre plan). The libre plan asks for at least three months of active development (the repository started on 2026-11-12), so the request waits until mid-February 2027; when it is set up, the README mentions Weblate with its badge, as the plan requires. Until then, translations come as pull requests to the locale files and pages. |
| Discord presence through PreMiD | "Playing ligungi" on the Discord profile of players who use the PreMiD browser extension; a website cannot set the Discord status on its own | S | A presence script sent to the PreMiD presences repository (outside this repo). The site side is done: pages describe the activity in `data-activity-*` attributes (see "Browser integrations" in [architecture.md](architecture.md)). The script is written and waits for testing; PreMiD only accepts domains at least 2 months old, so the pull request goes in from mid-January 2027, with the logo and thumbnail moved to Imgur as its guidelines ask. |
| Kid mode (no chat or messages) | Safer for young players | S | Hides chat, messages and external links. Matters most once chat or messages exist. |
| Blind mode for screen readers | Accessibility: lichess is fully playable without seeing the board, and Gungi, whose best-known player in the story is blind, should be too | L | The screen reader mode is built on every screen of the map in [accessibility.md](accessibility.md). An automated check (axe, `apps/web/test/a11y.test.tsx`) runs on every screen in the tests. Still to do: a test with a player who uses a screen reader every day (VoiceOver or NVDA), then the fixes it brings. |
| Season prizes for the best players | A reason to compete and come back each season, beyond trophies and roles | M | Confirmed on 2026-12-05. Merit only, never a draw: in Brazil a free prize draw needs government authorization (Law 5.768/1971), open only to companies, while a contest decided by skill, free and with no purchase, does not. Candidates: the Arena season's champion and podium, puzzles (best puzzle rating, Puzzle Storm record, most solved with a minimum accuracy), the biggest rating gain of the season and the first players to establish 1 dan. Each winner picks from a menu of the same value (Steam digital gift card, a Steam game, regional gift cards, money for adults). Needs: a rules page (`/prizes`, en, pt and es), season standings for puzzles and rating gain, a command that lists the winners for the moderators' fair play review, a notice to winners, and the privacy policy and terms. |
| Site test coverage to 80% | Confidence in every change to the site, and the OpenSSF Best Practices Silver badge | L | Confirmed on 2026-12-05. In phases, starting with the game screens, measured with `npm run coverage`; the site is at 47% and the whole project at 68%. |
| Code style enforced by a formatter | One style for every contributor, checked in CI | S | Confirmed on 2026-12-05. Prettier, after the Komugi pull request is merged, so its branch does not get conflicts from the reformatting. |
| Docker image built and attested in CI (SLSA) | Anyone can check that what runs on ligungi.org was built from this repository | M | Confirmed on 2026-12-05. The image published to GitHub's registry with build provenance, and the deploy uses that image instead of building its own. |

## Not planned

Within these twelve months, unless the maintainer decides otherwise:

- Ads, paid accounts or anything that gives paying players an advantage: ligungi stays free, supported only by voluntary donations.
- Rules other than the official 2022 rulebook and its FAQ: no pre-2022 fan rules and no other site's interpretations ([rules.md](rules.md)).
- HUNTER×HUNTER artwork, characters or branding, and the lichess name, logo or favicon.
- Prize draws or anything where a prize depends on luck: season prizes are for merit only.
- Engines or any computer help in games against people.
- Selling or sharing players' data, or tracking cookies: visit statistics stay cookieless and only with the visitor's consent.
