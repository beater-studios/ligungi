# Roadmap

Work the maintainer has confirmed. Candidates and ideas live in [backlog.md](backlog.md); an item moves here only once it is confirmed, and leaves this file (for the changelog) once it ships.

It covers the next twelve months, through December 2027: the items below are what the project intends to do in that time, in no fixed order, and the list is reviewed with every minor release. What the project does not intend to do is under [Not planned](#not-planned).

Size: **S** (hours to a day), **M** (a few days), **L** (a week or more).

| Item | Why | Size | Notes |
|---|---|---|---|
| Game library (curated collections of notable games) | Study material once there are good games to show | M | Collections of games from the site or imported, opened in the analysis board. |
| Coaches directory | Connects learners with teachers | S | Profiles that opt in, with languages and contact links. |
| Videos library | Curated learning content | S | A curated list of links (YouTube and similar), filtered by language and level. |
| Streamers and live streams | Shows Gungi streams on the site and helps viewers find the players who stream | M | What it waited for came on 2026-12-05: there are streams now, and the site has its own Twitch category (`ligungi-org`). A box of live streams on the home page, as on lichess, and a mark beside the name of a player who linked their Twitch channel on the profile and is live in the category (profile, games, players page), linking to the stream. The server asks Twitch which channels are live in the category (Helix "Get Streams" by game id, with an app token kept out of the repository), cached for a minute or two, and matches them to the channel each player linked, never a guess from the name. Broadcasts of events only once there are events to show. |
| Tournaments: Swiss, then calendar, shields, ladders, round robin and team battles | Main engagement driver on lichess-style sites | L | The weekly Arena is built (see the changelog), with seasons, berserk and the podium image. A second weekly slot only if turnout grows. Then Swiss; the rest only once those are in use. |
| More languages through a community translation platform | lichess has over 100 languages translated by volunteers; Gungi players are spread around the world | M | The interface texts are ICU MessageFormat in JSON with English as the source, a language is offered at 80% translated and anything missing shows in English. The long pages are Markdown per language, also with English for what is missing. Still to do: the Weblate project (Hosted Weblate, libre plan). The libre plan asks for at least three months of active development (the repository started on 2026-11-12), so the request waits until mid-February 2027; when it is set up, the README mentions Weblate with its badge, as the plan requires. Until then, translations come as pull requests to the locale files and pages. |
| Discord presence through PreMiD | "Playing ligungi" on the Discord profile of players who use the PreMiD browser extension; a website cannot set the Discord status on its own | S | A presence script sent to the PreMiD presences repository (outside this repo). The site side is done: pages describe the activity in `data-activity-*` attributes (see "Browser integrations" in [architecture.md](architecture.md)). The script is written and waits for testing; PreMiD only accepts domains at least 2 months old, so the pull request goes in from mid-January 2027, with the logo and thumbnail moved to Imgur as its guidelines ask. |
| Blind mode for screen readers | Accessibility: lichess is fully playable without seeing the board, and Gungi, whose best-known player in the story is blind, should be too | L | The screen reader mode is built on every screen of the map in [accessibility.md](accessibility.md). An automated check (axe, `apps/web/test/a11y.test.tsx`) runs on every screen in the tests. Still to do: a test with a player who uses a screen reader every day (VoiceOver or NVDA), then the fixes it brings. |
| Season prizes for the best players | A reason to compete and come back each season, beyond trophies and roles | M | Confirmed on 2026-12-05. Merit only, never a draw: in Brazil a free prize draw needs government authorization (Law 5.768/1971), open only to companies, while a contest decided by skill, free and with no purchase, does not. Candidates: the Arena season's champion and podium, puzzles (best puzzle rating, Puzzle Storm record, most solved with a minimum accuracy), the biggest rating gain of the season and the first players to establish 1 dan. Each winner picks from a menu of the same value (Steam digital gift card, a Steam game, regional gift cards, money for adults). Needs: a rules page (`/prizes`, en, pt and es), season standings for puzzles and rating gain, a command that lists the winners for the moderators' fair play review, a notice to winners, and the privacy policy and terms. |
| Printable quick reference sheet | For players at a physical board, events and sharing on Discord | M | Confirmed on 2026-12-08. The first of three items taken from a review of a third-party Portuguese manual, done in this order. One page: the 14 pieces with their three tiers in small diagrams drawn from the engine, the actions of a turn, towers and the end of the game, in every language of the site. |
| Glossary of game terms | Tier, tower, ツケ, 新, 済み, territory, betrayal, mate, draft and hand in one place, with the other names of the pieces (Samurai or Warrior, Ninja or Spy) | S | Confirmed on 2026-12-08. Also keeps the terms the same across translations. |
| A memory aid for every piece | A short line saying what each piece does not do ("no sideways or backward diagonal moves", "the General's mirror") helps beginners remember | S | Confirmed on 2026-12-08. Today only 7 pieces have a note on `/learn`. |

## Not planned

Within these twelve months, unless the maintainer decides otherwise:

- Ads, paid accounts or anything that gives paying players an advantage: ligungi stays free, supported only by voluntary donations.
- Rules other than the official 2022 rulebook and its FAQ: no pre-2022 fan rules and no other site's interpretations ([rules.md](rules.md)).
- HUNTER×HUNTER artwork, characters or branding, and the lichess name, logo or favicon.
- Prize draws or anything where a prize depends on luck: season prizes are for merit only.
- Engines or any computer help in games against people.
- Selling or sharing players' data, or tracking cookies: visit statistics stay cookieless and only with the visitor's consent.
