# Backlog

Candidate work for ligungi: ideas, gaps and features seen on other lila-based sites. Nothing here is committed to. Items that are confirmed move to [roadmap.md](roadmap.md).

Size: **S** (hours to a day), **M** (a few days), **L** (a week or more), **XL** (research project). Priority is a proposal, to be revisited. "Seen on" names the site where the feature was observed: [lichess](https://lichess.org/), [lidraughts](https://lidraughts.org/), [libaduk](https://libaduk.com/), [lishogi](https://lishogi.org/) or internal (found while building ligungi).

## Accounts, moderation and policies

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Password recovery by email | Needs an outgoing email service | M | Medium | lichess, internal, lishogi |
| Captcha instead of the per-username login lockout | Today 20 wrong passwords lock an account for 15 minutes, which an attacker can abuse | M | Low | internal |
| No computer or analysis help on a rated game in progress: `/computer?fen=` and the analysis board refuse (or hide the computer for) a position that matches one of the account's rated games in progress | Today a player can copy the position of a live game into `/computer?fen=` and see the move the computer would play. The easiest way to cheat, and a stronger one once Komugi is on the site. It does not stop a position set up by hand, but it removes the shortcut. The server knows the account's games in progress, so the page can ask it before offering the computer | S | Medium | lichess |
| Tab-leave counts in rated games (the "blurs" of lichess): how often a player left the page during their own turn, shown to the moderators on the game and on cheating reports | A cheap signal for reviewing reports. Never a penalty on its own: a second screen, a phone call or a notification also take the focus away, and an engine on another device leaves no trace. Stored per game and player, read only on `/mod` | S | Low | lichess |
| Refuse synthetic clicks on the board (`event.isTrusted` false on the board's pointer events) | Stops browser extensions that play by clicking the board from JavaScript; it cannot stop automation at the operating-system level. Only the board's pointer handlers check it: typed moves, the keyboard board and every input of the screen reader mode go through other paths and must keep working, and assistive technology (screen readers, voice control, switch access) produces trusted events. Needs a check with VoiceOver and the screen reader mode before shipping | S | Low | internal |

## Operations

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Several server processes (message broker) | Only needed with many concurrent players | L | Low | internal |
| Node 24.23.0 (released 2026-12-01; the project is on 24.22.3) | Keeps the runtime current. `.nvmrc`, the `engines` floor and the Dockerfile image (tag and digest) move together, as AGENTS.md asks. Check its release notes first: if it is a security release it is due at once, otherwise it can wait for the next change to the image. The `apk upgrade` in the Dockerfile takes Alpine's security fixes either way (OpenSSL and busybox so far), so the bump is about Node itself | S | Medium | internal |
| OpenSSF Baseline Levels 2 and 3 (project 17331 on bestpractices.dev) | Level 1 was reached on 2026-12-01. The higher levels ask for more around releases and process, such as signed releases or attestations, an SBOM per release, a documented security assessment of the design, and a way to confirm contributors may submit their changes (DCO or CLA). Fill in the form for Level 2 first to see exactly which criteria are missing. The README badge (`baseline.svg`) shows the highest level reached, so it needs no change | M | Low | internal |

## Play

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Computer presets on quick pairing (play the bot at each level in one click) | Shortcut for the most common solo game | S | Low | lichess, lishogi |
| Rotating Arena modes and clocks: each week's Arena in another mode or clock (say advanced one week, intermediate the next) | Asked by players after the first Arena was announced, so those who prefer a mode without a draft or another speed also get their week. Each Arena already stores its own mode and clock, and pairs by that mode's rating; it needs a weekly schedule, the mode and clock shown on the Arena pages, announcements and FAQ, and a decision on the season: today it adds up the points of every Arena, so a champion would mix modes (one season per mode, or count only one). With few active players, players who skip the weeks of a mode they do not play can leave an Arena below its minimum and get it canceled, so it waits for more players | M | Low | internal |
| Correspondence tournaments: groups that play every game at 1, 3 or 7 days per move, all against all | Asked by a player, as on chess.com. Nobody has to be online at the same time, which suits a small community spread across time zones better than a live event. Builds on the correspondence games that already exist (deadlines, the draft plan). Round robin groups rather than an Arena: pairings, standings, tie-breaks, what a player who stops moving loses, and how it shows on profiles | L | Medium | lichess (Swiss with days per move), internal |
| Themed tournaments: an Arena or a group that starts every game from a chosen position (an endgame, an opening, a draft already done, fewer or more pieces) | Asked by a player, for variety and study. Starting positions other than the rulebook's are not the official game, so these are casual only (no rating, no season points), like the free draft. Reuses the custom starts that studies and lessons already have; needs a position picker when creating the tournament, and checking it with `positionProblems` | M | Low | lichess (arenas from a custom position), internal |
| Tournaments created by players | Asked by a player, as on chess.com and xiangqi.com. Lets the community run its own events (clubs, friends, themed cups). Needs a creation form with limits (how many a player may create, minimum account age), moderation of names and descriptions, and a list that does not bury the weekly Arena. With few players, every event splits them further, so it waits for a larger community | L | Low | lichess, lishogi |
| Suggested clock by mode on quick pairing and when creating a game (say 15+10 for advanced and intermediate, 5+3 for intro and beginner) | With few players, every preset times every mode splits those looking for a game; a suggestion per mode gathers them on the same seeks. The games on the site back it: in the modes with a draft, four of the six games played with 5 minutes on the clock were lost on time, and an advanced game runs to about 190 plies (40 to 50 minutes with no clock) | S | Medium | internal |
| Optional clock against the computer | Lets players practice the Arena's clock and get used to time pressure before a rated game. The computer's own move time stays as today (`SEARCH_LIMITS`); only the player's clock runs, and losing on time ends the game | S | Low | lichess, lishogi |
| Rating range filter for seeks | Find opponents of similar strength | S | Low | lichess, lishogi |
| Bot accounts through a bot API (engines play on the site, list of online bots) | Lets engine authors join, gives players more opponents | L | Low | lichess, lishogi |
| Simultaneous exhibitions | Strong players against many at once | L | Low | lichess, lidraughts, lishogi |
| Blind draft (casual option): each player builds their whole draft without seeing the other's, and both are shown once both confirm | Speeds up the draft, mostly in correspondence. A variant, not the rulebook: no reacting to the other's placements, and the second player's done no longer ends the draft (it plays like the free draft). Casual only, like the free draft, and recorded in section 7.1 and 11 of rules.md. The starting territories never touch, so the two drafts can be merged into an ordinary free draft record (placements interleaved), and replay, analysis and export keep working | M | Low | internal |
| Draft variants (casual option): who moves first after the draft (the first player as today, whoever finished first, whoever finished last, or the second player), with or without the second player's cut, and a full placement draft where both players must place all 25 pieces before the game starts | Suggested by players from the gungi.io community, who listed seven variations; the rulebook one is the rated rule and the "no cut, first player starts" one is the free draft. The full placement draft was suggested later by the same players: no one declares done with pieces in hand, so the game starts with empty hands and drops play no part (captured pieces leave the game). None of the others is in the rulebook, so casual only, like the free draft, recorded in section 7.1 and 11 of rules.md. Needs the first mover stored apart from the first player (engine, FEN, records), a single choice when creating a game rather than seven rules, and the draft explorer to leave these games out | M | Low | internal |
| First player drawn at random (casual option): Black may start, as in the rulebook, where the first player is drawn whatever the colors | Asked by players who miss seeing Black start. Rated games keep White first (section 11, item 9 of rules.md): it is the convention of the other board games and keeps one convention for training our own engine. The engine, FEN and records already accept Black as first player; it needs the choice when creating a casual game, and the draft explorer already leaves out games Black started | S | Low | internal |
| Declare done together with the last placement, besides as a turn of its own | Suggested by a player, as gungi.io does it. Changes every game, rated included: the second player's cut would come with their last placement, one tempo earlier than now. The rulebook and 軍儀Web do not say which (rules.md section 11, item 12), so it needs a source or a maintainer decision first | S | Low | internal |
| Partial betrayal (casual option): when the Tactician betrays, the player chooses which enemy pieces of the tower to swap, instead of all of them | Asked by a player used to gungi.io, who would like both rules on offer while agreeing the rulebook one stays. Rated games keep all or nothing (rules.md section 6 and section 11, item 3): the rulebook and FAQ only say betraying is optional, 軍儀Web says every enemy piece is swapped, and partial swaps only appear as speculation on a blog, so this is a variant, recorded as such. Needs the option stored with the game (engine, FEN, records, as the free draft), move generation offering each subset of swappable pieces, a way to pick them in the board's action menu, notation for a partial swap, and the draft explorer leaving these games out. The player says the case rarely comes up | M | Low | internal |

## Watch

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| TV channel for games against the computer | Something to watch even when few people play. Games against the computer run in the browser, so the server never sees them; it needs bots that play on the server, as with bot accounts | S | Low | lishogi |
| Twitch stream: Chat against the Computer, with Gungi TV in between | Puts Gungi where people watch games and brings viewers to the site, with no one needed on camera (the channel exists: `LINKS.twitch`). **Chat against the Computer**, in the spirit of "Twitch Plays Pokémon": a real game on the site between a "Twitch Chat" account and the computer, the chat voting each move in the notation of the typed moves (anything that is not a valid move is ignored). The timer (about 30 seconds) starts with the first valid vote; one vote per viewer per round, the last one counts; moves written differently but equal count together; the most voted move is played and a tie is drawn at random. A game left with no votes for about 5 minutes is lost and a new one starts. `!resign` needs a clear majority (about 70%); the computer's level rises when the chat wins and drops when it loses, as a campaign. Beginner mode first (no draft); draft modes need rules of their own. Only followers or accounts a few days old vote, with a message limit per viewer. On screen: the board, the live vote tally (top moves with bars), the timer and the moves. **In between**: the best live game of the site, as `/tv`; when there is none, the computer against itself with the evaluation bar; or a puzzle the chat races to solve, with points on a stream leaderboard. **How**: a separate process reads the chat, counts the votes and plays through the site (the bot already runs in Node). The picture could come from the site in a headless browser, but a lighter renderer drawing the board straight to video (no browser) is worth trying first. Encoding video uses a core or two all the time, so it should not run on the site's server: another machine, or the maintainer's own, at 720p and 10 to 15 frames per second. Twitch credentials stay out of the repository. Check Twitch's current policy on automated 24-hour streams first | L | Low | internal |

## Community

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Private messages, with a setting for who can message me | Players can only reach each other through a challenge today; moderation tools and reports now exist, and the account page already has who can challenge and who can follow | M | Medium | lichess |
| User blogs | Community content | M | Low | lichess |
| Chat in games, on TV and a site chat room | Social core of lichess. Moderation tools and reports now exist | M | Medium | lichess, lidraughts, libaduk, lishogi |
| Teams, forum and blog | Community spaces | L | Low | lichess, lidraughts, lishogi |

## Tools

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Puzzles made by players: pick a position from a game or the editor, enter the solution, and publish it after a check (for mates, the engine confirms the solution is the only one) | Asked by a player who has games worth turning into puzzles; more variety than the generated set. Needs the check, moderation and reports like studies, and a way to rate them. Meanwhile studies can hold a position and its solution | M | Medium | internal |
| Computer analysis in the browser (evaluation, best line, mistakes in a finished game) | Core study tool on lichess-style sites. Needs a stronger engine | L | Medium | lichess, lishogi |
| Learn from your mistakes: replay the critical moments of your own games | The most loved study feature on lichess. Needs the computer analysis | M | Medium | lichess |

## Platform

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Public API with personal tokens (and OAuth for third-party apps) | Lets the community build tools, bots and integrations | L | Medium | lichess |
| Donations or patrons | Funding, if wanted | S | Low | lichess, lidraughts, lishogi |

## Code

| Item | Why | Size | Priority | Seen on |
|---|---|---|---|---|
| Split `packages/@ligungi/board/src/board.ts` (775 lines, one class doing state, input, interaction rules, drawing and animation): the HTML of pieces, towers and square titles into `render.ts`, the SVG of arrows and painted squares into `shapes.ts`, leaving the class with its state, input and coordination | Easier to find and change each part. Not a cut and paste: the class keeps its state in private fields, so each part that moves becomes a function taking what it read from `this`. The board tests cover behavior but not looks (arrows, the 3D view, animations), so it needs a check in the browser in both themes and orientations. Best done together with the next change to the board, which opens and checks it anyway | M | Low | internal |
