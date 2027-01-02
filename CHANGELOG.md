# Changelog

Notable changes to ligungi. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). The site and the server share one version, set in the root `package.json`; the footer shows it together with the commit of the build.

## [Unreleased]

### Added

- A page of other platforms, in the site's footer and beside About: the game for the Nintendo DS and DSi to download, and the ways to have the site as an app, from the browser, from the Microsoft Store and as a Discord Activity.

### Changed

- The Oni mask symbol has a new drawing, chosen by the players in a vote on Discord. Emblems that use it change on their own.
- The Daruma and Phoenix symbols have new drawings, close to the ones they had. Emblems that use them change on their own.

### Nintendo DS

- ligungi as a game for the Nintendo DS and DSi, for the first time: `ligungi-ds.zip`, among the files of this release, has the ROM. It plays offline, against the computer at five levels or between two people on one console, in the four modes and with the casual rule options, and has the site's puzzles (the puzzle of the day, Streak and Storm), lessons, practice positions, analysis board with the search for a mate, board editor and three achievements, in English, Portuguese and Spanish. It was tried only in emulators so far, not on a console. On a DSi, whose processor is faster, a setting says whether the computer's two stronger levels move sooner or look further.

## [0.32.3] - 2026-12-31

### Fixed

- A drawing of the year in review was put right before it opens on January 1.

## [0.32.2] - 2026-12-31

### Fixed

- On phones, the pages to sign in and to create an account were much wider than the screen, with the form squeezed on the left. They fit the screen again.
- On narrow phones, the seconds per move of a byo-yomi clock did not fit on one line when creating a game. The seconds and the periods are now under their names, with the whole width for the buttons.
- On narrow phones, the draft explorer's table no longer runs past the edge of the screen.
- "Too many pending challenges" left no way out: the challenges stayed for up to two hours with nowhere to cancel them once their page was closed. A new challenge to the same player now takes the place of the one before, and when the limit is reached the dialog lists your pending challenges, each with a button to cancel it.

## [0.32.1] - 2026-12-31

### Changed

- In Portuguese, the site writes the name Komugi without an article.

## [0.32.0] - 2026-12-31

### Changed

- At every strength, Casual included, Komugi avoids moves that let you force mate in up to three moves made of checks, and when it can mate you that way, it does so at once. While it thinks, it also proves such mates in the positions it looks at, for either side. These mates often begin with a quiet-looking drop, which its search could overlook. A move can take a little longer.
- A puzzle far below your puzzle rating (400 points or more) no longer changes it, solved or missed, and the page says so. Before, running through the easy puzzles left at the end raised the rating little by little. New ratings, still provisional, count every puzzle.
- Four puzzles that win material are out of the collection: after their first move, other moves were as good as the solution's, and the page marked them as wrong.
- The Snowflake symbol has a new drawing, chosen by the players in a vote on Discord. Emblems that use it change on their own.

## [0.31.0] - 2026-12-30

### Changed

- On tablets held on their side and small windows, the card of a game, a puzzle, a practice position or a game against the computer sits beside the board, under the players, with the head to head after it, and the chat and the tips go right under the board. Before, they were all in half of a row further down, away from everything else, so the task of a puzzle was out of sight.
- On a tablet held upright, the board takes the whole width of the page. Each player is one row with the name, the hand and the clock, the moves are one line, and the card goes under them, beside the buttons. The zen mode has the large board there too.
- The analysis board and the studies also have the large board on a tablet held upright, with the hands above and below it, and the moves and the comments under it.
- The choices for what a tap on a tower shows (Preferences) also apply to tablets held upright.
- A change of email still waiting for confirmation can be cancelled on the account page, and a new password cancels it too.
- Arena games can't be aborted, as on lichess: resigning before the first move is a loss, and whoever doesn't make their first move within a minute is paused until they come back, even with the page open.
- An account whose email is not confirmed within 7 days is deleted, which frees its username and address, and only confirmed ones count among the site's players.
- After too many tries, the message says how long to wait.
- Asking for the confirmation email again no longer ends the link sent before: whichever arrives works.
- The draft explorer counts a game as soon as it ends, instead of every 10 minutes.
- A tie in a season's standings that Arenas played and best result do not settle goes to who reached the points first, instead of the name.
- The Arena's top 10% trophy starts at 31 players. With fewer, the top 10% was already the podium.
- A scheduled game loses its opponent when one blocks the other, and is called off without a no-show when the site was down at its time. Someone who signs up in the last 10 minutes no longer costs a no-show to a creator who is not there.
- An Arena or a Swiss the site was down for is canceled instead of starting late.
- When a Discord account is linked to yours, the bell and an email tell you. After a new password, or signing out your other devices, link Discord again to play with your account inside it. The link and its rank stay.
- The site opens faster: the first visit downloads about 30% less code, and each page's own part when you go to it.
- In a study and on the analysis board, the moves of the list can be reached and opened with the keyboard. In a study, Shift with the up or down arrow goes to another variation.

### Fixed

- On a computer, when the cards on the left were longer than the board, the players and their hands were pushed down with them, sometimes below the board. They stay centered on the board.
- On phones, the line of moves of a long game opened on the first moves. It opens on the last one.
- The analysis board had empty gaps around the hands, on computers and tablets, and showed only a few moves. The moves take all the room beside the board.
- On tablets held on their side and small windows, a study's buttons were far below the board. They are right under it.
- On a device whose clock was ahead, the Puzzle Streak and Puzzle Storm records of the account disappeared after a run, and the run was not saved. A run that could not be sent also no longer goes to someone else's account on a shared browser, nor is it saved twice.
- Opening a finished game and saving a long study are faster.
- When the site opened while the server was restarting or the connection failed, it stayed signed out until reloaded. It now signs you back in on its own, and a Streak or Storm run finished meanwhile goes to your account.
- An open seek, or a challenge sent from a profile, is withdrawn when a tournament, a scheduled game or a rematch starts for its player, so nobody ends up in two games at once.
- A rematch offer ends when its player leaves the game, and a rematch no longer takes over a page that shows something else.
- In Puzzle Racer, a move lost with the connection, or pressing Skip twice, could freeze the score until the end of the race. The page goes back to where the race really is, also after a reload in the middle of a puzzle.
- What does not load now says so, with a button to try again, and is asked for again when the connection returns. Before, some pages stayed empty, showed as if there was nothing, or never finished loading.
- Going quickly from one player, tournament, game or search to another could show the previous one. Enter in the player search could also open someone other than the name typed.
- In a study, a change that could not be saved is kept and sent when the connection returns, even after opening another chapter, and the reason shows when it is refused.
- The countdowns, the puzzle of the day and the holidays follow the server's clock, so they are right on a device whose date or time is wrong.
- Searching studies by title finds them whatever the case and the accents, and searching games by number of moves is much faster.
- Bookmarking a game past the 200 the list shows says so, instead of keeping it out of sight. Remove one to add another.
- A puzzle left open while the site was updated keeps its first try, and an update no longer changes the puzzle of the day halfway through it.
- With hundreds of puzzles solved without an account, already solved ones could come up again.
- Repeating a lesson or a practice position without doing better no longer shows as new progress in your activity.
- A study or an import too large to be saved says so, instead of looking like a lost connection.
- An error in one part of a page no longer leaves the whole site blank: a message offers to reload or go to the home page.
- When accepting or canceling a challenge, signing out, downloading your data or changing the language fails, the page says so. The preferences also say when the browser does not keep them.
- Losses to a player without an account, or to one who deleted theirs, were missing from a profile's counts and records and from the searches for losses.
- A bookmarked game of other players showed as won or lost by you. It names both players and who won, and one still being played says so.
- With several premoves on, or while building a blind draft, the piece you had picked could be let go on its own. It stays picked.
- On touch screens, dragging a piece from the hand could scroll the page and leave the piece stuck on the screen, and a second finger could take over the drag.
- After an Arena or a Swiss tournament ended, the button to see the next one did nothing on that same page.
- In the draft explorer, a second click before the page answered could take a move of the position before.
- A preference changed in one tab applies to the others, instead of being undone by the next choice made there.
- Inside Discord, signing in with your password, or an update of the site, could cut you off from the rooms of the call. The page connects again on its own, and says when the rooms could not be updated.
- A blind draft that nobody confirms ends after 7 days, instead of staying among your games for ever.
- The copy of your data now has the Arenas and Swiss tournaments you joined, how each Puzzle Racer race went and the chats you muted.
- An email the mail service could not take at that moment is sent again on its own.
- When creating an account, some correct email addresses were taken for typing mistakes, and some mistakes were not noticed.
- Saving the profile with something wrong in another tab did nothing. It now opens that tab, at the field to fix. The profile also no longer opens for editing with an empty emblem and title when they could not be loaded.
- After changing the password, the list of devices showed the ones just signed out.
- Changing two privacy choices in a row could leave the page showing something other than what was saved.
- Leaving the page while two-step verification was being turned on, or signing out during the tour of the site, could leave the page in the wrong state.
- When Discord does not answer, the roles and the posts of an account unlinked or deleted are removed as soon as it does, and checking the link says so. A game Discord refused to post can be posted again.
- Reloading the page, or losing the connection for a moment, no longer withdraws a challenge sent from a profile.
- After a restart of the site, the clock of a game goes on from where it was, instead of giving back the time of the current move.
- When a weekly Arena does not start, the message on Discord says how many players that Arena needed.
- When your opponent moved while you were dragging a piece, the piece went back and the move had to be made again. It stays under your finger and can be played.
- On a phone, the menu that asks whether to capture or stack was cut off at the edges of the board. It also answers to Enter and Space, and the pieces no longer slide when the system asks for less motion.
- In a lesson, a move that leaves the goal out of reach says so and asks you to restart. Before, the exercise went on with no way to finish it.
- The computer at levels 4 and 5 weighs every piece of a tower it can capture, not only the one on top, and answers at once when it has a single move. In a draft where done comes with the last placement, it builds its army instead of ending the draft at random.
- A game record that starts in the middle of a draft can be imported back, and a position right after the draft with a Marshal attacked is accepted in studies, the board editor and the game against the computer.
- With more than one game open, an error in one no longer takes back a move or shows a message in another.
- On a slow connection, the site opens after a few seconds instead of waiting for the server to say who is signed in. After a restart of the server, the pages reconnect at different moments, so it answers sooner.
- A click on a notification opens its game even when the page already open does not answer, and a link to a part of a page goes there also when the page takes a moment to load.
- Two quick clicks on a quick game no longer ask for two.
- When creating a game, choices left by a visit to Discord that you gave up on no longer come back later.
- The note of a bookmark goes away with it, and the page says when the bookmark could not be loaded.
- Importing a text too large to be a game, or a file that cannot be read, says so.
- Alt with the left arrow goes back in the browser without also moving through the game, and the arrows no longer move the game while you scroll the chat or have a dialog open.
- Going through the moves of a long game is lighter.
- Against the computer, a game left for later remembers the time really left on your clock, and a move can no longer be taken back after it ran out.
- When the computer cannot answer in a practice position, the page says so, with a button to try again. In a mate lesson, a move that could not be checked is taken back without costing a star.
- When the puzzles cannot be loaded, Puzzle Streak, Storm and Racer also say so, with a button to try again.
- The seconds won or lost with the last move no longer stay on the page after a Puzzle Storm run ends.
- The board editor shows every piece in the hands of a position, also those its mode does not have, so they can be taken out.
- In the screen reader mode, a wrong try is read every time, a resignation waiting to be confirmed is dropped when a move is played, the numbered moves no longer apply to another position, and typing is faster.
- The tour of the site waits for a page that takes long to load, instead of skipping steps or closing without a word, says when it could not start, and follows a button that moves. With the keyboard, Tab stays in it, and closing it takes you back to where you were.
- A dialog no longer closes when you select its text and let go outside it, and the page behind it no longer scrolls.
- The time left in correspondence games, in the bell and on the home page, goes down by itself instead of staying as it was when the page opened.
- The home page no longer moves when your games in progress arrive, nor any page when the holiday decorations do.
- The holiday events no longer show as paused for a moment while the site opens.
- With a screen reader, the player search in the header says which name the arrows are on, and the header says when the site is reconnecting.
- Turning off the usage statistics in one tab turns them off in the others too.
- In the search for games, a rating or a number of moves written with decimals no longer makes the search fail.
- The list of players comes back on its own after an update of it fails.
- The links of the preferences' index take the keyboard to the section too, and respect the choice for less motion.
- The warnings about the colors of a custom board compare them with the pieces you chose, not always with the ivory ones.
- On the profile of someone with more than 2,000 rated games in a mode, the number of rated games stopped at 2,000.

## [0.30.1] - 2026-12-29

### Added

- When the year in review opens, on January 1, the home page shows a banner that leads to it, and the bell tells you once that yours is ready, if you played enough games in 2026 to have one.

### Changed

- For moderators, Komugi's review of a game says about how long is left, and marks each inaccuracy, mistake and blunder as soon as it finds it, instead of all at the end.
- The Tiger symbol has a new drawing, fiercer, chosen by the players in a vote on Discord. Emblems that use it change on their own.

### Fixed

- On a phone, the balloon that shows the pieces of a selected tower could cover the very squares it can move to, captures included, so a legal move looked impossible. It now opens where it hides none of them or, when there is no such place, as few as possible.

## [0.30.0] - 2026-12-29

### Added

- What's new, at `/news` and in the Community menu: what changed in each version, in a few words and in English, Portuguese and Spanish, with links to try it. The home page shows the latest in a small card; close it, or open the page, and it stays away until the next news.
- A new milestone, Day by Day, for solving the puzzle of the day 7, 30 and 100 days in a row. It unlocks the Paper crane symbol for your emblem, with one more crane at each level, and the puzzle of the day card on the home page says how many days are left for the next one. Your best streak counts, even one from before.
- A seal beside the result when a game ends, in games between players and against the computer: 詰み for mate, 投了 for a resignation, 時間切れ for running out of time, 千日手 for repetition and 引き分け for the other draws. It comes from a player's idea. The text beside it still says how the game ended.
- A contributor mark on the profile of the players who helped build ligungi with code, rule corrections or translations. It says what they helped with and leads to the About page. The maintainers give it, always asking first, and it brings no advantage. It comes from a player's idea.
- The delay of your connection, at the bottom of the account menu (the gear, without an account): the round trip to ligungi, how much of it is our server, and signal bars. It leads to a new page, Connection, that says in words whether the delay is on your side or ours, what to do about it, what it costs on the clock and what to expect in each region. Nothing measured is kept.
- A Costs page: what it costs to keep ligungi online, item by item, in reais and roughly in dollars, and who pays for it. Supporting ligungi still gives no advantage in the game.

