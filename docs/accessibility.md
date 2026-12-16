# Accessibility and blind mode

ligungi should be playable without seeing the board, as lichess is. The blind mode below (the screen reader mode) is built on every screen of the map. An automated check (axe) runs on every screen in the tests, and the site meets WCAG 2.2 AA as evaluated in the [conformance report](accessibility-conformance.md). What is left is on the [roadmap](roadmap.md): a test with a player who uses a screen reader every day, and the fixes it brings. This document keeps it from falling behind: it holds the design, a map of every screen with what blind mode needs there, and the checklist for anyone adding or changing a screen.

**Rule:** a change that adds a screen, or changes how one is played or read, updates the screen map below in the same change (see AGENTS.md).

## Blind mode: the design

Proposed and built in November 2026: turning it on, the announcements, the command field and the board by keyboard, on every screen with a board (see the map).

### Turning it on

- A setting, "Screen reader mode", in Settings (kept in the browser, like the other display preferences).
- A switch at the top of the sign in and sign up pages, where a screen reader user meets it first, as on lichess.

### On a game page

The visual board stays on screen for a sighted helper, hidden from screen readers (`aria-hidden`). In its place the page gains its own region (`BlindPanel`, right under the board, with the cursor in its field on arrival) with three parts. The texts live in `t.blind` of the dictionaries, and the logic (descriptions, typed moves and commands) in `apps/web/src/blind/blind.ts`, tested in `apps/web/test/blind/blind.test.ts`.

**1. Announcements** (a `role="log"` region, `aria-live="polite"`), read as they happen, with the piece names of the chosen language. The answers to the commands go to the same log.

- a move: "White: Samurai from 4-8 to 4-7, stacked on the white Soldier, tier 2."
- a capture: "Black: Spear from 5-3 captures on 5-4. The white Samurai leaves."
- a drop: "White drops a Ninja from the hand on 4-7, tier 1."
- a betrayal: "Betrayal: the black Soldier on tier 1 turns white."
- the draft: "Black declared done." / "The draft is over, the game starts."
- "Check: the black Marshal is attacked." / "Checkmate: the black Marshal is attacked and Black has no move." / "Black has no move left and loses." / "Your last 20 seconds." / "Black wins by resignation."
- in online games, a draw offer or a takeback proposal from the opponent, and a declined offer.

**2. A command field**: type a move or a request, then Enter.

| Typed | Answer |
|---|---|
| `4-7 samurai` (or `samurai 4-7`, `sam 4-7`) | plays the move when a single Samurai, on the board or in the hand, can reach 4-7 |
| `4-8 4-7` | moves the piece on 4-8 to 4-7; lists the actions when it could move, stack or capture |
| `ninja 4-7` | drops the Ninja from the hand on 4-7 (or moves one there, listing both when both are possible) |
| `capture`, `stack`, `betray`, `new` and a tier (`4-7-2`) | narrow the choice |
| machine notation (`e2e3`, `N*e4`) and the rulebook's, with kanji or piece names | for players who know them |
| `p` | the position: "White: Marshal on 5-1; Samurai on 4-7, top of a tower of 2, over a white Soldier; ...", then Black |
| `c 4-7` | one square: "4-7, tower of 2: tier 1 white Soldier, tier 2 black Samurai." |
| `m` | both hands: "Your hand: 2 Soldiers, 1 Ninja. Black's hand: ..." |
| `l 4-7` | the moves of the piece on 4-7: "Samurai on 4-7 can move to 4-6, capture on 3-6, stack on 5-6." |
| `u` | the last move |
| `r` | the clocks |
| `done`, `resign` (typed twice to confirm), `draw` (offers, or accepts an offer), `help` | what they say; `resign` and `draw` only in online games |

An ambiguous move lists numbered options ("1: Samurai from 4-8. 2: Samurai from 5-8."); typing the number picks one. Short letters and whole words both work (`p` or `position`), in the interface language and in English (the words of each language are translated with the site, under `blind.words`). Piece names work in the interface language, in English and as the Japanese readings.

**3. The board by keyboard**, under the log, folded by default (`<details>`): the 81 squares as buttons. Arrow keys move between them, each square is read ("4-7, black Samurai over white Soldier, tier 2"), Enter picks a piece and then its destination. The hands are a list under it.

