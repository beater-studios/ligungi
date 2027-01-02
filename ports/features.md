# What each port has

The site keeps gaining things, and a port is a small ligungi, so this is where each port says what it already brought from the site and what it still owes. One row for each thing a player can do, see or choose on the site, one column for each port.

| Word | Meaning |
|---|---|
| `yes` | The port has it, as the site does. |
| `partly` | The port has some of it. The cell says what is missing. |
| `pending` | The port does not have it yet and nothing rules it out. |
| `no` | It will not come to this port. The cell says why. |

The rules are not in these tables: every port plays through [core/](core/README.md), which is checked against the vectors of [conformance/](conformance/README.md), so a rule the site changes fails every port until the core follows.

## Keeping it current

- A change that gives the site something new for players (a page, a way to play, a setting, a rule option) adds its row here in the same change, `pending` in each port, or `no` with the reason where the machine cannot have it.
- A change to how something works on the site turns the cell of each port that has it to `partly`, saying what the port lacks now.
- A change to a port updates its cells in the same change.
- When work on a port starts again, read [CHANGELOG.md](../CHANGELOG.md) from the version below to the current one, bring these tables up to date and move the port's version.

| Port | Compared with the site up to | State |
|---|---|---|
| `ds` | 0.32.3 | A game: offline, against the computer or between two people on one console. |
| `gameboy` | 0.32.3 | No game yet: two test ROMs that prove the rules and the computer opponent on the console. Its cells say `pending` until its game is planned. |

## Playing

| On the site | `ds` | `gameboy` |
|---|---|---|
| The four modes of the rulebook (intro, beginner, intermediate, advanced) | yes | pending |
| The rulebook's draft, ended by the second player's "done" | yes | pending |
| Choosing a side, or leaving it to chance | yes | pending |
| A tower shown piece by piece, with how its top piece moves | yes | pending |
| The moves so far in rulebook notation | yes: the last ones during the game, and all of them when going through it | pending |
| Check announced, and how the game ended | yes | pending |
| Taking a move back | yes | pending |
| A game kept for later, and offered again as the site's "Unfinished game" | yes | pending |
| A game against the computer from a position set up by hand | yes: from the analysis board, at any level and as either side; such a game is not kept when the console is turned off | pending |
| A clock against the computer, the player's only | pending | pending |
| Casual rule options: free draft, done with the last placement, every piece placed, who moves after the draft, blind draft, partial betrayal, drawing who starts | partly: all of them against the computer and between two people, but the blind draft, which needs two screens that do not see each other | pending |
| Going through a finished game move by move | yes: a game that is over or still going, past its draft | pending |

## Computer opponents

| On the site | `ds` | `gameboy` |
|---|---|---|
| The built-in computer, levels 1 to 3 | yes | partly: in a test ROM, where level 3 takes about 26 seconds a move |
| The built-in computer, levels 4 and 5 | partly: the site's search, checked against it move for move, with the time the console gives it (about 2 and 6 seconds a move, some 3,000 and 10,000 positions, where the site's computer looks at many more in 0.8 and 2.5 seconds); in the draft they place as level 3 does | no: the console is too slow for their search |
| Komugi, the neural network | no: it does not run on the console | no: it does not run on the console |

## Learning

| On the site | `ds` | `gameboy` |
|---|---|---|
| The rules explained (`/learn`), with the glossary and the pieces' names | partly: the site's own texts, part by part, and its glossary; no common questions, and no table of the pieces' other names | pending |
| The guided tour (`/tour`) | partly: a tour of the two screens of a game on the console; the site's tours are of its own pages | pending |
| Lessons, in stages, with stars (`/lessons`) | yes: every exercise, judged as on the site, with the site's texts | pending |
| Practice positions (`/practice`) | yes: every position and the site's way of telling how it went, against the computer at its strongest | pending |
| The piece trainer | yes | pending |
| The coordinates trainer (`/coordinates`) | partly: finding and naming a square, in the rulebook's notation only; the numbers on the edge follow the game's own setting | pending |
| The rules on one sheet (`/learn/sheet`) | partly: its texts are a part of the rules, and each piece has its reach at the three levels on its own screen; nothing to print | pending |

## Puzzles

| On the site | `ds` | `gameboy` |
|---|---|---|
| Puzzles, with the player's puzzle rating (`/puzzles`) | partly: every puzzle, judged as on the site, with a rating of the console's one player worked out as the site does for an account; no choosing by theme or mode, and each puzzle keeps the rating the site starts it with | pending |
| The daily puzzle, with the days in a row | yes: the site's own draw for the day, by the console's clock | no: the console has no clock |
| Streak | yes | pending |
| Storm | yes | pending |
| Racer, against other players | pending: needs playing online | no: the console has no network |
| The puzzle dashboard | partly: the rating, how many are solved and the records; no history by theme | pending |
| Liking or disliking a puzzle, and opening it on the analysis board | pending: the votes need playing online, and a puzzle does not open on the analysis board yet | pending |
| The puzzle ranking | pending: needs playing online | no: the console has no network |

## Analysis