### Changed

- On a phone, who won and how the game ended show right above the rematch button. Before, you had to scroll down to the game's card.

### Fixed

- On a phone held sideways, the site's header was missing on every page, and with it the menu, the search, the notifications and your account.
- In Portuguese and Spanish, the text of Mentions, the Press kit and Accessibility disappeared for a moment when you opened them straight from a link.

## [0.29.0] - 2026-12-29

### Added

- The Arena page tells you when you're not being paired because your connection dropped, with a button to reconnect. Before, it could go on saying you were waiting for a game.
- Premoves in the draft and with pieces from your hand, rated games included: while your opponent thinks, pick your next piece and its square, and it is placed as soon as your turn comes. Before, only a piece on the board could be premoved, and only after the draft. Click the board to cancel. A piece meant for the draft stays in your hand if your opponent ends the draft first.
- Preferences have a new Premoves choice: none, one (as until now) or several, which lines up moves in order in games with a clock: as many pieces as you want in the draft, and up to 10 moves after it. The board shows them played, and a list beside it has buttons to undo the last one or clear them all. When one is no longer possible, it is dropped with the ones after it, and the page says so. Declaring done is still up to you.
- Premoves are kept on the server: they are still there after you reload the page, and are played even if your connection drops.
- Two new puzzles from games played on ligungi, suggested by a player: a mate in one and a material win.
- Defense puzzles, asked for by a player: your opponent is about to mate, and only one or two moves stop it. They come from games played on ligungi and have their own theme on the puzzle page.

### Changed

- For moderators, Komugi's review of a game marks moves more fairly: a move that seems costly is compared with the one Komugi would play, each position with a search of its own, and small drops in a game already decided are no longer marked. Reviews kept in the browser start over.

### Fixed

- The Arena no longer pairs you with the opponent you just played while other players are free or about to be. It could happen when the other free players were left out of that round, and the same two met several times in a row.
- The premove notice beside the board writes the move in the notation you chose, and goes away when the game ends before the premove is played.
- Once you have tried every puzzle, the ones you never solved come back, for no rating. Before, the page said there were none left with your filters, and the button to see every puzzle did nothing.
- When the puzzles cannot be loaded, the page says so, with a button to try again, instead of saying there are none left.
- The puzzle of the day on the home page changes when the day does and when you sign in or out, without reloading the page.
- Today's puzzle also counts for your streak when you open it by its own link and solve it after a wrong try.
- New puzzles no longer take away streak days from before the streak existed, and without an account a streak longer than 400 days is no longer cut.
- During the holidays, buttons with only an outline, such as Play with a friend on the home page, are solid: the fireworks no longer show through them.
- The − and + of the pieces in hand in the board editor, and the page numbers of the ranking, are centered in their buttons.

## [0.28.0] - 2026-12-28

### Added

- Moderators see, in a new Ratings tab of the moderation page, the players who gained many rating points in the last 90 days from accounts that play mostly against them, with those accounts and what each one gave, to spot second accounts and arranged games. Only a hint, never proof: friends who start playing together look the same, and playing rated with friends is fine.

### Changed

- In mate puzzles, any move that wins by force in the moves left is now right, attacking the Marshal or not, down to leaving the opponent without a legal move. Before, a winning line could be marked wrong when it did not end in check. It holds for the puzzles, Streak, Storm, the Racer and the puzzle of the day.
- Mate puzzles with too many ways to win are out of the collection: they taught little, and each marked most right answers as wrong.
- A puzzle shows its code from the start, so it is easy to tell others about it.
- The lessons and the rules explain better how the pieces that jump move: only forward, and the Archer's arrow flies in a straight line, so a taller tower right in front of it or on the forward diagonal blocks a jump to the side. A new exercise shows it.
- On screens larger than 1920x1080, the text, the menu, the panels beside the board and the pages grow with the window, instead of staying as small as on a laptop. Up to that size nothing changes, and neither do the streaming overlays.

### Fixed

- A move played while the connection fails, common on phones after switching apps, no longer leaves the board stuck with your clock running. The page shows it is still sending your move, sends it again as soon as the connection is back, and gives the turn back if the server refuses it. The site also notices much sooner that a connection died, and checks it when you come back to the page.
- A puzzle you solve after a wrong move now counts as solved right away. Since 0.27.1 it counted only if you pressed "Start over" and solved it again; now the move comes back, you go on, and the puzzle is yours. Your puzzle rating still moves only with the first try.
- A puzzle result that cannot reach the server (with no connection, for example) is no longer lost. It waits in your browser, the page says so, and it is sent when the connection is back or when you return to the puzzles, in the order you played. The puzzle of the day is kept the same way while its day lasts.
- The Opened Gift of the holidays now says that the 12 Christmas puzzles are counted separately: it asks for the puzzle of the day.
- The game, the analysis board and the games against the computer are centered on wide screens: from 1920 pixels on, they stayed on the left with a wide empty strip beside them.

### Security

- The server no longer searches for mates to check a puzzle's solution, which a crafted request could make last many seconds, stopping the site for everyone meanwhile. It looks the answer up.
- A WebSocket message the server refuses (too large or malformed) no longer stops the whole server, which interrupted every game and tournament until it restarted. Only the connection that sent it is closed now. Site operators should update: any visitor could do this, without an account.
- The WebSocket library (`ws` 8.23.4) is up to date, with fixes for two flaws that let a client overload a server.

## [0.27.1] - 2026-12-23

### Fixed

- The puzzles' solved count no longer goes down when you come back to the page: a puzzle you solve after a wrong first try now counts as solved on your account too, as it already did on screen, while your puzzle rating still moves only with the first try. Solving it again after showing the solution does not count, for the solved count or for the puzzle of the day's streak.

## [0.27.0] - 2026-12-23

### Added

- The puzzle of the day card on the home page shows what the puzzle asks (side to move, kind, rating and tries) and your days in a row with it solved, with the last 7 days and your best run. A day counts once you solve it, however many tries it took. Once solved, the board says so, with your puzzle rating change, and the time left until the next puzzle shows below. Kept on your account, or in the browser without one.
- A new mate puzzle from a game played on ligungi, sent in by a player.
- An email on every account, only to confirm it, recover it and tell you about its security: never shown to anyone, the moderators included, and never used for newsletters. Signing up asks for one, and a link sent to it confirms the account before you play. "Forgot your password?" on the sign-in page sends a link (valid for 1 hour) to a confirmed email, by username or email; the new password signs the account out everywhere. Account > Security shows your email and changes it with your password: the new address is confirmed by a link, the current one is told and stays until then. Accounts created before have until February 1, 2027 to add and confirm one, with a reminder on the home and account pages; from then on, an account without a confirmed email can only confirm it, sign out, download its data or be deleted, until it does. An address whose domain cannot receive emails is refused, and the email field suggests a fix for a mistyped domain ("Did you mean gon@gmail.com?").
- A Swiss tournament every Sunday at 18:00 UTC, from 10 January 2027: Advanced, rated, 4 rounds, at `/swiss`, its clock taking turns with the Arena's (15+10 when the Saturday Arena is 10+5, and 10+5 when it is 15+10). Join before the start; every round pairs everyone still in by score, never against the same opponent twice, and takes you to your game with a notice. A win is 1 point, a draw a half, a bye 1; a game you don't start within 3 minutes is lost by forfeit and withdraws you, and when neither player shows up, both lose. Ties go to Buchholz, then Sonneborn-Berger, wins and rating. The standings show each round's result with its game, and the pairings of every round. Komugi and the computer from set-up positions rest during it, as during the Arena.
- Moderators see on the moderation page how many emails each of the site's mailboxes sent in the last 24 hours, against its daily cap, and on each of the last 30 days.
- Moderators see, on a player's profile, the other accounts used from the same network in the last 30 days, with how many networks they share and when, to spot one person playing with several accounts. Only a hint, never proof: a school, a family or a café share one network too.
- Moderators see, on a player's profile, a "Fair play signals" section: in the player's latest rated live games, the rhythm of their moves as the server measured it (a think time almost the same on every move, whatever the position, is pointed out), how often their page lost the focus and for how long during their turns, and presses on the board made by a script; and the tries to load Komugi while the engines rested for a tournament, signed in as the player or from a network they used. Signals only, never proof: a moderator decides, with the games. Players in the screen reader mode or who type their moves are left out of the page's signals.
- Moderators can compare, on a player's profile, the player's moves with Komugi's choices in their latest rated live games, next to their opponents' in the same games: how often they played Komugi's first choice or one of its three best moves, and what they gave up per move. It runs in the moderator's browser and is kept there only; a signal to look at the games, never proof, since strong honest players match Komugi often too.

### Changed

- The Weekly Arena's clock takes turns each week, 10+5 one Saturday and 15+10 the next, from the weekend of 9 and 10 January 2027, when the Arena is 10+5 and the Sunday Swiss 15+10; each weekend, the Swiss plays the other clock. Players asked both for more time to think and for a faster pace; every Arena counts the same for the rating and the season. The Christmas and New Year Arenas stay at 10+5, and the final standings wait up to 90 minutes instead of 60 for the games still running at the end.
- The Christmas and New Year Arenas start with 2 players instead of 4, so their gifts can be earned even in a quiet week. A champion trophy still needs 4 players.
- Privacy: for fair play, each account now keeps for 30 days a fingerprint of the networks it is used from (a keyed code made from the IP address, never the address), which only the moderators compare, never see, and which is in your data download and deleted with your account.
- Privacy: for fair play, rated live games now keep for 90 days the time you took for each move and, during your turns, how often the page lost the focus, for how long, and presses on the board made by a script; tries to load Komugi during a tournament are kept for 30 days with the network fingerprint and the browser family. Only the moderators see them, never as proof alone, and they are in your data download.
- A puzzle's analysis board button appears only once the puzzle is over, so Komugi's evaluation cannot be looked at before the first try counts.

### Fixed

- A Puzzle Streak left midway, by leaving the page or when a phone closes the tab in the background, goes on where it stopped when you come back, instead of being lost; it stays in your browser, for the account that played it, until it ends.

## [0.26.1] - 2026-12-19

### Added

- The Christmas Arena (December 26) and the New Year Arena (January 2) go by their names on the home page, the Arena page, the stream overlay and the shared image, with a line on what they give: 3 games for the Wreath frame or the Fireworks symbol, and the Christmas Champion or New Year Champion title for the winner.

## [0.26.0] - 2026-12-19

### Added

- Your lixiangqi profile can be linked from yours, next to lichess, lishogi, lidraughts and libaduk.
- On the Arena overlay for streams, the commentator can draw arrows with the right button and go back through the game to talk it over: the arrow keys, the mouse wheel or a click on a move, with a gold edge on the board and a sign above the moves while it is not the current move (End, or a click on the sign, comes back). Beside the game, the standings mark who is playing, waiting for a game or paused.

### Changed

- New icons for the illustrated pieces, chosen by the players in a vote on Discord and drawn after the arms and armor of Sengoku-era Japan: a kabuto with kuwagata horns for the Marshal, a truer katana for the Samurai, a jūmonji yari for the Lancer, a horse's head with a full mane for the Knight, the jingasa with a band for the Soldier, a yagura watchtower for the Fortress, a bronze ōzutsu on a wooden stand for the Cannon, a drawn bow for the Archer and a tanegashima for the Musketeer. The General, Lieutenant General, Major General, Ninja and Tactician keep theirs, and the trace style follows the new icons.
- The holidays start and end at the same moment for every player, on the days of UTC, instead of at midnight of each player's time zone. Christmas starts on December 20 at 00:00 UTC (December 19 at 21:00 in Brasília), and the gifts can be earned until January 7 ends in UTC.
- The Arena overlay for streams shows when a player went berserk, with the swords, and of the players' titles only Arena Champion.
- The Arena overlay numbers the last moves by round, a move of each side, as the game page does, instead of counting each side's move apart.
- The Arena page tells a paused player apart from one who left the page: a ring instead of a dot, and Paused when you point at it.
- The server's error messages are in English, the same text the site shows in English. The site still shows each error in your language, as before; this only changes the text sent along with the error code, for anyone using the API directly.

### Fixed

- Showing the Arena on a stream no longer gets the streamer paired: the overlay only watches, so a player who joined and opened it in the same browser is no longer taken for being on the Arena page, and their seeks, challenges and games no longer count them as there because of it.
- The title picker in the profile editor wraps onto more lines instead of squeezing every title into one row, which made long names overlap.

## [0.25.0] - 2026-12-18

### Added

- Wrapped 2026, the year in review, from January 1 at ligungi.org/wrapped, once every game of the year counts: your games and your share of all the games of the year, your time at the board, how far your pieces traveled, your favorite piece, your best win, your rival and the players you met most, where you played, your way of playing and a player profile among eight, your puzzles and achievements, and the community's year, in a few screens. Each screen can be shared as a picture. With fewer than 5 games, or without an account, it shows the community's year.
- A new mate puzzle from a game played on ligungi, sent in by a player.
- Post on Discord from the quick game: while your game waits for an opponent, a button posts it in our Discord's #matchmaking, or offers to link Discord first.

### Changed