It brings the keyboard move input of the backlog with it. The engine already turns moves into rulebook text (`moveToRulebook`) and matches rulebook text against the legal moves (`parseGameRecord`), so the typed input builds on that.

### Beyond the game pages

The same panel (`BlindPanel`) serves every screen with a board, with what each screen adds:

- **Stepping through moves** (`<`, `>`, `start`, `end`): each step reads the move reached ("Move 12. White: ..."), and going back to the current move says so. Typing a move while looking at an earlier one brings the board back to the current move first (game pages); on the analysis board and in studies it is played from there, as on the visual board.
- **A goal** (`g`), read on arrival: the task of a puzzle, the instruction of a lesson with its marked squares, the goal of a practice position. `r` reads the puzzle run's timer, score and combo, or the moves used in a practice position or a lesson.
- **Studies:** each move is read with its comment, its drawings ("red arrow from 5-7 to 5-5; square 4-5 painted blue") and the variations that start there (`v 2` enters one). The author draws with `arrow 5-7 5-5 red` and `paint 4-5 blue` (the same command erases), `clear` erases the move's drawings, `d` reads them again.
- **Board editor:** `4-7 white samurai` puts a piece on top of a square, `remove 4-7` takes the top one off, `hand black samurai` and `remove hand black samurai` change the hands, `clear` empties the board, `turn black` picks who moves. The problems of the position are read as they change.
- **Coordinate trainer:** each square is read by where it stands ("column 3 from the left, row 5 from the top"), since turning that into the square's name is the skill trained; the marked square of the name mode is read the same way, and right or wrong is announced.
- **Small boards** (home, TV, lists) are decoration beside text that says the same; the rules page's movement diagrams are read as the squares each tier reaches. The rating distribution has its bands as a list.

### Testing

- Automated: `apps/web/test/a11y.test.tsx` runs axe on every screen that renders without a server (in their empty or error state where they need one), with the screen reader mode on and off, plus a game against the computer in play, and checks that each screen has one `h1`. It runs in jsdom, which has no layout, so color contrast and sizes are not covered there.
- Automated in a real browser: `npm run a11y:browser` (`scripts/a11y/browser.ts`, the `a11y` job in CI) runs over the production build (`npm run build` first): it starts the server with an empty database, makes two players, a game and a challenge, and checks the same screens and the signed-in ones in headless Chrome, in both themes: axe with color contrast and target size at 1280 and 320 px, no sideways scrolling, a visible and unhidden focus on every Tab stop, text spacing, the borders of form fields and the create game dialog. `A11Y_PATHS=/,/learn` limits it to some screens.
- Manual: VoiceOver (macOS, iOS) and NVDA (Windows). Not done yet: every screen was checked in a browser (focus, the board hidden from screen readers, the log filling in, typed moves and commands, the board by keyboard) but not with a real screen reader. Color contrast is checked by the browser check above.
- Before calling it done, a player who uses a screen reader every day tries it.

## Screen map

What each screen shows only visually, and what blind mode needs there. Status: **built** (the screen reader mode covers it), **planned** (in the design above), **to design** (needs its own design when we get there), **ok** (works with a screen reader as it is, to be checked).