| On the site | `ds` | `gameboy` |
|---|---|---|
| The analysis board, with the mate search | partly: one line with both sides moving and taking back, from the starting position, from a game at the move shown, or from the editor, and the site's mate search with its line; no pasting a position as text | pending |
| The position editor | partly: any position past its draft, piece by piece on the board and in the hands, in any mode, with what keeps it from being valid told; no link to copy, and it never lets a piece stand on a Marshal, which the site lets and then reports | pending |
| Komugi's evaluation and the game review | no: they are Komugi's | no: they are Komugi's |
| The opening explorer and the search of games | no: they read the site's games | no: they read the site's games |
| Studies | no: they are written, and the console has no keyboard | no: the console has no keyboard |

## Playing online

Online is a later step of the ports, and it starts with the DSi.

| On the site | `ds` | `gameboy` |
|---|---|---|
| An account, signing in | pending | no: the console has no network |
| A game against another player, rated or casual, with a clock and byo-yomi | pending | no: the console has no network |
| Resigning, offering a draw, asking to take back, a rematch | pending | no: the console has no network |
| Moves chosen on the opponent's turn | pending | no: the console has no network |
| Challenging a friend | pending | no: the console has no network |
| Correspondence games and scheduled games | pending | no: the console has no network |
| The Arena, the Swiss and the seasons | pending | no: the console has no network |
| Ratings, ranks and the rankings | pending | no: the console has no network |
| Profiles, friends and the list of players | pending | no: the console has no network |
| Watching games (`/tv`) | pending | no: the console has no network |
| Chat | pending: with ready-made sentences only, since the console has no keyboard | no: the console has no network |
| Achievements and emblems | partly: the three a player earns alone (the days in a row of the puzzle of the day, with its levels, a win with a betrayal and a mate by the Ninja), the last two in a game against the computer since the console has no rated games; no emblem, and none of what they unlock for it | pending: the ones a player earns alone |
| Progress in lessons and puzzles shared with the site | pending | no: the console has no network |
| The events calendar, the news, notifications | pending | no: the console has no network |
| Insights, Wrapped | no: pages of the site, about a player's year and games there | no: the console has no network |
| The page of other platforms (`/platforms`) | no: a page of the site, about the ports themselves | no: the same |
| Managing the account (email, password, privacy, data), moderation, the overlays for streams | no: done on the site | no: the console has no network |

## Settings

| On the site | `ds` | `gameboy` |
|---|---|---|
| Language: English, Portuguese and Spanish | yes | pending |
| Piece style: illustrated or kanji | yes | pending |
| Piece style: outlines or letters | pending | pending |
| Board theme: light wood, dark wood, gray, high contrast | yes | pending |
| Board theme: the player's own colors | pending | pending |
| Coordinates shown or hidden | yes | pending |
| Settings kept for the next time | yes: on the memory card | pending |
| Confirming a move before it is made | yes: in every game, where the site has it for games against people only | pending |
| Hidden pieces, for memory training | yes | pending |
| The pieces' names in Japanese | yes | pending |
| The move list with the pieces' names | yes | pending |
| Zen mode | yes: the upper screen keeps only whose turn it is and the hand | pending |
| Sound for a move, a capture, a check and the end of a game, and the four sound sets | yes | pending |
| The other sounds: a chime on the player's turn, the countdown of the last seconds | pending: they come with the clock and with playing online | pending |
| Piece shape (disc or koma), piece colors, kanji font, the opponent's pieces turned | partly: both shapes, with the site's four colors of each; no colors of the player's own, one kanji font, and the opponent's pieces are never turned | pending |
| Light theme | yes: chosen in the settings; it does not follow the console, which has no theme of its own | pending |
| Moves animated | pending | pending |
| The pieces under the top of a tower shown on its square | pending | pending |
| The holiday boards and pieces, on their dates | partly: the four boards and the four sets of pieces, as flat colors, offered from 20 December to 7 January of every year by the console's clock; none of the site's decorations, gifts or events of those days | no: the console has no clock |
| Marks around each piece showing how it moves | no: unreadable on pieces of 17 to 19 pixels, and the upper screen shows how a piece moves | no: unreadable at the console's size |
| The board in three dimensions | no: the console's screen is too small for it | no: the console draws tiles only |
| Board size, the squares a hovered piece reaches, moves typed on a keyboard, the tower balloon on a phone | no: they belong to a browser | no: they belong to a browser |

## Accessibility

| On the site | `ds` | `gameboy` |
|---|---|---|
| The high contrast board | yes | pending |
| Moves spoken aloud | pending: the console has no synthetic voice, so it needs a recording for each square and piece in each language | pending: the same |
| The text version of the board for screen readers | no: the console has no screen reader | no: the console has no screen reader |

## On a port only

| What | `ds` | `gameboy` |
|---|---|---|
| Two people on one console, taking turns | yes | pending |
| Played by touch alone, or by the buttons alone | yes | no: the console has buttons only |
| An opening with the studio's mark, and an "About" screen with the version, the license and where the source is | yes | pending |
| On a console with a faster processor, the stronger levels of the computer moving sooner or looking further, as the player chooses | yes: on a DSi, in the settings; run as a DSi in an emulator only, not yet on a console | no: one console, one speed |
| The hand on the left, for the left-handed | pending | pending |
| Two consoles, one game, over their own link | pending | pending |