- Friendly sites now include lixiangqi.com, for xiangqi (Chinese chess), also built on lila, and PyChess, for chess variants from around the world.
- An open game with a clock now waits 2 minutes for its player to come back before it closes, so a reload, a phone that locks or a switch to the Discord app no longer closes it.
- The Discord #matchmaking channel keeps only the games you can still join: a post leaves the channel 10 minutes after its game started or closed.
- Profiles with many correspondence games stay short: one line says how many are in progress and how many wait on the player, and the new In progress tab of the games lists them, those waiting on the player first, with the time left for the move. A live game still shows on top.
- Signing up in the middle of a game played as a guest makes that game yours: it counts on your new account.
- Puzzles solved and Puzzle Streak and Storm runs played without an account no longer move into the account you create, since its puzzle rating and rankings stand only on what it solved itself. Lessons and practice still do.

### Fixed

- Wearing the title of a milestone (such as Pioneer) or of a holiday gift no longer fails with "Invalid emblem".

## [0.24.1] - 2026-12-18

### Added

- Milestones, a group of achievements apart from the others, for being here: Pioneer (an account from 2026), Season 0 (a game in an Arena of the first season), Veteran (a level for each year of your account in which you played) and ligungi's Birthday (a level for each November 12 week you play in), which keep the date of each level. Those who already have one get it now, with a notice. The Cake shows a candle a birthday, and the new Veteran frame changes metal with the years.
- Two new mate puzzles from a game played on ligungi, sent in by a player.

### Changed

- The profile page is now one editor beside your profile's card, which shows every change as you make it and what is still empty. The emblem's parts are in tabs and groups with how many you have, items earned since your last visit are marked new, and a locked one can be tried on before you earn it. One button saves it all.
- A deleted account now shows as "Deleted account" instead of "Anonymous", which is for players without an account. It stays in the standings of the Arenas it played, with its place and points, so nobody's place and no season changes when someone leaves; its trophies go, and nothing links it to the person.

### Security

- The server's WebSocket library (ws 8.23.2) fixes two ways a remote client could bring the server down: one by exhausting its memory, one through an uncaught exception.

## [0.24.0] - 2026-12-18

### Added

- Christmas and New Year on ligungi, from December 20 to January 7: lights and snow, then a straw rope and fireworks, over the whole site. A new screen, on the menu at the top and on the home page, has what is new to try: four boards and four sets of pieces to mix as you like, and a little bell that rings with each move, with a button to hear it first. Your own board and pieces come back by themselves when it ends, and the decorations can be turned off.
- Eight gifts to open during the holidays (December 20 to January 7), with small tasks: games against other people, the puzzle of the day, the Arenas of December 26 and January 2. Each one gives a title and a symbol or a frame for your emblem, yours for good.
- The 12 Christmas puzzles: one opens each day from December 25, from the easiest to the hardest, and solving them all gives the Candy cane frame.
- A prize only one player will have, for the first mate of 2027 in a rated game.
- Ten symbols, eight colors and a frame for the emblem, open to everyone during the holidays. After that, what you wore before comes back.
- When you win a game during the holidays, snow or fireworks cross the board for a moment.
- On December 31, the home page counts down to 2027, when the first mate of the year starts to count.
- The page to stream the weekly Arena dresses up for the holidays too.
- A page of events, in the Community menu: how long until the next one (also on the home page in the last week), which one is on now and, once it is over, when it comes back.
- Invisible pieces, a harder memory training: in Preferences, "Pieces on the board" now offers shown, color only (the training as it was) and invisible, an empty board with only the last move marked. The hands always show their pieces, every possible move has the same mark, and a check is written beside the player's name instead of marking the Marshal. For your casual games, the computer and analysis.
- The common questions of the rules page start with how Gungi compares with chess, shogi and Go, with a table and a tip for players of each.

### Changed

- Playing without internet works in a browser tab too, not only in the installed app: once you open the page to play against the computer, the lessons, the analysis board or the rules, the browser keeps them (about 1 MB, and nothing if your browser saves data), and the "no connection" page links to them.
- Komugi plays and evaluates without internet if you already used it on that device. Offline too, it rests during the weekly Arena and keeps off the positions at or near your correspondence games and those without a clock.
- The privacy policy says what we will note during the holidays: which of their puzzles you solve with your account.

### Fixed

- Memory training: dragging a piece on the board no longer shows what it is, and neither do the tooltip of a hovered square and the menu of a partial betrayal, unless peeking is allowed.
- Zen mode on a phone: the button to leave no longer covers the opponent's clock. It sits under the game, or is only an icon with the phone on its side.
- Home page: the "Suggested" label of the quick games sits on the card's border, so it no longer touches the clock on a phone.
- Sounds play again in the installed app (the Microsoft Store one included), where none did.
- The installed app, opened for the first time just after an update of the site, did not keep its pages for offline use until opened again.

## [0.23.0] - 2026-12-16

### Added

- A page to stream the weekly Arena: add ligungi.org/arena/overlay to OBS as a browser source and it shows the countdown and who joined, the game of the moment with a second one beside it, the standings between games and the podium, changing by itself. Clicking the small game brings it to the big board. The FAQ explains how to use it.

### Changed

- Komugi's evaluation, and the computer from a set-up position, are now off during your casual games against other people too, as they were during rated ones: help is against the rules in both. With a clock, they come back once the game ends; in correspondence and games without a clock, only the positions at or near your game are refused.

### Fixed

- While you have a correspondence game in progress, neither Komugi's evaluation nor the computer works from a position set up a few moves away from it. Only the game's exact position, and the lines through it, were refused.
- A correspondence game whose draft has just begun no longer turns the evaluation off for every other draft.

## [0.22.2] - 2026-12-16

### Added

- Komugi rests while an Arena is played, for everyone and on every page, so nobody gets help from it: from 10 minutes before the start no new game begins against it, and from the start until the last game ends it neither plays nor evaluates positions. So does the computer from a set-up position. A game against them when the Arena starts pauses and goes on afterwards.
- A game against the computer is kept in the browser until it is over, so closing the page no longer loses it: the computer page offers to go on with it.

### Fixed

- While you have a rated game with a clock in progress, the computer plays from no set-up position, as the analysis already gave no evaluation. It refused only the exact position of the game.

## [0.22.1] - 2026-12-16

### Added

- A page with every achievement, in the Community menu: how to get each one, what it unlocks and how many players have it, with yours marked. Profiles link to it.

### Changed

- The Shadow achievement names the piece with its kanji too, as the Ninja (忍) is also known as the Spy.
- Profiles show achievements and Arenas before the list of games, unless you follow a link to some of the games. The games in progress past the first ones are behind a button, and on your own profile the achievements still to earn are folded.

### Fixed

- The activity list of a profile scrolls from the keyboard, and two labels have enough contrast: the season in progress in the dark theme, and the count on folded options in the light one.

## [0.22.0] - 2026-12-16

### Added

- Analysis: Komugi's evaluation of the position, off until you turn it on. It shows White's expected score, with the chances of a win, a draw and a loss, in a bar beside the board and above the moves, the line it expects and its best moves, which you can play from there, and draws the best one on the board. A forced mate in up to three moves is proven and shown instead. It runs in your browser (about 20 MB the first time), for Advanced games with the rulebook draft. Your choice is remembered, but from a puzzle or a practice position it waits for you to turn it on, so it doesn't give the answer away. It is off while you have a rated live game, and on the lines of your rated correspondence games.
- Puzzle ranking, beside the leaderboards of the modes: the 10 best puzzle ratings and the 10 players who solved the most in the last 30 days. Only players who choose to be on it show there. Whoever would be in the top 10 is asked once, after solving a puzzle, and it can be changed on the page or under Account > Privacy. Everyone sees their own place, in private. Only the first try at each puzzle counts, and puzzles solved without an account stay out.
- Puzzles solved with an account are checked by the server, which plays your moves and times the try: one solved faster than anyone could does not count for the rating. Moderators see who solves many in a very short time.
- Emblems: every player has a picture beside their name on their profile, in games, challenges, scheduled games and on the players page. It starts from their name, and Account > Profile changes its symbol (animals, nature, masks and objects), color, background and frame.
- Achievements and titles: ten achievements for rated games and Arenas, such as winning after a betrayal, giving mate with the Ninja, beating someone 200 points above you, reaching 1 dan or winning an Arena. Each gives a title to show beside your name and unlocks a symbol, a color or a frame; the Gold color belongs to the champion of the latest Arena only. They show on profiles, a notice tells you when you earn one, and what you did before this version counts.
- Say whether you liked a puzzle once it is over. The moderators see which ones players did not like, to take the bad ones out.
- Profiles list the puzzles made from the player's games, with the ones you solved marked. Which game each one comes from shows once it is solved, as before.
- The browser's console warns against pasting code there, a common way to steal accounts, and points whoever wants to contribute to the repository.

### Fixed

- The theme filter of the puzzles lists only themes that have puzzles in the mode picked.
- Country flags show again beside names (missing since 0.11.0).
- Places on the leaderboards, profiles and players page have enough contrast in the dark theme.
- Analysis opens with the board on the side you were looking at, from puzzles, practice, games against the computer, studies and games. It always started from White's side unless the game was your own.
- Analysis: the move list scrolls to the move shown, can be scrolled from the keyboard (in studies too), and its numbers are easier to read.

## [0.21.0] - 2026-12-15

### Added

- Chat between the two players of a game, when both have an account and are 18 or older. Only they read it: spectators do not. An account less than 7 days old answers with ready-made phrases ("Good luck", "I'm new here", "Good game", "Thanks"), which each player reads in their own language, and writes freely after that. Messages hold up to 140 characters, addresses in them are not links, and the chat stays open for 10 minutes after the game. Messages that arrive while the chat is off screen, as on a phone, are counted beside the opponent's name, with a tap to reach them. You can mute the chat in a game, or turn it off under Account > Privacy.
- The chat is for players 18 or older, following Brazil's ECA Digital (Lei 15.211/2025); accounts are still for players 16 or older, and one created by a younger player than 18 has the chat off. Accounts from before this version give their date of birth once, before they read or write in the chat. The date is only checked, never stored.
- The terms of use forbid anything that violates the rights of children and adolescents, and say that moderation decisions can be contested, with an answer within 15 days.
- Reporting your opponent from a game sends its chat along, the only case where the moderators read it. They can take away a player's chat alone, for a while or for good, without suspending the account. Messages are deleted after 30 days, or when a report that holds them longer is closed.
- A chat with signs of a crime against a child can be set apart for the authorities: it leaves the game and an independent copy is kept for about six months, even if an account is deleted. The privacy policy says so.
- 83 puzzles at the Advanced level, from games Komugi played against itself: 48 mates, from mate in 1 to mate in 3, and 35 that win material.

## [0.20.2] - 2026-12-14

### Fixed

- The computer no longer ends the draft leaving the opponent, who moves first, a mate in one when a placement would stop it. It only looked at what the opponent could capture, so a mate by stacking a piece next to its Marshal went unseen.

## [0.20.1] - 2026-12-14

### Changed

- Node 24.24.0, a security release, in the server image and as the minimum version to develop the project.

## [0.20.0] - 2026-12-14

### Added

- Gungi TV: correspondence games have a section of their own below the live ones, the most recently moved first, and a channel (`/tv/correspondence`) that follows the one moved last.
- Lessons: a tenth stage, Common mistakes, with mistakes seen in games played on ligungi (a tall tower left in reach, a stack left open, a Marshal too far forward, a mate by drop) and ideas from the studies of egor, 019 and PurplePoison, credited in its intro. The Draft strategy stage now credits the studies of 019 its ideas come from.
- Lessons: two more stages. The Marshal at the front, from PurplePoison's study: as the second player, place the last pieces of the draft so that a White Marshal on the front rank has no move when the game starts, on several squares of that rank, and as White take a Black Marshal left at the front on the first move. Mate problems: the fifteen mate problems Tenppo composed, from mate in 1 to mate in 3, used with the author's permission.
- Puzzles from games played on ligungi: positions of those games where one move mates or wins material. Mates are proven by the search, and a material puzzle joins only when Komugi also rates its move the best, by a clear margin. Once you solve one (or look at the solution), it links to the game it came from, at that move, with the players' names. A game's address now opens it at a given move with `#` and the move number.
- Practice: three defense positions from games played on ligungi, each to hold for 20 moves against the computer at its strongest.
- Spectators: the game card beside the board says how many people are watching the game, besides its two players, for everyone, players included. Each account counts once, and so does each browser without an account, however many tabs it has open. The line is left out while nobody watches.
- Sound on your turn: a setting (off by default) that plays a chime, the sound set's notification, when the opponent's move makes it your turn, in games against people and the computer. It plays always, or only while the site is in another tab or window.

### Changed

- Mate puzzles also take a move that does not attack the Marshal when it forces mate just as fast, such as a piece that shuts the Marshal in before the mate, in the puzzle page, Storm, Streak and Racer. These moves are found once, when the puzzles are made, since proving one while you play could take minutes; 23 mates had one.
- Profiles call a game in progress by correspondence what it is, with whose move it is, instead of marking it live.
- A game without a clock counts as played live only while a move came in the last 10 minutes: Gungi TV, the home page's live games, the count of games being played and who is playing now leave it out after that, so one its players left no longer stays there for good, nor keeps them out of the Arena. Pages left open drop it at that moment too.
- A game without a clock is aborted after 7 days without a move while a player without an account is away from it, since nothing else would ever end it. Games between two accounts stay as they are.
- Terms of use: a study stays its author's, and one made public from December 14, 2026 on may be quoted in lessons, practice and puzzles, with the author's username as credit; earlier, unlisted and private studies only with the author's permission, and an author can ask for an excerpt to be removed. The study form says so, with a link to the terms, when Public is chosen.
- The computer drafts its army as players do: it mostly keeps the General and the Lieutenant General in hand, puts down most of its Soldiers and Fortresses, builds its towers on cheap pieces with the ranged pieces on top, and never stacks on its Generals. It used to place every General and Cannon and few Soldiers. Its drafts at levels 4 and 5 now leave almost nothing to take on the first move.
- The computer at levels 4 and 5 plays stronger: it now watches the safety of its Marshal and the opponent's (free squares around it and enemy pieces reaching it) and gives each piece in hand a value of its own, with numbers fitted to how Komugi judges positions rather than to the computer's own games. It scored 62% against the earlier version (about +90 Elo).
- Arena ties: a tie on points goes to the games between the tied players (when they all met), then more wins, then the points their opponents scored in the Arena, then who reached the score first. Ratings no longer decide a tie (performance did before). The standings list what broke each tie, and How it works explains the order.
- Arena pairings: a free player waits up to 20 seconds for an opponent closer in score who is finishing a game, and up to 5 minutes, while anyone else is still in the Arena, instead of meeting the opponent they just played again. The Arena page shows the rest after a game and these waits, with the reason and a bar with the seconds left.
- Weekly Arena: 3 hours instead of 2, still at 10+5. Its games last about half an hour, so 2 hours gave each player only 3 or 4 games; the Arena already scheduled moves to the new length, keeping who joined.
- Arena start: players who joined but are not on the Arena page when it starts are told in the bell and, with notifications turned on, on their devices, since only players on the page are paired.
- Arena end: games still running when the time is up now count. The Arena shows how many are left, and gives its final standings and trophies once they end (up to an hour after the end). Nobody can join after the end.
- Gungi TV, redone: the featured game keeps a board as tall as the window allows, whatever the number of games, with the players and their clocks beside it, what game it is, how many watch it, its last moves and a Watch button. The other games follow in a grid across the whole page, each saying how many watch it, and the mode filter says how many games each mode has. With nothing to watch, the page offers a game and the recent ones. On phones, the live channel sits beside the title and the modes scroll without a bar.