| Screen | Path | Visual only today | Blind mode needs | Status |
|---|---|---|---|---|
| Online game | `/<id>` | board, hands, last move, clocks, tower inspector, the arrows and painted squares the player draws as a thinking aid (never read: they are the player's own notes, and the pencil button for drawing with taps is a toggle with `aria-pressed`) | announcements, command field, board by keyboard, clocks on request; how many people watch is a line of text in the game card (left out while nobody does), read where it is and not announced as it changes; the chat between the two players is a card with its own heading, its messages a `role="log"` that reads each new one as it comes and that the keyboard scrolls, the phrases buttons, the field and its errors labelled, and the count of new messages beside the opponent's name a button that says how many and moves the focus to them; moves typed or played on the keyboard board skip the move confirmation, whose bar (a group with labelled buttons, Enter and Escape) is for moves made on the board; Export opens a dialog with the record in a labelled read-only text area and Copy and Download buttons; in a correspondence draft, on the opponent's turn, typed moves go to the queue of planned placements, which is a labelled section with its list and buttons; in a casual draft where done comes with the last placement, "Done with the next piece" is a toggle (`aria-pressed`) and the screen reader mode's `done` command switches it, saying whether the next placement will declare done; in a blind draft the queue panel is the player's own army, its line on whether the opponent has confirmed is a `role="status"`, and its confirm button is a plain button; with partial betrayal a square can offer several betrayals, which the board's action menu names by the pieces each swaps, and a typed move that matches several is answered with the list, each saying which pieces turn | built |
| Against the computer | `/computer` | same as an online game, opponent and level or strength choice, an optional clock for the player only, who made Komugi (beside its name, and under it in the game), why Komugi cannot be picked (with Check again when the server did not answer), how far Komugi got in getting ready for the game (its network's download, then its engine's start), the notice when Komugi could not move | same as an online game; with a clock, `r` reads only the player's and the low time warning is announced as in an online game; the notice is announced as an alert (`role="alert"`), since the game waits for the player, and sits with the game's buttons, which the zen mode keeps; the reason Komugi cannot be picked is read after the opponents, and Check again is a button; Komugi's getting ready is a live region (`role="status"`) in the side card, whose download percentage moves in steps of 10 so it is not read at every byte, and its bar is hidden from screen readers; Export opens the same dialog as an online game's, with the record in a labelled read-only text area | built |
| TV and its channels | `/tv`, `/tv/<channel>` | boards of the live games, clocks | announcements of the followed game, position on request; on `/tv`, the featured game is a section with its heading, its last moves as a list and a Watch link (its board, a second link for the mouse, is left out of the reading order), each small card says its spectators in words, and the mode filter says how many games each mode has; correspondence games follow in a section of their own, with its heading and a link to their channel | built (a channel is the online game page) |
| Analysis board | `/analysis` | board, move tree, the player's drawings (as in an online game), Komugi's evaluation (the bar beside the board and the arrow of its best move) | the command field for moves, the move list as text, stepping through moves with announcements; Komugi's evaluation is a labelled region above the move list that says in text what the bar and the arrow show (White's expected score, the chances of each result, the line and the best moves, each move a button that plays it), read where it is and not announced as it changes, since it changes twice a second; its download is a live region in steps of 10%, and why it is off or failed is said there too; Export (once there are moves) opens the same dialog as an online game's | built |
| Study | `/study/<id>` | board, move tree with variations, arrows and painted squares | as the analysis board, plus the comment of each move read with it, the drawings read as text ("green arrow from 5-7 to 5-5; red square on 4-5"), and for the author typed commands to draw and erase them; the previous and next chapter are plain links below the chapter list, and reordering chapters is in the Edit chapter dialog, with text buttons; the like button is a toggle (`aria-pressed`) whose label says the count | built |
| Study list and forms | `/study`, (dialogs) | none: text cards, forms from `ui.tsx`; tabs (public, liked, mine) and the order (updated, most liked) are links; the mode and topic filters are labelled selects, the author filter a line with the name and a link to every author; topics and modes are text tags, and the topics of a study are checkboxes in a fieldset with a legend | check the labels read well | ok |
| Board editor | `/editor` | placing pieces by click | placing and removing pieces by typed commands (`4-7 white samurai`), the position read back | built |
| Puzzles, puzzle of the day | `/puzzles`, `/puzzles/<id>`, `/puzzles/daily` | board, the task (with the mode, which changes how high towers go and whether the Marshal stacks), right and wrong marks | the task read with its mode, the position on request, moves typed, feedback announced (already in a `role="status"` element); once the puzzle is over, the game it came from, when it is a game of the site, is an ordinary link named by its players; once a puzzle is over, the two vote buttons are named in words and say whether they are pressed | built |
| Puzzle Streak and Storm | `/streak`, `/storm` | board, clock, combo | as puzzles, plus the clock and combo read on request and the bonus or penalty announced | built |
| Weekly Arena | `/arena`, `/arena/<id>` | none on the page itself (the games are played on the game page); the countdown, the standings with each player's score sheet and live state, the featured game's small board and the podium | a table with a caption (rank, player, games or score sheet, points), the streak as an icon with a label, each live state as text on the dot (`title`), the viewer's state in a `role="status"` bar with its button, the podium's places and points as text, the ties on points as a list under its heading (who is ahead of whom and why), and once the time is up, the games left as text where the countdown was; still to do: announce new pairings and the end without a page change | built |
| Arena season | `/arena/season`, `/arena/season/<id>` | none | a table with a caption (rank, player, the results Arena by Arena as links, points); each result's accessible name says its date, score and whether it counts (not only its color) | built |
| Scheduled game | `/scheduled/<id>`, the Scheduled tab of the home page's open games, a profile's scheduled games | none: the time in words with its time zone, a countdown, the two seats (an open one as text), the settings as a definition list | the countdown in a `role="timer"` that does not announce each second, the viewer's state (waiting for a sign-up, when "I'm here" opens, waiting for the other player) in a `role="status"` line, "here" as text beside a player, every action a button with its own text, the calendar file a link; still to do: announce the start before the page moves to the game | built |
| Puzzle Racer | `/racer`, `/racer/<id>` | board, clock, the track with every racer's score and the ghosts | as Storm: the task read, moves typed, `r` reads the time left, the score, the combo and every racer's score, each puzzle's outcome announced ("Right.", "Wrong.") and only for that puzzle, and the winner announced at the end (`role="status"`); the track is a list with each name and score as text | built |
| Lessons | `/lessons/...` | board, goal marks on squares | the goal read (including the marked squares), moves typed, the result announced | built |
| Practice | `/practice/<id>` | board against the computer, moves left | as a game against the computer, plus the goal and the moves left | built |
| Coordinate trainer | `/coordinates` | a board of square buttons | the squares already are buttons with labels; the "find" mode needs its prompt announced | built |
| Draft explorer | `/explorer` | board, result bars | the placements table already reads as text; the bars need their numbers (they have an `aria-label`), the path read | built |
| Home | `/` | mini boards (puzzle of the day, live game), quick pairing | the boards described in text, the rest is buttons and links (the Discord invitation is a titled section with a labelled close button); the live game follows every move and its clocks run, so a Pause button freezes it (WCAG 2.2.2) until Resume | built (the small boards are decoration) |
| Discord hub (Discord Activity) | `/` inside Discord, Call side of the header switch | none: who is in the call (avatars with their names as `alt` or `aria-label`), a form from `ui.tsx` and lists of rooms and games with one button each | the switch buttons carry `aria-pressed`; the rooms card is `aria-live="polite"` since it changes as people open and join rooms; the connecting and failure messages are `role="status"` and `role="alert"`; check the guest notice and the link read well | ok |
| Create a game dialog | (dialog) | sliders, segmented choices | real radio inputs and range inputs already; check the labels read well; Post on Discord and Schedule for later are checkboxes with their help text, and the Link Discord button a link; the unofficial rules of a casual game sit in a native `details` (Disclosure), whose summary reads the title, how many rules are on and which | ok |
| Join a posted game | `/?join=<seek>` (dialog over the home page) | none | a dialog with the game's settings as text and Cancel and Join buttons; a game no longer open is said in the page's error line | ok |
| Profile, players, ranking (puzzles' included), friends | `/@/<name>`, `/players`, `/ranking`, `/ranking/puzzles`, `/friends` | rating chart, rating distribution | the charts have a table or text alternative (check each); on a profile, the player, their ratings and activity come first, then the games and the rating history as two links marked with `aria-current="page"`, each view keeping its own `h2`; emblems are decoration beside the name they belong to, titles are text, and each achievement says in words what it is, when it was earned or that it was not yet; the puzzles from the player's games say who plays, what they ask and whether the viewer solved them; a game the player is in now says in words whether it is live or by correspondence, and for correspondence whose move it is | built (the rating history has a table, the distribution a list) |
| Streaming overlay | `/@/<name>/overlay` | the board, the hands, the players and the clocks of the player's live game, for streaming software | not meant to be read in a browser: a heading names it for screen readers, and the player's own game page is the one to use with the screen reader mode | ok |
| Game search | `/games` | none: a form from `ui.tsx` and a list of links | check the labels read well | ok |
| Activity and feed | (profile, home, `/friends`) | none: days and lines of text with links | check the headings read well | ok |
| Insights | `/@/<name>/insights` | the result bars | each bar has its wins, draws and losses in words beside it | ok |
| Rules page | `/learn` | piece movement diagrams | each diagram described in text; the glossary is a definition list and its piece names a table with headers; the common questions are text in `details` elements, each opened by its question | built (diagrams and piece trainer) |
| Quick reference sheet | `/learn/sheet` | the movement diagrams, three per piece | a table with a caption, each piece a row header, each diagram an image whose name lists in words the squares reached tier by tier (as on the rules page) | built |
| Site tours | `/tour`, and over any page while a tour runs (the offer after signing up) | the dimmed page and the ring around the element a step is about | the offer is a dialog (`Modal`); each step is a labelled dialog whose card takes the focus on its main button, or, on a step that asks to click something, puts the focus on that element; each step is also said in a `role="status"` line (its number, title, text and what to do), Escape or the close button ends the tour, and clicks outside the lit element are held back; the tours page is a heading, a paragraph and a list of cards with a button each | built |
| Bell (header) | every page, signed in | none: lists of links and buttons | the count is in the button's label; an unread notice starts with "Unread" for screen readers | ok |
| Connection notice | every page, at the bottom | none: a line of text | it is a `role="status"` region that stays in the page, so losing the connection and getting it back are both announced | ok |
| No connection page | any address loaded without internet that is not kept offline (from the service worker) | the logo | a heading, a sentence and a "Try again" link; in the installed app also a named list of links to the pages that work offline; no script | ok |
| Settings, account, sign in, info pages | `/settings`, `/account` (profile), `/account/privacy`, `/account/security`, `/account/data`, `/login`, `/about`, `/sites`, `/mentions`, `/press`, `/accessibility`... | swatches, previews | forms from `ui.tsx` with labels; previews are decoration (the profile form's is hidden from screen readers and has no links; the press kit's images have an empty alt, with the name written under each and, with the size, in its download link's label); the emblem form is four groups of radio buttons, each option named in words and the locked ones saying how to get them; on the profile form, each link's remove button is named after its site, focus moves to the new link or back to the list after adding or removing one, and the save bar's status line is a `role="status"` | ok |

Two options of the game screens (online game, computer, puzzles, practice) work the same with a screen reader, outside the screen reader mode: the typed move field (Settings > Preferences > Game) is a labelled input whose help and errors are a polite live region, and the zen mode (Z) only hides the side panel, the move list, what sits under the board and the site header and footer, never the screen reader panel, with a labelled button to leave it.

Kanji shown as text (the rulebook notation in move lists, the move waiting for confirmation, the tower panel, the rules page) are marked `lang="ja"` (`withJapanese` in `src/components/Japanese.tsx`), so a screen reader reads them as Japanese inside a page in another language.

Kyu and dan ranks beside names (`apps/web/src/players/Rank.tsx`) are read by their full name: in lists the short form in brackets ("[3k]") is hidden from screen readers and followed by the full name ("3 kyu") in `ligungi-sr-only` text, also given as its tooltip; in a game, on the ranking and on profile cards the full name is shown as text. A provisional rating shows no rank, so nothing is read.

## Checklist for a new or changed screen

- Every control is a real `<button>`, `<a>` or form input with a name a screen reader can read (`aria-label` on icon-only buttons).
- Anything that changes on its own (a move, a result, a timer running out) is also announced in text, not only drawn.
- Anything shown on a board or a chart can also be read as text.
- The screen map above says what blind mode will need on this screen.
- The screen has one `h1` (`ligungi-sr-only` when the design shows none) and its path is in `PATHS` (`apps/web/test/support/paths.ts`), so `apps/web/test/a11y.test.tsx` and `npm run a11y:browser` check it; both must pass.
- When the screen reader mode reaches a new screen, also update what the site says about it: the screen reader question of the FAQ (`src/i18n/content/*/faq.md`), `accessibilitySummary` in the home's JSON-LD (`src/seo.ts`), the summary of `llms.txt` (`scripts/prerender.ts`) and the accessibility statement (`src/i18n/content/*/accessibility.md`, with its date in `ACCESSIBILITY_UPDATED`), whose known limitations must match the map above.
