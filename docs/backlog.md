# Backlog

Candidate work for ligungi: ideas, gaps and features seen on other lila-based sites. Nothing here is committed to. Items that are confirmed move to [roadmap.md](roadmap.md).

Size: **S** (hours to a day), **M** (a few days), **L** (a week or more), **XL** (research project). Priority is a proposal, to be revisited. "Seen on" names the site where the feature was observed: [lichess](https://lichess.org/), [lidraughts](https://lidraughts.org/), [libaduk](https://libaduk.com/), [lishogi](https://lishogi.org/), [lixiangqi](https://lixiangqi.com/) or internal (found while building ligungi).

## Accounts, moderation and policies

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Password recovery by email | Needs an outgoing email service | M | Medium | lichess, internal, lishogi |
| Captcha instead of the per-username login lockout | Today 20 wrong passwords lock an account for 15 minutes, which an attacker can abuse | M | Low | internal |

## Operations

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Several server processes (message broker) | Only needed with many concurrent players | L | Low | internal |
| OpenSSF Baseline Levels 2 and 3 (project 17331 on bestpractices.dev) | Level 1 was reached on 2026-12-01. The higher levels ask for more around releases and process, such as signed releases or attestations, an SBOM per release, a documented security assessment of the design, and a way to confirm contributors may submit their changes (DCO or CLA). Fill in the form for Level 2 first to see exactly which criteria are missing. The README badge (`baseline.svg`) shows the highest level reached, so it needs no change | M | Low | internal |

## Play

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Computer presets on quick pairing (play the bot at each level in one click) | Shortcut for the most common solo game | S | Low | lichess, lishogi |
| Rotating Arena modes and clocks: each week's Arena in another mode or clock (say advanced one week, intermediate the next) | Asked by players after the first Arena was announced, so those who prefer a mode without a draft or another speed also get their week. Each Arena already stores its own mode and clock, and pairs by that mode's rating; it needs a weekly schedule, the mode and clock shown on the Arena pages, announcements and FAQ, and a decision on the season: today it adds up the points of every Arena, so a champion would mix modes (one season per mode, or count only one). With few active players, players who skip the weeks of a mode they do not play can leave an Arena below its minimum and get it canceled, so it waits for more players | M | Low | internal |
| Correspondence tournaments: groups that play every game at 1, 3 or 7 days per move, all against all | Asked by a player, as on chess.com. Nobody has to be online at the same time, which suits a small community spread across time zones better than a live event. Builds on the correspondence games that already exist (deadlines, the draft plan). Round robin groups rather than an Arena: pairings, standings, tie-breaks, what a player who stops moving loses, and how it shows on profiles | L | Medium | lichess (Swiss with days per move), internal |
| Themed tournaments: an Arena or a group that starts every game from a chosen position (an endgame, an opening, a draft already done, fewer or more pieces) | Asked by a player, for variety and study. Starting positions other than the rulebook's are not the official game, so these are casual only (no rating, no season points), like the free draft. Reuses the custom starts that studies and lessons already have; needs a position picker when creating the tournament, and checking it with `positionProblems` | M | Low | lichess (arenas from a custom position), internal |
| Tournaments created by players | Asked by a player, as on chess.com and xiangqi.com. Lets the community run its own events (clubs, friends, themed cups). Needs a creation form with limits (how many a player may create, minimum account age), moderation of names and descriptions, and a list that does not bury the weekly Arena. With few players, every event splits them further, so it waits for a larger community | L | Low | lichess, lishogi |
| Duck Gungi (variant): after each move the player also moves a neutral duck piece to block the opponent | Proposed by the maintainer on 2026-12-11, after duck chess. A variant of the site, not a rule of the game: casual only, outside the draft explorer, and against people only until the computer learns it. Needs the rules written first, in their own document (rules.md stays the rulebook), since Gungi raises questions chess does not: whether the duck may sit on a tower or only on an empty square, whether it blocks the jumping pieces, where it starts when the draft begins on an empty board, and whether moves that expose the Marshal stay forbidden or capturing the Marshal wins, as in duck chess. Then a variant field on the position, move generation, FEN, records, notation and the duck drawn on the board | L | Low | internal |
| Secret Santa (variant): each player drafts an army and, when the draft ends, they swap sides and each plays with the one the other built | Thought of on 2026-12-17 while planning the holiday event, and kept for another time by the maintainer. A variant of the site, not a rule of the game: casual only, Intermediate and Advanced modes, outside the draft explorer, and against people only until the computer learns it. The rules stay as they are after the swap, which the symmetric territories allow, so most of it is in the server and the screens (who holds which color, the clock, the names beside the board, the record of the game). To settle first: whether the swap is announced before the draft (it changes how one drafts: a weak army is for the opponent), what stops a player from building one that loses at once, and whether done and the pieces left in hand swap too | M | Low | internal |
| Atomic Gungi (variant): a capture explodes, removing the capturing piece and the towers around it | Proposed by the maintainer on 2026-12-11, after atomic chess. Casual only, like the duck variant, with its rules written before any code: whether the explosion takes whole towers (every tier) and which neighboring squares, whether a Marshal next to it loses, how betrayal fits in, and whether drops from the hand make it too explosive, which needs games played to judge. Shares with the duck variant the variant field on the position and everything around it | L | Low | internal |
| Seasonal events and a calendar of the year | Proposed by the maintainer on 2026-12-11: events that come back at certain times of the year (the year's end, the site's anniversary), each an Arena with a variant or a special rule for a set period, so players look forward to them, and a page with the calendar of what to expect (the weekly Arena, seasons, events). Casual, or with a rating of their own, since the Arena is rated and these are not the rulebook. A first event can use the unofficial rules that exist (full draft, partial betrayal) while the variants are built. Related to rotating Arena modes and themed tournaments | M | Low | internal |
| Variants made by players | Proposed by the maintainer on 2026-12-11: players build a variant and publish it on the site, with a name, a description and its author, for anyone to play in casual games. Only from what the engine already knows (starting position from the editor, pieces in hand, maximum tower height, the unofficial rules, who starts), perhaps later pieces with moves set by a table of directions; new mechanics like the duck or the explosion stay variants of the site, since running rules written by players on the server is a security and upkeep risk. Names and descriptions go through moderation (reports). Waits for the site's own variants | XL | Low | internal |
| Rating range filter for seeks | Find opponents of similar strength | S | Low | lichess, lishogi |
| Bot accounts through a bot API (engines play on the site, list of online bots) | Lets engine authors join, gives players more opponents | L | Low | lichess, lishogi |
| Simultaneous exhibitions | Strong players against many at once | L | Low | lichess, lidraughts, lishogi |

## Watch

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| TV channel for games against the computer | Something to watch even when few people play. Games against the computer run in the browser, so the server never sees them; it needs bots that play on the server, as with bot accounts | S | Low | lishogi |
| Twitch stream: Chat against the Computer, with Gungi TV in between | Puts Gungi where people watch games and brings viewers to the site, with no one needed on camera (the channel exists: `LINKS.twitch`). **Chat against the Computer**, in the spirit of "Twitch Plays Pokémon": a real game on the site between a "Twitch Chat" account and the computer, the chat voting each move in the notation of the typed moves (anything that is not a valid move is ignored). The timer (about 30 seconds) starts with the first valid vote; one vote per viewer per round, the last one counts; moves written differently but equal count together; the most voted move is played and a tie is drawn at random. A game left with no votes for about 5 minutes is lost and a new one starts. `!resign` needs a clear majority (about 70%); the computer's level rises when the chat wins and drops when it loses, as a campaign. Beginner mode first (no draft); draft modes need rules of their own. Only followers or accounts a few days old vote, with a message limit per viewer. On screen: the board, the live vote tally (top moves with bars), the timer and the moves. **In between**: the best live game of the site, as `/tv`; when there is none, the computer against itself with the evaluation bar; or a puzzle the chat races to solve, with points on a stream leaderboard. **How**: a separate process reads the chat, counts the votes and plays through the site (the bot already runs in Node). The picture could come from the site in a headless browser, but a lighter renderer drawing the board straight to video (no browser) is worth trying first. Encoding video uses a core or two all the time, so it should not run on the site's server: another machine, or the maintainer's own, at 720p and 10 to 15 frames per second. Twitch credentials stay out of the repository. Check Twitch's current policy on automated 24-hour streams first | L | Low | internal |
| Streamer mode: a setting that keeps off the screen what should not be shown during a stream | A stream shows everything on the screen: the two-factor setup on the Account page (its QR code and the recovery codes) and the devices signed in, the names in the notification bell and in the browser's notifications, the friends list. The setting hides or blurs those, and optionally the opponent's name in games for those who prefer it. Small, but worth doing once more players stream | S | Low | internal |

## Community

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Private messages, with a setting for who can message me | Players can only reach each other through a challenge today; moderation tools and reports now exist, and the account page already has who can challenge and who can follow | M | Medium | lichess |
| User blogs | Community content | M | Low | lichess |
| Spectator chat, chat on TV and a site chat room | Social core of lichess, but much more to moderate than a chat between two players, so only after that one (in the changelog since 2026-12-15) has been in use for a while | M | Low | lichess, lidraughts, libaduk, lishogi |
| Kid mode: hides chat, messages and external links | Safer for young players. Back from the roadmap on 2026-12-05: it matters only once chat or private messages exist. The chat between players, built on 2026-12-15, has a setting of its own that turns it off, so this stays here until private messages go to the roadmap | S | Low | lichess |
| Teams, forum and blog | Community spaces | L | Low | lichess, lidraughts, lishogi, lixiangqi |
| Coaches directory: players who teach Gungi list their languages, level and how to reach them | Helps new players find someone to learn from, once the community has teachers. Free listing only, no payments through the site | M | Low | lichess, lixiangqi |
| Honorary titles shown next to the name (say, for Arena or season champions, or for players who helped the site) | Recognition beyond emblems, as lixiangqi's honorary title. Needs clear rules for who gets one and who decides | S | Low | lichess, lixiangqi |

## Tools

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Lessons map: the lessons, practice positions and puzzle themes laid out as a path of stages, each unlocked by the one before | Gives new players a clear order to learn in, instead of separate lists | M | Low | lixiangqi |
| Draft trainer: practice the draft against common setups and see how each choice played out in real games | The draft is what sets Gungi apart from chess, and nothing on the site trains it yet; the counterpart of lixiangqi's opening trainer | L | Low | lixiangqi |
| Library of notable games: a curated list of the best games played on the site (Arena and season finals, games sent in by players), each with notes | Something to study and share; lixiangqi has a games database and a library of old manuals | M | Low | lixiangqi |
| Puzzles made by players: pick a position from a game or the editor, enter the solution, and publish it after a check (for mates, the engine confirms the solution is the only one) | Asked by a player who has games worth turning into puzzles; more variety than the generated set. Needs the check, moderation and reports like studies, and a way to rate them. Meanwhile studies can hold a position and its solution | M | Medium | internal |

## Platform

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| What's new page on the site, from `CHANGELOG.md` | Players see what changed without going to GitHub or Discord | S | Medium | lixiangqi |
| Costs page: what hosting the site costs each month, next to the support link | Makes donations easier to trust and shows what they pay for | S | Low | lichess, lixiangqi |
| Lag page: the connection delay players have to the server, by region | Answers "is it me or the site?" when moves feel slow | S | Low | lichess, lixiangqi |
| Public API with personal tokens (and OAuth for third-party apps) | Lets the community build tools, bots and integrations | L | Medium | lichess |
| Donations or patrons | Funding for the hosting. The first step is done: a "Support ligungi" link in the footer and the about page, and a card on the home page for returning players, lead to the studio's Ko-fi, whose goal shows the yearly cost. Still to consider: a Ko-fi of ligungi's own, set in the repository's own `.github/FUNDING.yml` (it takes precedence over the organization's); and, once the project has traction, Open Collective, which shows every donation and expense publicly (Open Source Collective takes 10% and has asked for some traction, about 100 stars, case by case). Any patron badge stays a thank-you with no advantage in play, and nothing tied to HUNTER×HUNTER is ever sold | S | Low | lichess, lidraughts, lishogi |

## Code

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Split `packages/@ligungi/board/src/board.ts` (775 lines, one class doing state, input, interaction rules, drawing and animation): the HTML of pieces, towers and square titles into `render.ts`, the SVG of arrows and painted squares into `shapes.ts`, leaving the class with its state, input and coordination | Easier to find and change each part. Not a cut and paste: the class keeps its state in private fields, so each part that moves becomes a function taking what it read from `this`. The board tests cover behavior but not looks (arrows, the 3D view, animations), so it needs a check in the browser in both themes and orientations. Best done together with the next change to the board, which opens and checks it anyway | M | Low | internal |