### Fixed

- The computer: levels 2 and 3 no longer miss a mate in one that only a drop gives, since they now try every move for one before choosing. In the draft, the computer no longer declares done with its Marshal attacked or with pieces the opponent, moving first, can take at once: it first places what closes them, and as the second player it builds its towers a rank further back. At levels 4 and 5, drafts that left 300 or more to take on the first move went from two thirds to a third.
- Studies: the author can declare done in the draft, as on the analysis board, so a chapter that starts with the draft can go on to the play phase.
- Komugi unavailable: the computer page says why the browser cannot run it. On a device whose processor lacks the instructions Komugi computes with (WebAssembly SIMD, which Firefox turns off on processors without SSE4.1), it says so, and on an address without HTTPS it asks for one, instead of only saying that the browser cannot.

## [0.19.0] - 2026-12-12

### Added

- Komugi, a neural network opponent, at Play against the computer: Advanced games with the rulebook draft, in four strengths (Casual, Focused, Sharp and Awakened), each with a cap on its thinking time per move. It runs in the browser. It is offered only for Advanced with the rulebook draft (greyed out in the other formats), and when it cannot make a move the game says why and offers to try again. The server must have its network and runtime installed (`scripts/komugi-assets.sh` downloads the published model release); otherwise the option is shown disabled. When the server does not answer, the form says it could not check and offers to check again, and the built-in levels stay available. A browser that cannot run it (no WebAssembly with SIMD, or a page not served over HTTPS) sees it disabled with the reason. Its first game shows the download of its network and the start of its engine. It is credited to its maker, chessai, beside its name and in the About page.
- Site tours: right after creating an account, a short guided tour of the home page is offered (it can be put off or closed at any step). Each step dims the page and lights only what it is about, and one asks you to click the item to go on. The tours live on a new page, Site tours (`/tour`, linked in the footer under Learn), where each can be taken again: first steps (quick games, creating games, open games, the menu, notifications and your account), a game (played against the computer: the board, the pieces in hand, the tower panel, the moves and the game actions), training with puzzles, the analysis board, the weekly Arena and the preferences. In English, Portuguese and Spanish.
- A press kit (`/press`, linked in the footer): the facts about ligungi, a short and a long description, its features, and the logos, artwork, link banners in the usual sizes (dark and light, with no words so they fit any site) and screenshots to download, with how to use them. In English, Portuguese and Spanish.
- Partial betrayal among the unofficial rules of casual Advanced games (the only mode with towers of three, so the only one where it makes a difference): the Tactician may swap only some of the enemy pieces of a tower, as gungi.io plays it, instead of all or none. When a tower offers several betrayals, the board's menu names the pieces each one swaps. The game lists, the Discord post and the game card say when it is on, and exports and imports keep it. Rated games and the draft explorer keep the rulebook's all or nothing.
- Blind draft among the unofficial rules of casual draft games, for correspondence games and games without a clock: both players build their army at the same time on the board, each without seeing the other's, and confirm it; once both have, the two drafts are played and the game goes on. The panel beside the board says when your opponent has confirmed, the bell and the notifications with the site closed tell both players to build, and the first move goes to the player who placed first or second.
- Draft variants among the unofficial rules of casual draft games: a full draft, where each player places all 25 pieces and nobody declares done, so the game starts with empty hands; and who makes the first move after the draft (who placed first, as in the rulebook, who placed second, or whoever finished the draft first or last). The game lists, the Discord post, the draft panel and the game card say which are on, and exports and imports keep them. Rated games and the draft explorer keep the rulebook draft.
- "Declare done" among the unofficial rules of casual draft games: with the last piece, in one turn, as gungi.io plays it, instead of on a turn of its own. In such a game the Done button becomes "Done with the next piece", a switch for your next placement (the `done` command of the screen reader mode switches it too, and "then done" in the queue of a correspondence draft marks the last queued piece); the game lists show it ("done with the last piece") and the game card says how done is declared. Rated games keep the rulebook's separate turn.
- "Who starts" among the unofficial rules of casual games: drawn when the game starts, as in the rulebook, so Black may start; rated games always start with White. The lobby, challenges, scheduled games and the Discord post show it ("first player drawn"), the color choice says that who starts is drawn, and a game Black starts says so in its card.

### Changed

- The Create a game window follows the order the choices are made: the mode and whether the game is rated first, since they decide what else is offered, then the clock and your color. Each type says what it means (a rated game changes your rating and always follows the rulebook). Scheduling is now a box to tick at the end, "Schedule for later", instead of a row of buttons near the top, and on phones the create button stays in reach at the bottom.
- The free draft moved into a new "Unofficial rules" section of casual games, closed until opened, which says while closed how many rules are on and which, with a button back to the rulebook. More community variations will join it.

## [0.18.2] - 2026-12-10

### Added

- Friendly sites: a Partners section, with The Hunters' Tavern, a community working to make Gungi popular and host a world championship, and De Outro Mundo, a Brazilian store whose Gungi board comes in a kanji edition and one with ligungi's illustrated pieces, with a note that it is meant for players in Brazil. In Portuguese the page is now called Sites amigos.
- A Mentions page (`/mentions`, linked in the footer next to the friendly sites): where we published ligungi, the catalogs where it has a page (BoardGameGeek, IGDB, IndieDB, Product Hunt, AlternativeTo, Libre Game Wiki, the Microsoft Store) and the posts where it was presented on Reddit and BoardGameGeek.

## [0.18.1] - 2026-12-10

### Fixed

- Moving through a page with the Tab key no longer leaves the focused button hidden under the site header, as happened with the board buttons beside Puzzle Storm.

## [0.18.0] - 2026-12-10

### Added

- Draw on the board while you think, as on lichess: drag with the right button for an arrow, or right-click a square to paint it. Hold Shift for red, Alt for blue or both for orange (in studies too); drawing the same shape again erases it. Drawings stay on your screen only, never reach your opponent, and go away with the next move or a click on the board. It works in games, against the computer, on the analysis board, in puzzles, Puzzle Streak, Storm, Racer and practice; on a phone or tablet, the pencil button turns taps into drawing.

### Changed

- The card beside the board now looks the same everywhere: puzzles, the puzzle of the day, practice, Puzzle Streak, Storm, Racer, the analysis board and studies follow the game card, with a heading that names the mode, the task with the color to play, a progress bar, and the links to the other screens as small buttons. It had no inner spacing on several of these screens.
- A player's profile now uses the width of the screen: who they are, their rating in each mode and their recent activity in a column on the side, and their games beside it, with the rating history in a tab of its own. On a phone the sections stay one under the other.
- Editing your profile is simpler: only the sites you use are listed, with a button to remove each one and a list to add another, a preview beside the form shows how your profile will look as you type, and the save button follows the screen while there are unsaved changes, with an option to discard them.
- On the analysis board, the draft's Done button now sits right under the move list, as in games, instead of in the tools under the board.

## [0.17.3] - 2026-12-10

### Changed

- Formatting tooling upgraded to Prettier 3.10.2 (development only; the site and the server are unchanged).

## [0.17.2] - 2026-12-10

### Added

- Post on Discord: when you create an open, correspondence or scheduled game, tick Post on Discord and the bot shares it in #matchmaking on our Discord, with your @, your rating, the settings and a link to join. The post updates when the game starts, someone signs up or it's canceled, and never names your opponent. It needs your Discord account linked, and the dialog lets you link it right there and brings you back with your choices kept. One post every 10 minutes. The privacy policy describes it.

## [0.17.1] - 2026-12-09

### Changed

- Once someone signs up for a scheduled game, its row in the Scheduled tab says who you play ("against alice"), so you see it without opening the game.

### Fixed

- A page left open from before an update no longer breaks the notifications when a new kind of notice arrives: it leaves that notice out until reloaded.

## [0.17.0] - 2026-12-08

### Added

- Scheduled games: in Create a game, pick Schedule and set a day and time, from 15 minutes to 7 days ahead, in your own time zone. The game shows in a new Scheduled tab of the home page's open games and on your profile, and the first player to sign up gets it. You both get reminders in the notifications an hour and 10 minutes before, can add it to your calendar, and confirm "I'm here" in the last 10 minutes; at the time, the game starts on its own. Leaving is free until 30 minutes before. A no-show never costs rating, but the second within 30 days closes scheduled games for 24 hours and the third for 7 days; in a rated game it counts twice and also closes every rated game for as long. Rated scheduled games are for accounts at least 7 days old that showed up for 80% of at least 3 scheduled games, and from 5 scheduled games your attendance shows beside your name. The privacy policy describes what is kept.
- The rules page answers the questions every beginner asks at the table: whether a piece can pass over another, whether a piece at tier 2 keeps its tier 1 squares, why a single piece cannot capture a tower of 2, what happens to your pieces in a captured tower, how far you can drop from the hand, what blocks the Archer and more, with links to the lessons that show them. It also covers the points where other sources most often differ from the official rules: when the draft ends, the all-or-nothing betrayal, no stalemate draw, what counts as a repetition and who starts.
- A quick reference to print (`/learn/sheet`, linked from the rules page): every piece with its movement at tiers 1, 2 and 3, drawn from the rules engine, and the rules of a turn, towers and the end of the game, on one A4 or Letter sheet in black on white, whatever the theme, in every language of the site.
- A glossary on the rules page: the game terms (tower, tier, ツケ, 新, the draft and 済み, territory, betrayal, mate, repetition and more), and a table of the piece names with their kanji, their Japanese reading and the other names they go by in manuals and other sites.
- Every piece now has a short line to remember how it moves, on the rules page and the quick reference ("every direction except the two backward diagonals", "a cross, longer forward and back than to the sides"); before, only 7 of the 14 had one.

### Fixed

- Clicking a section in the table of contents beside the rules page now moves to that section.

## [0.16.1] - 2026-12-07

### Added

- An optional clock against the computer, to practice under time pressure before a rated game: pick one of the quick pairing clocks (10+5 is the weekly Arena's) when starting the game. Only your clock runs, with its increment after each move, the computer takes its usual time, and running out of time loses the game.
- A streaming overlay: the address `ligungi.org/@/<name>/overlay`, added as a browser source in OBS or other streaming software, shows only the board, the hands, the players and the clocks of that player's live game, over a transparent background, and moves on to each new game by itself. It shows what any spectator sees, never the player's draft plan, even in a browser where they are signed in, and `?coords=0` hides the coordinates. The FAQ explains how to set it up.

### Changed

- The card beside the board in a game against the computer follows the one of online games: the mode as its title with the computer's level and style under it, how the game ended once it has, and New game and Export side by side, with New game as the main button once the game is over.

### Fixed

- Clicking a piece you cannot move no longer clears it from the Piece panel: hovering already shows it there, and the click now keeps it. A second tap on a touch screen still hides it.

## [0.16.0] - 2026-12-07

### Added

- A setting turns off the Z key for the zen mode, for players who control the computer by voice or press keys by accident.
- A conformance report ([docs/accessibility-conformance.md](docs/accessibility-conformance.md)) of the evaluation of the whole site against WCAG 2.2 AA.
- Export on games against the computer and on the analysis board: the whole game as text, to copy or download, in the same format as online games. A game from a position set up in the editor keeps its start, and Import a game reads it back.

### Changed

- The analysis opened from a game against the computer that started from a set-up position now shows every move of the game, not only where it stands.
- Puzzles, Puzzle Streak, Puzzle Storm and Puzzle Racer show the mode of each puzzle with its task from the start, not only once it is solved: the mode changes how high towers go and whether the Marshal stacks.
- Spoken moves and the screen reader mode say "Checkmate" when a move ends the game, instead of only "Check", and say when a side is left with no move, which loses as well.
- Quick pairing highlights the clock suggested for the mode, 10+5 for every mode today (the clock most games are played with, and the weekly Arena's), so players looking for a game of the same mode meet on the same seeks. Creating a game also starts from the mode's suggested clock, until you change the clock yourself.
- ligungi meets WCAG 2.2 AA, after an evaluation of every page in a real browser, and the accessibility statement says so. Text, links and buttons have enough contrast in both themes, links inside sentences are underlined, form fields and switches have visible borders, the selected option of a choice is marked by a bar, small links are easier to hit, long names wrap instead of being cut, Escape closes the header menus, dialogs keep the keyboard focus inside them and give it back when they close, and every page has a title of its own.
- The code is formatted with Prettier, and CI checks it on every pull request.
- The WCAG 2.2 AA checks of the conformance report run in a real browser on every pull request (`npm run a11y:browser`), so the site stays conformant as it changes.

## [0.15.4] - 2026-12-06

### Added

- An accessibility statement at `/accessibility`, linked in the footer and from the FAQ: the WCAG 2.2 AA target, what helps (the screen reader mode, typed and spoken moves, the keyboard, themes and colors, less movement, games without a clock), how it is checked, the known limitations and how to report a barrier. In English, Portuguese and Spanish.
- The live game on the home page can be paused: its board and clocks stay as they are until you resume it.
- Puzzle Racer in the screen reader mode: each puzzle's result is announced, and `r` also reads every racer's score.
- The server image is built by CI from each commit of `main` and published to GitHub's container registry with a build provenance attestation (SLSA), and ligungi.org runs only that image; [SECURITY.md](SECURITY.md) shows how to check it.
- Every source file declares its copyright and license in an SPDX header, checked in CI.

### Changed

- Creating an account asks for your date of birth: accounts are for players 16 or older, following Brazil's ECA Digital (Lei 15.211/2025). Younger players play as guests, as anyone can. The date is only checked, never stored.
- The privacy policy and the terms say who runs ligungi and controls its data (Davyd, under the name Beater Studios, which is not a registered company). The policy also names the channel for data protection requests, lists every right under the LGPD with a 15-day answer and the right to complain to the ANPD, says where data may go outside Brazil (the encrypted backups included), and commits to notifying the ANPD and those affected of a serious incident within three business days.

### Fixed

- Screen readers read the kanji of the pieces as Japanese: in the rulebook notation of the move lists, the move waiting for confirmation, the tower panel and the rules page.

## [0.15.3] - 2026-12-05

### Added

- The repository has a `CITATION.cff` for citing ligungi, is archived in Software Heritage, and each release gets a DOI on Zenodo.

### Changed

- The component gallery at `/design` is no longer part of the site: it only runs in development, with `npm run dev`.

### Fixed

- Studies: moving the open chapter in Edit chapter no longer switches to another chapter. With no chapter in the address, the page showed the first one, so after moving the open chapter down the dialog went on with a different chapter, and Delete chapter could remove a chapter the author never picked.

## [0.15.2] - 2026-12-05

### Security

- The site's content security policy refuses any `<style>` element, the way injected CSS would come in; style attributes, which the board and the components use, still work. The "no connection" page now loads its own small stylesheet, kept by the service worker with the page. The site also requires TLS 1.3 now.

## [0.15.1] - 2026-12-05

### Changed

- Releases are now published on GitHub by CI from this changelog, each with a signed attestation and, from this one on, a CycloneDX SBOM of its dependencies. SECURITY.md explains how to verify a release, which versions receive fixes and how fast vulnerabilities are fixed.

### Fixed

- A draft position with a piece outside its side's first three rows, typed as a FEN, is no longer offered as a start against the computer nor accepted as a study's start: the draft places pieces only there, and nothing moves until play starts.
- Spoken moves no longer cut each other off: when the opponent answered right away, the voice dropped the move it was saying. Moves now wait their turn, up to a few, and a fast game that outruns the voice starts over from the latest move. The byo-yomi countdown still cuts the second before.

## [0.15.0] - 2026-12-05

### Added

- A way to support ligungi: a "Support ligungi" link in the footer and a section on the about page lead to the Ko-fi of Beater Studios, the studio that makes ligungi, whose goal shows what the support is for and how much is covered. Returning players also see a card on the home page, from the fifth day they visit; closed, it comes back once each Arena season. The privacy policy says what it keeps (only how many days you visited, in your browser) and that payments happen on Ko-fi.
- A third way to hear spoken moves, Notation: the voice reads each move as the move list writes it, part by part (6-6-1 侍 is "6, 6, 1, Samurai."), with "from the hand", "capture" and "betrayal" for the marks, to help learn the notation by ear. Choose it in Settings, under how moves are said.

### Fixed

- The home page no longer jumps while it loads. The next Arena and the puzzle of the day kept their place empty until their data came, so the cards under them moved (on phones the quick game card dropped by a third of the screen); they now hold their place from the start. Signed-in players also get the page drawn once, instead of the visitor's version replaced by theirs.
- The board answers taps faster on slow phones. Selecting a piece no longer redraws every square, only what changed, and finishing a move no longer works out every legal reply just to see whether the game ended. In our tests with the processor slowed down 15 times, as on a low-end phone, the slowest tap went from 440 ms to 256 ms.
- Spoken moves read a square like 5-4 as "5 to 4" in some browser voices, which sounds like another square. The voice now says "5, 4", with a pause; the screen reader mode and typed moves keep the notation.

### Security

- Turning on notifications with the site closed no longer reads the device keys with a regular expression that a long run of `=` could slow down to a crawl. The keys are refused by their length first, and their padding is dropped in linear time (CodeQL alerts 48 and 49).

## [0.14.1] - 2026-12-05

### Fixed

- Notifications with the site closed said only that they could not be turned on when the browser has no service to deliver them. Brave, which keeps that service off, now gets the setting to turn on; other browsers are told to check their notification settings. Both notification settings also ask you to allow notifications for good when the browser asks for how long.

## [0.14.0] - 2026-12-05

### Added

- Notifications with the site closed: in Settings, players with an account can turn them on for each device, and get a notification when it is their turn in a correspondence game or someone challenges them from their profile, even with no page of the site open. A click opens the game or the challenge. They come in the site's language, and only when no page of the site is open, since an open page already tells you. On iPhone and iPad they need the site added to the Home Screen. Signing out on a device turns them off there; the privacy policy describes what is kept.

### Changed

- The computer at levels 4 and 5 drafts against your placements: each piece it places weighs what it could capture on the first move of play and what it would leave you to capture, so it leaves fewer pieces open to your first move and sets up more threats of its own. In 400 games against its previous draft it scored 58% (about +56 Elo).

### Fixed

- A draft position that no game can reach, typed as a FEN, is no longer offered as a start against the computer (from the analysis board or `/computer?fen=`) nor accepted as a study's start: a player to move who already declared done, done declared before placing the Marshal, or a draft that the declarations would already have ended. In such a position, a player who had declared done could keep placing pieces.

## [0.13.1] - 2026-12-04

### Changed

- Node 24.23.0 in the server image and as the minimum version to develop the project.

## [0.13.0] - 2026-12-03

### Added

- Kyu and dan ranks, as in Go and shogi, from each mode's established rating: 1 dan from 1800, one rank for every 100 points, so every player starts at 3 kyu (1500), down to 15 kyu and up to 7 dan. Lists show the short form after the name, such as "ana [3k]", with the full name in its tooltip and for screen readers; a game shows the full name under each player, and the ranking and the profile show it too. A provisional rating shows no rank. The FAQ explains them.

### Changed

- The game's card beside the board is easier to read: the mode first, with the clock and whether it is rated under it, then the result on its own (the winner with a disc of their color, and why it ended in how many moves), then Export and Bookmark side by side, with Report as a flag at the end.
- The head to head card puts each player's wins under their name, with the draws between them and a bar of the shares, and shows the latest games as W, D and L from the first player's side (yours, when you are one of the two), oldest first. It was a score with squares marked 1, 0 and ½.
- The Discord rank roles keep their names and now cover groups of these ranks, named in the role: 大 General (3 dan and up, 2000 or more), 中 Lieutenant General (1-2 dan, 1800 to 1999), 小 Major General (1-3 kyu, 1500 to 1799), 侍 Samurai (4-6 kyu, 1200 to 1499) and 兵 Soldier (7 kyu and below, under 1200).
- Fair play: the computer no longer plays from a position that is where one of your rated games in progress stands, and the board ignores clicks that a script on the page makes instead of the player, such as a browser extension. Typed moves and the screen reader mode work as before.
- For the moderators, reports about a rated game now show how often each player left the page during their own turn in it. Players never see these counts; the privacy policy describes them, and each player's own counts are in their data download and go with the account.
- The server limits what one WebSocket connection may send (100 messages every 10 seconds) and how many connections one session may hold (10), so a script cannot flood it with moves or other messages. Making and withdrawing seeks and challenges, and following, blocking or bookmarking, also have a per-minute limit, well above what a player does. Nothing changes for players.
- Zen mode fills the window: the board grows to the full height of the screen and sits, with the players' column, in the middle both ways. The typed move field and the screen reader panel stay under the board and count in that height.

## [0.12.8] - 2026-12-02

### Security

- The server image now takes every security fix in Alpine's repository at build time, not only OpenSSL's, which brings busybox 1.37.0-r32 (CVE-2026-140044) ahead of a rebuilt Node.js image.

## [0.12.7] - 2026-12-02

### Fixed

- In mate puzzles, Puzzle Racer and the mate lessons, a move that leaves the opponent no move at all now counts as solving, even when it does not attack the Marshal: under the rules it wins at once, a mate like any other. Before, it was marked wrong because every move had to attack the Marshal.

## [0.12.6] - 2026-12-01

### Added

- An invitation to the Discord server on the home page, under the live game, for players who never found it in the menus. It can be closed, and accounts already linked to Discord do not see it.

## [0.12.5] - 2026-12-01

### Security

- The server image updates OpenSSL to 3.5.10 (CVE-2026-124709), ahead of a rebuilt Node.js image.

## [0.12.4] - 2026-12-01

### Changed

- The Weekly Arena is now played at 10+5 for 2 hours, as voted by the players on Discord (it was 5+3 for 90 minutes). It still starts every Saturday at 18:00 UTC, and new pairings stop 15 minutes before the end.
- Shorter titles for the practice pages in search results.

## [0.12.3] - 2026-12-01

### Changed

- Search engines get clearer titles and descriptions for the home page and the rules, and the FAQ starts by answering whether Gungi is a real game.
- Each lesson stage, practice position and mode leaderboard now has its own page in search results, with its own title and description. Games, profiles and other pages that are personal or change all the time are kept out of search results.

## [0.12.2] - 2026-11-30

### Security

- The site tells browsers to always use HTTPS (HSTS), denies the browser features it never uses (camera, microphone, location and others), refuses to be framed by older browsers too, and moves the session cookie to the stricter `__Host-sid` without signing anyone out.
- A security contact at `/.well-known/security.txt`, signed with an OpenPGP key published next to it, pointing to private vulnerability reporting.

## [0.12.1] - 2026-11-28

### Changed

- The computer plays stronger at levels 4 and 5: its evaluation was tuned on a thousand games against itself, and the new one scored 68% in 400 games against the old one (about +130 Elo). It also builds towers in the draft now, which scored 57% in 400 games against the old draft (about +51 Elo). Levels 1 to 3 are unchanged.

## [0.12.0] - 2026-11-27

### Added

- Weekly Arena: a tournament every Saturday at 18:00 UTC, Advanced at 5+3 for 90 minutes, rated. Join anytime, get paired again as soon as a game ends, and score 2 for a win (double after two wins in a row) and 1 for a draw. It starts with at least 4 players.
- Arena trophies, shaped as towers of discs: the champion from 4 players, the whole podium from 8 and the top 10% from 16, for players with at least 3 games. Profiles show the trophies, how many Arenas a player played and their latest results.
- The next Arena on the home page, a reminder in the bell 10 minutes before, the result in the bell afterwards, and the Arena in the Play menu.
- Arena seasons: Season 0 runs through December 2026, then one season per quarter. Each player's best half of the season's Arenas add up, and the champion takes the season trophy. Profiles show the current season and fold the past ones.
- Berserk in the Arena: before your first move, halve your clock (no increment) for one more point if you win.
- A finished Arena's podium as an image for Instagram or X, made in the browser.
- The FAQ answers "Are there tournaments?", and the privacy policy covers what the Weekly Arena shows and posts.

## [0.11.0] - 2026-11-26

### Added

- Studies: authors pick up to three topics (game reviews, drafts and openings, strategy, tactics, mates and endgames, rules and basics), and the public list filters by topic, by the mode of the chapters and by author. Each card shows its topics and modes, and a player's profile lists their public studies.
- Lessons: a ninth stage, Draft strategy, with seven exercises: towering (tall towers at the front), a step (a lower tower in front of a taller one), Marshal steps (towers the Marshal climbs), a cannon track, a runner launched from a tall tower, a deep drop once a piece has gone forward, and stopping the opponent's runner.
- Correspondence games: during the draft, on the opponent's turn, you can plan your next placements on the board (and declare done after them). The server plays them one per turn, even while you are away, so a draft no longer takes days of coming back for each placement. Only you see your plan; if a placement can no longer be played, the rest of the plan is dropped and you place by hand.
- The footer has a Community column (players, friends, Discord, reporting a problem and how to contribute) and the icons of ligungi's profiles: Discord, X, Instagram, YouTube, Twitch and GitHub. The Community menu at the top also links to Discord and to reporting a problem.

### Changed

- Studies: accounts younger than 7 days can now make a study public. It shows on the author's profile at once and joins the public list of studies when the account turns 7 days old, instead of being refused; until then the author sees the date on the study and in My studies. The `studyPublicTooSoon` error code is gone.
- Quick pairing names the speed of each clock, as lichess does: 5+3 is Blitz, 10+5 and 15+10 are Rapid, and 30+0, 30+20 and 60+30 are Classical, from the clock's estimated length over 40 moves.
- The notification bell was redesigned: each item has an icon in its own color (your turn, challenge, new follower, moderation, study), names stand out in bold, a challenge shows its mode, clock and rated or casual as separate tags and says which color you would play, the accept and decline buttons have labels, unread notices have a dot and a tinted background, and the time left in a correspondence game turns orange on its last day.

### Fixed

- The choices of the new study dialog (where to start) and of other narrow dialogs no longer run past their edge on a computer: as on a phone, the options that do not fit go on to a second line.

## [0.10.0] - 2026-11-26

### Added

- Board: a setting shows the pieces under the top of each tower, in your piece style and colors, instead of only the tower's height. Choose between a small stack in the corner of the square, the base lowest, or the two corners, the base at the bottom and the piece just under the top at the top. It is off by default; turn it on in Settings, or turn on the stack in the "New to Gungi?" box beside the board.
- The FAQ says how to install ligungi as an app, and that it is in the Microsoft Store on Windows.
- Studies can be liked: a heart on each study shows how many like it, the list can show the most liked first, and a new tab keeps the studies you like.
- Studies: reporting a study now points the moderators to the chapter and move you were on, and their link opens the study right there. Moderators hear of each new report on Discord, and can clear the drawings of a chapter without hiding the whole study.
- Puzzle Racer (`/racer`): race other players on the same puzzles for 90 seconds. Each correct move scores a point, a mistake moves you on to the next puzzle, long combos score extra points, and you can skip one puzzle. Join the public race, create one to share by link, or race the people of a Discord call from the Activity's hub. A public race can bring back players of an earlier race over the same puzzles as ghosts, at the pace they had; a switch hides them. With an account, your best races of today, the week and all time are kept.

### Changed

- Board: after picking a piece, a square where the click captures at once (capturing is the only option, so no menu opens) is marked with corners in two bands and in a capture color of its own, red on the wood boards. The squares that open the menu to capture or stack keep the usual mark, and so does every square while the pieces are hidden for training.
- Studies: each move can have up to 8 arrows and 8 painted squares (2 and 4 before), enough to show every direction of any piece.
- Settings: the board preview stays in view while you scroll through the appearance options, beside them on a computer and as a smaller strip above them on a phone. It also shows the pieces under its tower when that setting is on.
- API: each error code now always comes with the same HTTP status. A few responses changed: an unknown mode in a ranking, leaderboard or stats address is `400 invalidMode` (was 404); an account needed for rated or correspondence play is `401` (was 400 or 409); `tooManyChallenges` is always `429`, `notYourChallenge` and `notInActivity` `403`, and `activitySignInFailed` `401`.

### Fixed

- The challenges in the notification bell show their accept and decline buttons side by side and small again, instead of a wide accept button that squeezed the challenge's details.
- Lessons: in a position with no opposing Marshal, such as "Marshal in danger", a move that leaves your Marshal attacked is no longer offered, so the exercise to get the Marshal out of attack can no longer be passed by moving it along the attacker's line.
- The links back to all the lessons, to the practice list and from insights to the player's profile show a back arrow instead of the take back icon.
- The zen mode button no longer sits outside the bar of buttons over the move list: the seven buttons now share the row.
- On a phone, choices that do not fit on one line, such as the piece style in Settings, wrap to a second line instead of scrolling sideways.
- A practice result or a Puzzle Streak or Storm run that cannot reach your account (the connection dropped) is no longer lost: it waits in the browser and moves to your account on the next visit, as lesson stars already did.

## [0.9.11] - 2026-11-25

### Fixed

- GIF images are served with their type (`image/gif`), so sites that embed them by address, such as Discord's app directory, accept them.

## [0.9.10] - 2026-11-25

### Changed

- Export on the game page opens a dialog with the record, to copy or download, instead of a raw text page in a new tab.
- Discord Activity: when Discord minimizes the Activity to its floating window, a game shows only the board, the players' names and their clocks, with whose turn it is beside the clock for the players.

### Fixed

- Buttons with an icon and a label always keep a space between them, without depending on a class each button had to remember.
- Segmented choices (mode, time, color): a long label such as "Intermediário" no longer touches the edges of its option, and the keyboard focus ring stays inside the option instead of running into the next one. In the Discord hub the form is wider, and the modes go two by two when it is narrow.

## [0.9.9] - 2026-11-25

### Added

- Discord Activity: a hub for the call. Anyone in the call opens a room (mode, time and color), everyone there sees the call's rooms and games, joins a room or watches a game, so several games can run in the same call. It also shows who is in the call and invites more people. A switch in the header goes back to the site's own lobby.

### Changed

- Discord Activity: the header keeps a margin at the top of Discord's frame, and the footer is back as one line with the terms, privacy, source code and a link to open the site in the browser.

## [0.9.8] - 2026-11-25

### Added

- Play without internet in the installed app: the computer, the lessons, the analysis board and the rules keep working with no connection, and the "no connection" page links to them. A browser tab keeps nothing extra and still shows only the "no connection" page. Lesson stars earned while offline are saved to your account when the connection comes back.
- Block a player, from their profile (a second click confirms): neither of you can challenge or follow the other, you are never paired in the lobby, neither can take the other's open game, challenge link or rematch, and the follows and open challenges between you are removed. They are not told. The list of blocked players, with a button to unblock each, is in Account > Privacy, and it is part of the data download.
- Type moves (Settings > Preferences > Game): a field under the board in games, against the computer, in puzzles and in practice, where you type a move such as `6-6 samurai`, `6-7 6-6` or the rulebook notation, then Enter. Typing anywhere on the page goes to it, and when several moves match it lists them to pick one.
- Discord Activity: start ligungi from a voice call on Discord and play with the people in it. The first two to press Play face each other in a casual 10+5 game, and everyone else in the call watches. A Discord account linked to ligungi plays as that account; others play as guests. Your Discord status shows the mode and whether you play or watch. For now only the ligungi team can start it, until Discord approves it for everyone.
- Zen mode: press Z during a game, or use the eye button by the move list, to hide everything but the board, the hands, the players and the clocks; Z again, or the button in the corner, brings it all back. It can also be turned on in Settings > Preferences > Game.

## [0.9.7] - 2026-11-24

### Changed

- Studies: Previous chapter and Next chapter buttons below the chapter list, for everyone reading a study. The arrows that reorder chapters, which looked like navigation, moved into Edit chapter as Move chapter up and Move chapter down.
- In Portuguese, the page of friendly sites is now called Sites semelhantes.

## [0.9.6] - 2026-11-24

### Changed

- The goal stars of the lessons and exercises are larger and have a dark outline, so they stand out on every board theme and custom color.
- How to play: a tower's tier extends a piece's reach only in the directions it already moves, and directions that already reach the edge stay as they are.

## [0.9.5] - 2026-11-24

### Security

- Fixes from GitHub code scanning (CodeQL): a position, game record or profile link built to be slow to read can no longer tie up the server (a hand in a position with a long run of digits is now refused, and braces and trailing slashes are read in linear time); the random ids of sessions, games and studies no longer favor some letters; a cookie named `__proto__` is read as a plain name; and the letters piece style escapes the translated letters it shows.

## [0.9.4] - 2026-11-24

### Added

- The site is ready for the ligungi app for Windows, coming to the Microsoft Store: once it is installed, links to ligungi.org open in the app.

## [0.9.3] - 2026-11-24

### Added

- A notice at the bottom of the page when the internet connection drops, which stays until it comes back and then says so; games and other live pages reconnect at once.
- A "no connection" page, in your language, when a page of the site is opened or reloaded without internet, instead of the browser's error.

### Changed

- The installed app's name, description and shortcuts are now in English, and the install dialog shows screenshots of the site.

### Fixed

- In the 3D view, wooden koma pieces stay inside their square: the point of your pieces and the top edge of the opponent's no longer cross into the square behind, and the far row is no longer cut by the edge of the board.

## [0.9.2] - 2026-11-23

### Added

- Link your account to the community Discord server (Account > Profile): a rank role named after a piece, from your best established rating across the modes (大 General 2000+, 中 Lieutenant General 1800+, 小 Major General 1650+, 侍 Samurai 1500+, 兵 Soldier below), given and moved by the bot after each rated game, and the Verified player role through Discord's Linked Roles, which also shows your ligungi profile on Discord. A provisional rating gives no rank yet. Leaving the server puts the link on hold until you check again from the account page; unlinking removes the roles. The privacy policy explains what is shared.
- Opponent's pieces (Settings > Preferences > Display and the Pieces menu of the quick settings, with the kanji or letters styles): turned toward the opponent, as before, or in the same direction as your own, so their kanji and letters are easier to read. The movement guides and the koma's point still turn toward the opponent, since they show where a piece moves and whose it is.

### Changed

- Home: visitors who are not signed in and have not started the lessons see, in the quick game above the time controls, a line pointing to the first lesson and to the computer in Beginner mode, so they find them before joining a queue of the full game.
- Secondary buttons (Hint, Start over, Cancel and the like) now have an outline everywhere, so they read as buttons on touch screens too instead of looking like plain text. In the lessons, Hint sits next to Start over.

### Fixed

- Profile links to libaduk now open the player's profile (`libaduk.com/profile/<name>`); the old address led nowhere.
- The tower strip on phones (Tower on tap: strip) no longer shows a scroll bar when a tall tower does not fit: the row still scrolls and fades at the edge.

## [0.9.1] - 2026-11-21

### Security

- The server uses ws 8.23.0, which fixes a denial of service where a client could exhaust the server's memory by flooding it with pings.

### Changed

- The FAQ says where to talk with other players (the Discord server), and bug reports and help can now go through the Discord too.
- Search engines and AI assistants learn about the community: llms.txt links the Discord server, the source code and the changelog, and the home page's structured data links the site's GitHub, AlternativeTo and Discord pages.

## [0.9.0] - 2026-11-20

### Added

- A Discord server for the community (ligungi.org/discord): chat in English, Portuguese and Spanish, strategy, your games, help and feedback. Linked from the footer and the contact page.
- Sound sets (Settings > Preferences > Play): Default, Piano, Futuristic and 8-bit, the free sets by Enigmahack from lila. Each one changes every sound of the site, and picking one plays a sample.
- A sound of its own when a move leaves the other side's Marshal attacked, in every set.
- Byo-yomi count with the sound set's countdown, second by second, besides the beep and the voice (the spoken count switch became this three-way choice, and players who had it on keep the voice).
- Friendly sites (`/sites`, in the footer and beside About and FAQ): the other sites built on lila (lichess, lishogi, lidraughts and PlayStrategy), and libaduk for go.
- The site can be translated into more languages by volunteers: a language appears in the language menu once 80% of its texts are translated, and the texts still missing show in English. Piece names and the long pages (about, FAQ, terms, privacy) are translated too, and a page not translated yet shows in English. See Translations in CONTRIBUTING.md.
- Spoken moves (Settings > Preferences > Play): the browser's voice says the moves, every move or only the opponent's, in a short form ("Samurai, 6-6.") or in full sentences ("White: Samurai from 6-7 to 6-6."), and you pick where: games against people, against the computer, games you watch, puzzles, lessons and practice, and the analysis board and studies (off by default, said as you step through the moves). It replaces the move sound, follows the site's language and piece names, and stays quiet in screen reader mode.

### Changed

- Menus: Puzzles has a menu of its own (puzzles, puzzle of the day, Streak, Storm and the puzzle dashboard), and Learn keeps the rules, lessons, practice, studies and the coordinate trainer. The footer follows the menus in four columns: Play, Learn, Tools and Site.
- Settings in five sections, each on its own page: Profile (`/account`), Preferences, Privacy, Security (password, two-step verification and sessions) and Data and account. Preferences are grouped as Display, Play, Game record and Accessibility, with an index at the top.
- Profiles on other game sites show the game they are for (a chess knight, a shogi piece, a draughts man, go stones) instead of a plain link mark, and the profile form names the game beside the site.
- Game search: player, opponent, mode and result are always shown and the other filters fold under More filters (open when one is set); the results are a compact table, with previous and next pages kept in the address.
- The Tower on tap setting shows a phone with what each choice does: the balloon, the strip or only the side panel. The strip's pieces keep their size whatever the screen width.
- The language menu lists each language by its own name, in alphabetical order.
- Every page title has the same size, form labels have more room above their field, and the quick settings menu lines its values up beside the arrows.

### Fixed

- Screen readers: every screen has a main heading (hidden where the design shows none, as on the board screens), the hands beside the board are named groups, and the main menu is a named navigation. An automated accessibility check (axe) now runs on every screen in the tests.

## [0.8.0] - 2026-11-19

### Added

- On a phone held upright, tapping a tower shows every piece in it right where you look: by default in a balloon next to the square, or in a strip under the board. Settings > Board > Tower on tap picks one, or keeps only the side panel. On a computer the side panel still shows the hovered tower. It works on games, puzzles, practice, the analysis board and studies.
- Browser notifications (Settings > General, off by default): with the site open in another tab or window, the browser tells you when it is your turn, when your game starts and when a challenge arrives, and a click opens the game. Turning them on asks for the browser's permission and shows a sample. They need the site open somewhere, and browsers that only show notifications through a service worker (Chrome on Android) do not have them yet.
- Notices in the bell: it now also tells you when someone starts following you and what the moderators decided about your account or a report you sent (a report reviewed, a username changed, a profile cleared, a game voided, a study hidden, restored or deleted, a suspension lifted). Unread notices count on the badge and are marked as read when the bell closes; the moderator and the reason are never shown. They also come as browser notifications when those are on.
- 3D board (Settings > Board appearance > Board view): the board is tilted and every tower stands as tall as its pieces, with the color of each one showing on its edge, so the height of a tower reads at a glance. It works with both piece shapes and every theme, in games, puzzles, lessons, the analysis board and studies; the hands and the small boards stay seen from above. The preview in Settings shows it as soon as it is picked, now with a tower in the middle.
- Privacy on the account page: choose who may start following you (any player, only players you follow, or nobody). The followers you already have stay. A profile that does not accept you shows the Follow button disabled.
- Move confirmation (Settings > Board > Confirm move): a move made on the board waits on the board until you click Confirm (or press Enter), and Cancel (or Escape) takes it back, so a slip of the hand does not cost a game. On by default in correspondence games, and it can be set to never or always. Moves typed in screen reader mode and premoves are sent at once.

### Changed

- Correspondence games can also give 14 days per move, besides 1, 3 and 7.
- In the create a game dialog, the byo-yomi seconds are buttons, like the periods below them.
- The challenges icon in the header is now a bell, since it lists more than challenges.

### Fixed

- On touch screens, a tapped tower no longer disappears as soon as the finger lifts.

## [0.7.0] - 2026-11-17

### Added

- Game search (Tools menu, `/games`): every finished game, newest first, filtered by player, their color and opponent, mode, rated or casual, result, how it ended, average rating, dates and number of moves. The filters stay in the address, so a search can be shared, and a profile links to its player's games.
- Activity on profiles: the last 30 days, day by day, with the games played per mode (wins, draws, losses and rating change), the public studies created and the day the player joined. Your own activity also shows your puzzles, puzzle runs, lessons and practice, to you only.
- People you follow: what they played and published in the last week, on the home page (signed in) and in full on the friends page.
- Insights (`/@/<name>/insights`, linked from the rating history): a player's rated games of one mode by the opponent's strength, how the games end, pace, average length, most played opponents and, in the draft modes, the pieces placed and the results by pieces kept in hand.
- Screen reader mode, for playing and learning without seeing the board: turn it on in Settings or at the top of the sign in page. On every screen with a board (games, TV, the computer, the analysis board, studies, the board editor, lessons, puzzles, Puzzle Streak and Storm, practice, the draft explorer and the rules page's piece trainer), every move is announced in words ("White: Samurai from 6-7 to 6-6", captures, stacks, drops, betrayals, the end of the draft, check, low time, draw offers and the result), and a field takes typed moves (`6-6 samurai`, `6-7 6-6`, `ninja 4-7`, or either notation) and questions: the whole position, one square, the hands, where a piece can go, the last move, the clocks and the goal of a puzzle, lesson or practice position. `<` and `>` step through the moves, each one read with its comment and drawings in studies, whose authors can also draw by typing (`arrow 5-7 5-5 red`); the board editor takes typed pieces (`4-7 white samurai`). A board of 81 buttons can be moved through with the arrow keys. The coordinate trainer reads each square by where it stands, the rules diagrams are described in words and the rating distribution has a list. The board stays on screen for anyone helping. The FAQ, the site's structured data and llms.txt say so.

### Fixed

- The players page, profiles' game lists and bookmarks no longer pause for over a second now and then: finished games are summed up from their stored moves instead of being replayed and checked move by move.

## [0.6.0] - 2026-11-17

### Added

- Studies (Learn menu, `/study`): write chapters of moves with variations, a comment on each move and drawings on the board, and share them. A chapter starts from a mode, a position, a game of the site or an imported game. Drawings are arrows and painted squares in four colors, up to 2 arrows and 4 squares per move: right-drag or right-click on a computer, or turn on Draw with taps on a phone. The editor saves on its own. A study is public, unlisted (only with its link) or private; new accounts can publish only unlisted or private studies for their first 7 days. Studies can be reported, and moderators can hide or delete them, but never open a private one. The terms of use and the privacy policy describe it.
- Recent activity on the players page: the latest finished games, with who won, and the newest players, each with how long ago.
- Bookmarks: a star on any game page keeps it in your bookmarks, with a private note only you see. Your bookmarked games, with their notes, are a tab of your profile's games.
- Head to head: on a game between two accounts and on another player's profile, the score between the two players, the draws and their latest results, each opening its game.
- Byo-yomi clock, as in shogi and go: in Create a game (and challenges), pick Byo-yomi under Clock, then the main time (zero for byo-yomi from the first move), the seconds per move (10 to 60) and 1 to 3 periods. Once the main time runs out, every move must be made within the period; moving in time gives the whole period back, overrunning it uses one up, and the flag falls when none is left. The clock shows the period and the periods left, the time control reads `10|30s` (or `10|3×30s`), a beep warns in the last seconds of each period, and a spoken countdown in your language can be turned on in Settings. Byo-yomi games can be rated.
- Puzzle Streak and Puzzle Storm (Learn menu, and links on the puzzle pages). Streak: harder and harder puzzles with no clock, until your first wrong move, with one skip. Storm: as many puzzles as you can in 3 minutes from your first move; a wrong move costs 10 seconds, and combos of correct moves add time. Both show your best of today, of the last 7 days and ever, also on the puzzle dashboard, kept on your account or in the browser. At the end, every puzzle of the run is listed and opens on the puzzle page. Runs do not change your puzzle rating.

### Changed

- The leaderboards keep only players who played a rated game in the mode in the last 30 days (they come back with the next one, rating untouched; their profile marks the mode as inactive instead of showing a position), and show beside each rating how much it moved in the last 7 days.
- The window to create a game (also to play a friend or challenge a player) fits without scrolling: the mode, pace, clock, type and color are buttons side by side, the clock values are sliders under a summary of the time control (10+5, 10|3×30s) and a sentence that says what it means, and on phones every choice fills the width.
- The home page fits on one screen: the puzzle of the day and the strongest live game (with how many players are online and playing) moved to a column on the left of quick pairing, and the page is wider on large screens. Below the open games, a new card shows the best players of each mode. Signed in, the account and learning cards give way to your online friends and a new Train card with your puzzle rating, your Puzzle Storm and Streak records and how far you are in the lessons.
- The menu under your name (or the gear without an account) changes the board and the pieces right there, as on lichess: Board picks the board theme and Pieces the shape, what each piece shows and its colors, each with a color sample, plus a link to the other options in Settings. Its first link now reads Profile instead of repeating your name.

### Fixed

- The tabs of a profile's games (all, rated, wins, losses, draws) now count only the games the mode, color and opponent filters leave, instead of every game.

## [0.5.0] - 2026-11-16

### Added

- Lessons (Learn > Lessons): learn Gungi by playing, in eight stages of short exercises on the board: the pieces, towers, pieces in hand, the jumping pieces, betrayal, the Marshal in danger, mate and the draft. Each exercise has a goal and a hint, and earns up to three stars by the number of moves (in mates, by the wrong tries). The map shows the stars of every stage and returns to the first exercise not yet mastered. Progress is kept on your account, or in the browser without one, and moves to the account when you sign in. The rules page links to them.
- Coordinate trainer (Learn > Coordinate trainer): find the square whose name is shown, or name the square that lights up, as many as you can in 30 seconds, in the rulebook's notation (5-3) or the machine one (e3), from either side and with or without the edge labels. Best scores stay in the browser.
- Practice (Learn > Practice): positions to play out against the computer at its strongest, each with a goal and a move limit: mate the lone Marshal in endgames, convert an extra piece into a win, or hold on under attack. Finished positions are marked with the fewest moves they took, on your account or in the browser.
- Play the computer from any position: a button in the board editor and in the analysis starts a game against the computer, at the level you choose, from the position on the board.
- Puzzles (Learn > Puzzles): mates in 1, 2 or 3 moves, with the tsume convention of shogi (every one of your moves must attack the Marshal), and material wins, where one move stands out. Each player has a puzzle rating and each puzzle its own: your first try at a puzzle moves both, and the next puzzle is chosen near your rating. Pick a theme (mate in N, win material, capture, piece in hand, stacking, betrayal) and a mode, solve the puzzle of the day, also shown on the home page, and follow your rating, your results by theme and your latest tries on the puzzle dashboard. In mates any other mating move is accepted and the computer answers with the longest defense; a wrong move is taken back. Without an account, solved puzzles are kept in the browser and move to the account when you sign in.
- Draft explorer (Tools > Draft explorer): what players place in the draft of the intermediate and advanced modes, in which order and with what results, from the games finished on the site. Each placement shows how many games played it, White wins, draws and Black wins, and the average rating; pick one in the table or on the board to see what came next, and step back along the path. Filter by rating range and rated games only.

### Fixed

- TV channels and a mode's ranking showed the site's generic title in the browser tab; they now carry the TV and ranking titles.

### Security

- Node 24.22.3, a security release, in the server image and as the minimum version to develop the project.

## [0.4.0] - 2026-11-14

### Added

- TV channels: one for the strongest game on the site and one per mode, each following its game live on a full board (clocks, moves and the move list) and moving on to the next a few seconds after it ends. The channels sit beside the board with who is playing on each; the grid of every live game is still on the TV page, with a button to its channel.
- Profile details, on the Account page: a bio (up to 400 characters), your country, shown as a flag beside your name on the profile, the ranking and the players page, and your profiles on social networks (YouTube, Twitch, Instagram, X, TikTok, Bluesky, Reddit, GitHub) and on other game sites (lichess, lishogi, lidraughts, libaduk). You type only your username and the site builds the address, so links can only lead to those sites. Moderators can clear a bio and its links, and the "offensive name" report reason now covers the profile too.
- Import a game (Tools > Import a game, or the button in the analysis): paste or upload a game exported from ligungi, or type the moves in rulebook or machine notation, and it opens in the analysis. Every move is checked against the rules, and a wrong or ambiguous one is reported with its line. Imported games never touch ratings.
- Board editor (Tools > Board editor): place and stack pieces of both sides, fill the hands, pick the mode and who moves, starting from the Marshals alone or from a mode's starting position. The position is checked against the rules as you edit (one Marshal per side, nothing on a Marshal, piece counts, tower heights, no side left in check out of turn), and a valid one opens in the analysis or is shared as FEN or link.
- Rating history on profiles: a chart of the rating after each rated game, one mode at a time (the most played first), with the current rating, the peak and the lowest with their dates, and the results by color and by game length. Hover or touch the chart for each game's rating and change; the points are also listed as a table.
- Moderation: report a player from their profile or a game (cheating, offensive name or profile, behavior or other), and moderators handle the reports on their own page. They can suspend an account for a while or for good (its sessions end, its games in progress are lost and signing in shows until when and why), rename an offensive username everywhere, and void a game won by cheating, giving the opponent their rating points back. Every action is logged with its reason. The terms of use and the privacy policy describe it.
- New piece looks in Preferences, to combine freely: the shape (the disc, or a wooden koma pointing at the opponent, as in shogi), what each piece shows (icon, the icon as an outline, kanji or two letters of its name in the chosen language), the kanji typeface (the device's own, or brush, serif, gothic and pop typefaces that come with the site and look the same everywhere) and the colors (lacquer, indigo, jade and bronze for the disc; light and dark wood, cherry and ebony, bamboo and walnut, and lacquer for the koma; or your own colors, with a warning when the symbol loses contrast or the sides look alike).
- Hidden pieces, a memory training in Preferences: the board shows only the color of each piece, while the hands still show them. Applies to casual games, the computer and analysis, with an option to peek by hovering a square.
- Custom board theme in Preferences: pick the board and line colors, with the preview following along. The move marks (last move, selection, destinations and reach) switch on their own to the built-in colors that stand out most on that board, and a note warns when lines, pieces or marks would be hard to see. Saved in the browser.
- Two-step verification, opt-in, in the Account page: scan a QR code with any authenticator app (Google Authenticator, Microsoft Authenticator, Aegis, 2FAS and others), confirm with a first code (and, if you wish, sign out every other device), and signing in then asks for the 6-digit code after the password. Ten single-use recovery codes, to copy or download, let you in if you lose your phone; you can make new ones or turn the verification off with your password and a code.

### Changed

- The live games on the home page and on the TV page follow every move as it is played, with both clocks running, instead of showing a position loaded once (home) or refreshed every 5 seconds (TV). On phones the home page lists them as scoreboards, each side with its clock.
- White always moves first, in every mode, as in chess. The physical game draws who starts, but Gungi is symmetric, so the draw now picks the colors instead: creating a game, a challenge or a game against the computer asks only for your color. Older games where Black started still open and replay as before.
- The site runs on Preact 11 (from 10), with the same look and behavior on every page.
- Move lists keep each move on one line: with piece names, the longest ones are abbreviated (Ten.-Gen., Maj. Gen., Mosq.) and the full move shows on hover, and the capture and betrayal marks come before the name (`5-3-1 ×Samurai`). The analysis move list uses the site's font, like the game's.

### Fixed

- After reloading a page (F5), your own account showed as offline on the players page, your profile and the ranking, and was left out of the online counts, until the page refreshed again.

## [0.3.0] - 2026-11-14

### Added

- Correspondence games: challenge a player from their profile or by link, or open a game in the lobby's Correspondence tab, with 1, 3 or 7 days per move, rated or casual, and play without being online at the same time. Whoever runs out of days loses (a game nobody started is aborted), being away never does. The bell in the header counts the games waiting for your move and lists them, with a sound when a move arrives, and your games on the home page say whose turn it is and how long is left. They stay off the TV and the live counts, so their players remain free to challenge. Their challenges and open games wait up to 7 days, even with you away, and survive server restarts. Needs an account.
- Takebacks in casual games: ask to take back your last move, and the opponent accepts or declines. Not available in rated games or for the first two moves.
- Give your opponent 15 seconds with the + button on their clock, in any game with a clock.
- Players page (Community > Players), made to find someone to play: how many are online and free, quick game and create game buttons, and the list of signed-in players online with their rating and leaderboard position in the chosen mode, whether they are free or playing, and a Challenge or Watch button. Filters for free players, people you follow and a name search. On the side, the site's numbers and a rating distribution chart that marks where you stand.
- Two stronger computer levels: level 4 thinks up to about 1 second per move and level 5 up to 3 seconds, searching several moves ahead, following captures to the end and avoiding repeating positions when ahead. Levels 1 to 3 are unchanged.
- When you offer a draw or a takeback, a line says it is waiting for your opponent, and another tells you if they decline (also for rematches).

### Changed

- Profile redesigned: a header card with the player's initial, status, follow counts and the Challenge and Follow buttons; one card per mode with rating, leaderboard position and a wins, draws and losses bar; the live game in its own strip; and the game history as rows showing the result, the opponent, how the game ended, the rating change and the date, with mode chips and tabs above. On phones the cards sit two by two and the tabs scroll sideways.
- The first player mark beside a name is now "1st" instead of the kanji 先, and the done button in the draft shows only "Done".
- In games, the rating sits right after the player's name on wide screens too, instead of at the far end of the row.
- About, FAQ, contact and legal pages redesigned: a menu between them beside the article (a row of chips on phones) and each FAQ question opening on its own.
- Sign in and sign up redesigned: what an account gives beside a card with Sign in and Sign up tabs, the username rule under the field when signing up, and the reminder that the password cannot be recovered. On phones the form comes first.
- Preferences and Account redesigned: a menu between the two beside the page (tabs on phones) and each group in its own card. In Preferences the choices are switches of options and the board theme is a row of cards, with the previews beside them. In Account, changing the password sits next to the challenge setting and the data download, then the connected devices and, apart, deleting the account.
- Challenge page redesigned: one card that says whether the challenge is for you, by link or to someone; who challenges you with their rating; the mode, time, rated or casual, your colour and who starts as tiles from your side of the board; and Accept and Decline side by side, or the link to copy while you wait.
- Learn page redesigned: a table of contents that follows your reading (chips on phones) beside the sections, each in its own card; the 14 pieces as a grid where picking one loads it in the trainer (the Marshal included), with arrows to go to the previous or next piece and, under the controls, its note and its reach at each tower level; and a new section with the game modes.
- Friends page redesigned, with the community tabs: how many you follow and how many are online, an online-first order, a name search, and per player the status, the rating in every mode and a Challenge (when they accept challenges from you) or Watch button. On phones each row shows the status and the rating of a mode you pick.
- TV redesigned: the strongest game (highest combined rating) is shown large, the others in a grid, each with both players, their ratings and running clocks, and a line with the mode, time control, rated or casual and the move number; a filter by mode and the number of games live next to the title. On phones the smaller games show two per row.
- Play against the computer redesigned: the five levels are cards with a short name (Random, Greedy, Careful, Strong, Strongest) and what each one does; the mode is a switch with its description; your colour and who starts are cards too. On phones the levels stack as rows. During the game the side card shows the level by its short name.
- Game page redesigned: each player row shows an initial in the colour of their pieces, name, rating and whether it is their turn or they are online, with the clock in the same row; the hands sit above and below that card, which stays centred beside the board; the takeback, draw, resign and abort buttons have a label under the icon; and the side card is shorter (mode, time, rated or casual, export). On phones the opponent's row comes first, the hands sit right by the board, and the move navigation buttons are back under the move list.
- Home page redesigned: quick pairing first, with a mode picker (remembered on this device) and, on each time control, how many players are already waiting for it; the create, friend and computer buttons beside it; open games as rows with a Join button; two live games from the TV; and a strip with your own games in progress. The leaderboard box left the home page (the full leaderboard has its own page).
- Leaderboard redesigned: the modes on the side with your rating and position in each, and the full leaderboard of the chosen mode in pages of 50, with wins, draws and losses, who is online, a name search, a filter for the people you follow and a button to jump to your own position. On phones the modes become cards and your position stays at the bottom of the screen.

### Fixed

- Rules: capturing the opponent's Marshal is now always allowed, even when your own Marshal is still attacked afterwards. Right after the draft both Marshals can be under attack, and the capture used to be hidden, which could even end the game as a mate for the player who had the winning move.
- Rules: with only the two Marshals left, the game is no longer a draw when they stand next to each other, because the player to move captures and wins.
- The site header got no background when the page was scrolled, so the content showed through it.
- The piece trainer on the learn page showed two empty grey bars under the board.
- Secondary buttons no longer look see-through on hover in the light theme: they get a tinted background and an outline in both themes.
- The draw confirmation (Offer a draw?) had its buttons out of place, and the answer buttons to an offer did not look like the rest of the game controls.

## [0.2.0] - 2026-11-13

### Added

- Movement indicators: marks around each piece show how it moves (a dot for each square of reach, an arrow for an unlimited line, a ring where jumping pieces land). On by default for new visitors; Preferences has the switch.
- Illustrated piece style: an icon for each piece (crown, rank stars, katana, spear, horse, shuriken, castle, jingasa, cannon, bow, musket, compass), the default for new visitors; players who saved preferences before keep the kanji. The kanji style stays in Preferences, under Piece style, with a live preview. In the illustrated style the piece panel shows the icon, the name and the kanji together, and the opponent's icons stay upright.
- Move notation choice in Preferences: the rulebook's (`3-2-2 槍新`), the same with the piece name (`3-2-2 +Lancer`, with `+` for a piece from the hand, `×` capture and `⇄` betrayal; the default for new visitors) or the machine notation used in exports, which also switches the board coordinates to letters and numbers (`a1` to `i9`).
- Challenge a player from their profile: the Challenge button opens the usual game settings and the player gets the challenge right away in a new challenges menu in the header (with a sound), where they can accept or decline. The challenge is withdrawn if you leave the site. The Account page sets who may challenge you: anyone, only players you follow, or nobody.
- Board themes in Preferences: light wood, dark wood, gray and high contrast. High contrast uses blue and yellow for the move marks, easier to tell apart with color blindness or low vision. The theme also applies to the small boards (TV, learn page) and the tower panel.
- A "New to Gungi?" box beside the board in your first games, to switch the illustrated pieces, the movement indicators and the reach on hover, with a link to the rules.

### Changed

- Preferences page redesigned: settings grouped (General, Board appearance, Game record, Board), each with a short explanation and switches for on/off options. The board appearance settings (theme, piece style, movement indicators, coordinates) show a corner of the board and the record settings a sample move list, both updating as you change them. Board size links to the board to see it.
- Showing a piece's reach on hover is now on by default for new visitors.
- The privacy policy now mentions the challenge setting kept with the account, and the data download includes it.
- Profile header reorganized: Follow and Challenge beside the name, and member since and follow counts on one line below with the head-to-head link.

### Fixed

- Pages with a side menu (profile, account, ranking, friends, TV, info pages) kept changing width with their content, for example when switching the profile tabs.
- Challenge links older than 2 hours could still be accepted, or not, depending on whether someone else had created a challenge in the meantime. They now always expire after 2 hours, and the page says the challenge was canceled.
- In games and analysis, White's pieces in hand (beside the board) had no disc color and looked black on the dark theme.
- Board coordinates could disappear where they overlapped a piece of the same shade; they now have a halo in the board color.
- The red glow on a Marshal in check was hidden almost entirely under the piece; it now shows around it.
- On phones, the ratings at the top of a profile showed only the numbers, without the mode names, above a tall empty band.

## [0.1.4] - 2026-11-13

### Added

- Account page: see the devices where your account is signed in and sign out one or all of the others.
- Account page: download a copy of your data (profile, ratings, follows, sessions and all your games) as JSON.

### Changed

- New site footer, the same on every page including the home: the brand, links grouped into Site, Play and Code and legal, and the legal notice with the version.
- Build tooling upgraded to Vite 8 and TypeScript 7, and the server image to Node 24.22.2.
- The privacy policy now says that each signed-in session keeps the browser's description and its sign-in and last-use dates, and lists what you can do yourself on the Account page.

## [0.1.3] - 2026-11-13

### Added

- Search engines, AI assistants and link previews now see the real content: public pages are prerendered in Portuguese, English and Spanish, each with its own title, description, canonical address, language alternates (`?lang=`), Open Graph image and structured data.
- `sitemap.xml`, `robots.txt`, `llms.txt` and `llms-full.txt` (the full rules specification).
- The site can be installed as an app (web manifest and icons).
- While your game waits in the lobby, the home shows it with a cancel button instead of the quick pairing grid.
- Link to the public status page in the footer and on the home.

### Changed

- Cancelling your game in the lobby asks for confirmation.
- `?lang=pt`, `?lang=en` or `?lang=es` in the address sets the language for the tab.

## [0.1.2] - 2026-11-12

### Added

- Account page (from the user menu or the settings page): change the password, which signs out the other devices, and delete the account. Finished games stay in the history as "Anonymous".
- Player search in the header.
- `GET /api/health` for uptime monitoring.

### Changed

- Empty required form fields are no longer outlined in red before the user types in them.

### Fixed

- Icons of the analysis board controls were drawn below the center of their buttons.

### Security

- Test tooling upgraded to vitest 5.1.0, clearing the advisories in vitest, tinypool and @vitest/mocker (development only; production dependencies were not affected).

## [0.1.1] - 2026-11-12

### Added

- About, FAQ, contact, terms of service and privacy policy pages, in the three languages, linked from the home and the footer.
- Rule sources on the learn page.
- Leaderboard and featured game boxes on the home page.
- Optional Cloudflare Web Analytics (no cookies), loaded only after the visitor accepts it in a cookie notice; the choice can be changed on the privacy page.

### Changed

- Home counters stacked under the game buttons, and ligungi's logo faded behind the quick game grid, as on lichess.
- Pages are sent with `Cache-Control: no-transform`, so a CDN cannot inject scripts (such as analytics) before the visitor consents.

## [0.1.0] - 2026-11-12

First public version.

### Added

- Rules engine for the official 2022 Gungi rules (all four modes, draft, towers, drops, betrayal), with the specification in `docs/rules.md`.
- Online play in real time: lobby with automatic pairing, challenge links, clocks with increment, draw offers, rematch, abort and victory claims.
- Optional accounts with Glicko-2 ratings per mode, leaderboards, following players and profiles with a filterable game history.
- Play against the computer, analysis board, live games and a rules page with an interactive piece trainer.
- Interface in Portuguese, English and Spanish.
- Lichess-based look (lila's styles), shared form components and a design system page at `/design`.

[Unreleased]: https://github.com/beater-studios/ligungi/compare/v0.32.3...HEAD
[0.32.3]: https://github.com/beater-studios/ligungi/compare/v0.32.2...v0.32.3
[0.32.2]: https://github.com/beater-studios/ligungi/compare/v0.32.1...v0.32.2
[0.32.1]: https://github.com/beater-studios/ligungi/compare/v0.32.0...v0.32.1
[0.32.0]: https://github.com/beater-studios/ligungi/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/beater-studios/ligungi/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/beater-studios/ligungi/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/beater-studios/ligungi/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/beater-studios/ligungi/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/beater-studios/ligungi/compare/v0.27.1...v0.28.0
[0.27.1]: https://github.com/beater-studios/ligungi/compare/v0.27.0...v0.27.1
[0.27.0]: https://github.com/beater-studios/ligungi/compare/v0.26.1...v0.27.0
[0.26.1]: https://github.com/beater-studios/ligungi/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/beater-studios/ligungi/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/beater-studios/ligungi/compare/v0.24.1...v0.25.0
[0.24.1]: https://github.com/beater-studios/ligungi/compare/v0.24.0...v0.24.1
[0.24.0]: https://github.com/beater-studios/ligungi/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/beater-studios/ligungi/compare/v0.22.2...v0.23.0
[0.22.2]: https://github.com/beater-studios/ligungi/compare/v0.22.1...v0.22.2
[0.22.1]: https://github.com/beater-studios/ligungi/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/beater-studios/ligungi/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/beater-studios/ligungi/compare/v0.20.2...v0.21.0
[0.20.2]: https://github.com/beater-studios/ligungi/compare/v0.20.1...v0.20.2
[0.20.1]: https://github.com/beater-studios/ligungi/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/beater-studios/ligungi/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/beater-studios/ligungi/compare/v0.18.2...v0.19.0
[0.18.2]: https://github.com/beater-studios/ligungi/compare/v0.18.1...v0.18.2
[0.18.1]: https://github.com/beater-studios/ligungi/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/beater-studios/ligungi/compare/v0.17.3...v0.18.0
[0.17.3]: https://github.com/beater-studios/ligungi/compare/v0.17.2...v0.17.3
[0.17.2]: https://github.com/beater-studios/ligungi/compare/v0.17.1...v0.17.2
[0.17.1]: https://github.com/beater-studios/ligungi/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/beater-studios/ligungi/compare/v0.16.1...v0.17.0
[0.16.1]: https://github.com/beater-studios/ligungi/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/beater-studios/ligungi/compare/v0.15.4...v0.16.0
[0.15.4]: https://github.com/beater-studios/ligungi/compare/v0.15.3...v0.15.4
[0.15.3]: https://github.com/beater-studios/ligungi/compare/v0.15.2...v0.15.3
[0.15.2]: https://github.com/beater-studios/ligungi/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/beater-studios/ligungi/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/beater-studios/ligungi/compare/v0.14.1...v0.15.0
[0.14.1]: https://github.com/beater-studios/ligungi/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/beater-studios/ligungi/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/beater-studios/ligungi/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/beater-studios/ligungi/compare/v0.12.8...v0.13.0
[0.12.8]: https://github.com/beater-studios/ligungi/compare/v0.12.7...v0.12.8
[0.12.7]: https://github.com/beater-studios/ligungi/compare/v0.12.6...v0.12.7
[0.12.6]: https://github.com/beater-studios/ligungi/compare/v0.12.5...v0.12.6
[0.12.5]: https://github.com/beater-studios/ligungi/compare/v0.12.4...v0.12.5
[0.12.4]: https://github.com/beater-studios/ligungi/compare/v0.12.3...v0.12.4
[0.12.3]: https://github.com/beater-studios/ligungi/compare/v0.12.2...v0.12.3
[0.12.2]: https://github.com/beater-studios/ligungi/compare/v0.12.1...v0.12.2
[0.12.1]: https://github.com/beater-studios/ligungi/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/beater-studios/ligungi/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/beater-studios/ligungi/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/beater-studios/ligungi/compare/v0.9.11...v0.10.0
[0.9.11]: https://github.com/beater-studios/ligungi/compare/v0.9.10...v0.9.11
[0.9.10]: https://github.com/beater-studios/ligungi/compare/v0.9.9...v0.9.10
[0.9.9]: https://github.com/beater-studios/ligungi/compare/v0.9.8...v0.9.9
[0.9.8]: https://github.com/beater-studios/ligungi/compare/v0.9.7...v0.9.8
[0.9.7]: https://github.com/beater-studios/ligungi/compare/v0.9.6...v0.9.7
[0.9.6]: https://github.com/beater-studios/ligungi/compare/v0.9.5...v0.9.6
[0.9.5]: https://github.com/beater-studios/ligungi/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/beater-studios/ligungi/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/beater-studios/ligungi/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/beater-studios/ligungi/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/beater-studios/ligungi/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/beater-studios/ligungi/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/beater-studios/ligungi/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/beater-studios/ligungi/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/beater-studios/ligungi/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/beater-studios/ligungi/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/beater-studios/ligungi/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/beater-studios/ligungi/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/beater-studios/ligungi/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/beater-studios/ligungi/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/beater-studios/ligungi/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/beater-studios/ligungi/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/beater-studios/ligungi/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/beater-studios/ligungi/releases/tag/v0.1.0
