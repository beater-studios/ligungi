# Nintendo DS and DSi

ligungi as a game for the Nintendo DS family: the rules and the computer opponent of [../core](../core/README.md) with two screens around them. One ROM runs on the DS, the DS Lite and the DSi. It plays offline, against the computer at the site's five levels or between two people on one console, in the four modes of the official rules and with the site's casual rule options, and has the site's puzzles, with a rating, the puzzle of the day, Streak and Storm, what the site teaches the game with (its lessons, its practice positions, its rules, each piece on its own, the coordinates and a tour), its analysis board with the search for a mate, its board editor, and the achievements a player earns alone. It has the site's sounds, and keeps the settings, a game that is not over and what was done with the puzzles and the lessons for the next day.

## Getting it

Each release of the project from the one after 0.32.3 carries the game as `ligungi-ds.zip`, among the files of [the latest release](https://github.com/beater-studios/ligungi/releases/latest): the ROM (`ligungi.nds`), a README and the licenses of what it carries. It is built by the project's CI from the release's own commit, with a record of that build that `gh attestation verify ligungi-ds.zip --repo beater-studios/ligungi` checks, and `ligungi-ds.zip.sha256` beside it is its checksum. The ROM opens in an emulator (melonDS, DeSmuME), on a console with a flashcard and on a DSi that starts homebrew from its SD card. The emulator has to be a recent one: an old DeSmuME, such as 0.9.11 of 2015, which some programs still carry inside them, shows only a black screen.

The game's catalog code is `LGG-NDS-001`, the project's own ([../README.md](../README.md) has the scheme). In its header the ROM is named `LIGUNGI`, with the game code homebrew goes by (`####`): a code of four letters is the console maker's to give, and a loader may tell homebrew by that one.

ligungi is a fan project, not affiliated with, endorsed by or sponsored by Nintendo. Nintendo DS and Nintendo DSi are trademarks of Nintendo, named here only to say which consoles the game runs on.

## Playing

It has the site's look: its dark theme or its light one, its blue for what is chosen and for the button that goes on, its logo, its boards and its illustrated pieces, with the kanji of the physical game as a choice.

After an opening, which a touch or a button sends on, the first screen has the ways to play, the puzzles, what to learn from, the analysis board, the achievements, the settings and what the game says of itself: its version, the official site, its license, where its source is and where the project is supported. A game that was left before its end comes first there, with its mode, who it is against and how far it went, as the site's "Unfinished game" does. In a game, the lower screen has the board, with the rulebook's numbers around it, and beside it the hand of whoever is to place a piece. The upper screen says whose turn it is and shows the other hand, then the tower that was picked, piece by piece, with how its top piece moves, or the last moves in rulebook notation.

| To | Touch | Buttons |
|---|---|---|
| Pick a tower, or look at one | the tower | the directions, then A |
| Pick a piece from the hand | the piece | L and R |
| Move or place what was picked | a marked square | the directions, then A |
| Drop the pick | the same tower or piece again | B |
| Declare done in a draft | Done | Y |
| Go through the game's moves, past its draft | Moves, then the halves of the board | Y, then left and right, up and down for its start and its end |
| Confirm a move or give it up, with that setting on | Confirm, Cancel | A or Y, B |
| Open the menu (take back, analyze, play again, new game) | Menu | START |

A square the pick can go to has a dot, and a tower it can land on has a ring, red when it can be captured. When a square takes more than one move, as a tower that can be captured or stacked on, a menu asks which. Outside a game the directions move among the buttons, A takes one and B goes back.

The computer has the site's five levels. The first three answer at once; levels 4 and 5 are the site's search, which thinks while the screens go on being drawn, for about 2 and 6 seconds a move. The setup of a game has the site's casual rule options behind its Rules button: the free draft and the one where every piece is placed, done declared with the last placement, who moves first after the draft, partial betrayal and drawing who starts, with the site's own words for each. The blind draft is not there, since two people at one console see the same screen.

The settings are on four pages, which a touch or L and R turn: the game, its look, the screens and the sound. One of them is only there on a DSi.

| Setting | Choices |
|---|---|
| Language | English, Portuguese or Spanish. A console that kept nothing yet opens in English, or in Spanish when set to it. |
| Confirm move | A move waits on the board to be confirmed or given up, since a pen lands on the wrong square more easily than a mouse. It is kept only once it is confirmed. |
| Pieces shown | All of them, their colors only, or none, for training the memory as on the site. A puzzle and a practice position never show less than the colors. |
| Computer thinks | On a DSi only, whose processor runs at twice the speed of a DS: faster, and levels 4 and 5 play the same move in half the time, or further, and they take the time they took and look at twice the positions. |
| Pieces | The site's illustrated ones, or kanji. |
| Piece shape | A disc, or the wooden koma, which points at the opponent. |
| Piece colors | The site's four of each shape: ivory and ebony, lacquer, indigo, and jade and bronze for the disc, and three woods and lacquer for the koma. |
| Board | The site's four: light wood, dark wood, gray and high contrast, which has blue and yellow marks and pieces in plain black and white. From 20 December to 7 January, by the console's clock, the boards and the piece colors of the site's holidays are offered too, three of each until 26 December and the fourth from the 27th; after that the player's own come back by themselves. |
| Coordinates | Shown, or hidden, which leaves the board the whole height of the screen, with larger squares and pieces. |
| Theme | Dark or light. |
| Move list | As the rulebook writes a move, with the kanji of the piece, or with its name and the site's marks: `+` from the hand, `×` a capture, `⇄` a betrayal. |
| Zen | The upper screen keeps only whose turn it is and the hand. |
| Piece names | In the language of the game, or the Japanese readings. |
| Sound | On or off. A move, a capture, a check and the end of a game are heard as on the site. |
| Sound set | The site's four, by Enigmahack: default, piano, futuristic and 8-bit. Choosing one plays it, and choosing it again plays its next sound, so the whole set is heard by touching it. |

The upper screen shows a corner of a game as the settings leave it.

## Puzzles

The puzzles are the site's, all of them, carried as [../content/puzzles.tsv](../content/README.md) and judged by [../core](../core/README.md) as the site judges them: the puzzle's own solution, any other move that wins as fast or stops the mate, and in a mate any move that leaves the opponent none. What the site works out by a rule is worked out here by the same rule.

| Way | What it is |
|---|---|
| Puzzle of the day | The site's own draw for the day, so it is the puzzle the site has that day while both have the same puzzles. The day is the console's, which changes at its midnight and not at the site's, 00:00 UTC. Solving it counts the day: the screen of the puzzles shows the days in a row, the longest row and the last seven days. |
| Train | One of the twelve puzzles closest to the player's rating among those not tried yet, then the ones never solved. The first try at a puzzle moves the rating, by the Glicko-2 of the site and its rules: a puzzle is missed at its first wrong move or when its solution is asked for, and one far below a sure rating changes nothing. The site keeps a rating for an account; here it is the one player's of the console. |
| Puzzle Streak | Harder and harder puzzles along the site's curve, with no clock. One mistake ends it, one puzzle can be skipped, and a Streak left in its middle is taken up again. |
| Puzzle Storm | As many puzzles as possible in three minutes, which start with the first move: ten seconds off for a wrong move, and time back when a run of right moves reaches 5, 12, 20, 30 and every ten after. |

A wrong move stays for a moment and is taken back, and the solver tries on. What a puzzle is about, how hard it is and the game it comes from are shown once it is over, since before that they are hints. The best Streak and Storm of the day, of the last seven days and ever are kept.

Left for later: choosing puzzles by theme or by mode, and what needs other players (the ranking, the votes, Racer). Each puzzle keeps the rating the site starts it with, since it has only this one player to learn from.

## Learning

What the site teaches with is here with the site's own words: the texts are its messages in English, Portuguese and Spanish, carried as [../content/texts.tsv](../content/README.md), and none of them is written again for the console.

| Way | What it is |
|---|---|
| Lessons | The site's twelve stages and every exercise of them, judged by [../core](../core/README.md) as the site judges them: squares to reach, which have a star, a betrayal, towers to build, the draft, a trap, and mates against the longest defense. The upper screen has what the exercise asks and, when asked for, its hint. Three stars for the fewest moves, or in a mate for no wrong move, and the best result of each exercise is kept. An exercise whose goal went out of reach says so and starts over. |
| Practice | The site's positions against the computer, each with what it asks: a mate, a win, or holding on, in so many moves. The computer plays at its level 5, as on the site. The fewest moves each one was done in are kept. |
| Rules | The site's rules page part by part, its glossary and its quick reference, read on the upper screen, the long ones page by page. |
| Pieces | One piece on the middle of an empty board, at any of the three levels of a tower, with other pieces around it or not, moved about freely. The upper screen has what the site says of it and how far it reaches at each level. |
| Coordinates | Thirty seconds to find the square that is named, or to name the square that lights up, column then row, in the rulebook's notation. The best round of each is kept. The numbers on the edge of the board are there or not as the game's own setting says. |
| Tour | The two screens of a game, step by step. The site's tours are of its own pages, so this one is the console's. |

Left for later: the common questions of the rules page and the table of the pieces' other names.

## Analysis

The analysis board is the game's own screen with both sides moved by the player: from the start of the Introductory mode, from a game (Analyze, in its menu, opens it at the move the board was showing, with the moves before it to take back) or from the editor. Where a game has Done, it has the site's search for a forced mate: the shortest one in which every move of the attacker attacks the Marshal, looking three of its moves ahead with few pieces in the hands and fewer with more, as the site does. The upper screen then says who mates and in how many moves and lists the line, with the defense that holds out longest, and the first move is marked on the board. The search runs while the screens go on being drawn, and can be stopped.

The editor sets up any position past its draft. Where a game has the hand it has the pieces of the side chosen, each with how many are left to place in the mode: a touch on a square stacks the piece picked, and with none picked takes the top piece off. Two switches under them turn to the other side's pieces and from the board to the hand, where a touch on a piece adds one. Its menu has who is to move, the mode, the mode's starting position and the Marshals alone. The upper screen shows the hands and says what keeps the position from being one a game can be in, as the site's editor does, and once nothing does, the position opens on the analysis board. From there Play from here starts a game against the computer from it, at a level and as a side chosen.

What is valid and what the search finds are [../core](../core/README.md)'s, checked against the site's own answers ([../conformance](../conformance/README.md)).

## Achievements

The three of the site's achievements that a player earns alone, with the site's names and words for them: the days in a row with the puzzle of the day solved, with its levels at 7, 30 and 100 days, a win in a game where the winner used betrayal, and a mate given with the Ninja. The site counts the last two in rated games between two accounts; the console has neither, so they count in a game against the computer, at any level, that started from the mode's own position. They unlock nothing: the emblem they dress on the site is not here.

## What it keeps

The settings, what was last chosen for a game, a game that is not over, the achievements, what the player did with the puzzles (the rating, the puzzles tried and solved, the days, the records, a Streak in its middle) and what was learned (the stars of each exercise, the practice positions done, the best rounds of the coordinates) are kept in `ligungi.dat`, beside the ROM on the memory card: the SD card of a DSi, or the card of whatever started the game on a DS. It is written after every move, so the console can be turned off at any time. Without a card to write on the game plays all the same, and its first screen says that nothing is kept.

The file has two copies, each with a number that grows with every writing and a sum of its bytes. The newer whole one is read and a writing goes over the other, so a console turned off in the middle of a writing loses the move being written and nothing else. A game is kept as how it was set up and its moves, and read by playing them again through the rules, so a damaged file never becomes a position the rules do not allow.

What is kept goes in blocks, each saying what it is and how long. A block this game does not know, which a later one wrote, is carried along and written back, and a value it does not know leaves its setting alone: a newer ROM reads what an older one kept, and an older one does not spoil what a newer one did. The puzzles tried are kept by their names, and the exercises and practice positions by a sum of theirs, so they are still the right ones when a later ROM has others. A game is kept, and can be taken back, up to its move 1,024, counting those of both sides; a longer one goes on, is no longer kept, and the upper screen says so. The longest of the site's games so far had 346.

Not there yet: playing online. A game started from a position of the analysis board is not kept when the console is turned off. [../features.md](../features.md) has the whole list of what the site has and this game does not.

## Building it

```sh
make            # build/ligungi.nds
make check      # the game played on this computer, with no console and no SDK
make test       # that, then the ROMs built and run in an emulator
make dist       # the game as a release carries it, in build/dist/ligungi-ds: the ROM, a README and the licenses
make dsi        # the ROMs run as a DSi, by hand: DSI=/folder/of/a/DSi's/files EMULATOR=/the/melonDS/DS/core
```

The ROM needs [BlocksDS](https://blocksds.skylyrac.net/docs/setup/) 2.1.0 (`BLOCKSDS` and `WONDERFUL_TOOLCHAIN` say where it is when not under `/opt`). The version it shows is the project's, read from the root `package.json`, and a fork says where its own source is with `make SOURCE=example.org/source` (its site and where it is supported are `LG_SITE` and `LG_SUPPORT` in `source/ui.c`). The sounds are written from the site's by `tools/sounds.py`, which needs [ffmpeg](https://ffmpeg.org/) and is only run when they change. The tests need a C compiler, and Python with [py-desmume](https://github.com/SkyTemple/py-desmume) 0.0.9 (`pip install py-desmume==0.0.9` in a virtual environment, `PYTHON=/path/to/python` when it is not the one on the path). On Linux the emulator also loads the system's OpenGL and GLib libraries (`libgl1` and `libglib2.0-0` on Ubuntu), though it opens no window. The test of the DSi (`make dsi`) is apart from those: it needs [libretro.py](https://github.com/JesseTG/libretro.py) (`pip install libretro.py`), the [melonDS DS](https://github.com/JesseTG/melonds-ds) core and the files of a DSi, which `test/dsi.py` lists.

`build/ligungi.nds` opens in an emulator (melonDS, DeSmuME) and on a console that starts homebrew from its SD card.

## How it is made

| File | What it is |
|---|---|
| `source/ui.c` | The two screens and what the player does on them, over `ligungi_play` of the core. It knows nothing of the console: it is told of a touch or a button, draws on two pictures in memory, and says which sound to play and which bytes to keep. |
| `source/ui_learn.c` | The screens of what is learned from: the lessons, the practice positions, the rules, a piece on its own, the coordinates and the tour. |
| `source/ui_analysis.c` | The analysis board, which is the game's own screen with the search for a forced mate beside it, and the board editor, over `ligungi_analysis` of the core. `source/ui_parts.h` is what the three files share. |
| `source/learn.c` | What is learned from with no screen: the stages and their exercises, the practice positions, a text of the site by its key, what the player did with them, and all of that as bytes to keep. |
| `source/training.c` | The puzzles with no screen: which one comes next, the rating, the puzzle of the day and its days in a row, the puzzles of a Streak and of a Storm, the records, and all of it as bytes to keep. |
| `source/store.c` | The two copies of the file that keeps them, as bytes: which one to read and which bytes to write. |
| `source/canvas.c` | Drawing on such a picture: boxes with rounded corners, glyphs blended with a color, text with its letters spaced by quarters of a pixel, and pictures in color. |
| `source/texts.c` | Every text, in English, Portuguese and Spanish, with the site's names for the pieces and the modes. |
| `source/glyphs_*.c` | The letters, the kanji, the illustrated pieces, the logo, the discs and the stars as small pictures, written by `tools/glyphs.py` from what the site uses: its fonts (Noto Sans and Noto Serif JP, under the SIL Open Font License), its pieces (`packages/@ligungi/board/src/icons.ts`) and its logo, and from the studio's mark. They are kept here, so building needs neither the script nor the fonts. The letters include whatever the site's texts have beyond Latin, as the kanji the rules name: a new text with a character that has no picture fails `make check`, and the script, given `../content/texts.tsv`, draws them again. |
| `source/sounds_*.c` | The site's four sound sets (`apps/web/src/assets/sound`, by Enigmahack, under the AGPL) as the console's sound hardware plays them, written by `tools/sounds.py`: 4 bits a sample, or 8 for the sounds those 4 bits do not follow well. They are kept here too. |
| `source/main.c` | The console around it: the pen, the buttons, the copy of the two pictures to the screens, their brightness, which the opening fades, the playing of a sound, the day by the console's clock, and the file on the memory card, read and written a sector at a time. The site's puzzles, lessons, practice positions and texts go into the ROM as the files they are. |
| `icon.png` | The site's icon in the 16 colors a ROM's icon has. |
| `tools/site-shot.c` | Takes the pictures of the game the site shows on its page of other platforms (`apps/web/src/assets/ports`): a game a few moves in, in each language. Built like `test/screens.c`, on a computer. |
| `release/README.txt` | What goes with the ROM in a release: what the files are, how to start the game, that the project has nothing to do with Nintendo, and the licenses. |
| `studio.png` | The mark of Beater Studios, its monogram over its name, which the opening shows in the studio's colors. |

Since only `main.c` touches the console, the game is played whole on a computer. `test/training.c` checks the puzzles with no screen against the site: the rating after a row of tries and the puzzle of a day are the ones the site's own code gives, and the next puzzle and the puzzles of a run follow the site's rule, worked out there the slow way. `test/screens.c` goes through the opening, the settings and every board, sets games up and plays them to the end, one move by touch and the next by buttons, against the computer from both sides, through the menu and the taking back, with both screens drawn after every step and the sanitizers watching. It solves puzzles as a player would: the puzzle of the day, a wrong move, a solution asked for, a Streak to its first mistake, left and taken up again, and a Storm to the end of its clock. It learns as one would: every exercise of every lesson done in its fewest moves, by the plays the site itself judged, one that gets stuck and a mate missed, a practice position failed and one held to its end, the rules read, a piece moved about, a round of each way of the coordinates, and the tour. It goes through a game's moves, plays with each casual rule option and each setting that changes how a game is played or shown, sets a position of a puzzle up in the editor piece by piece and finds its mate on the analysis board, which has to be the one the core's own search finds, plays a game against the computer from it, and earns an achievement by the last move of a game that the site's own judge of them says earns it. It checks that every label and every text of the site fits where it is drawn in the three languages, and that every character of those texts has its picture. It checks the sound asked for after every move, and does with what the game wants kept what the console does: it writes it into the bytes of a file after every step, then turns the game off and on again, with the file whole, with a writing cut short, with every length of it and with changed and random bytes, and with what a later game would write. It all runs twice, the second time with room for only 48 moves a game, so that every game outgrows what is kept, as a very long one would. Given a folder (`build/screens <folder>`), it leaves pictures of the screens there, and the file as it is in the middle of a game.

Three ROMs then run in the DeSmuME emulator, with no window: `conformance.nds` checks every vector of [../conformance](../conformance/README.md) with the rules as the console's compiler built them, `computer.nds` has the computer place two armies and play itself, then times the search of the stronger levels and the search for a mate, and on a DSi that search at both speeds of its processor, and on the game itself `test/play.py` sends the opening on, starts a game, moves a piece by touching the screen, waits for the computer's answer, both of them heard, takes it back from the menu, opens the puzzle of the day, and makes the first move of the first lesson. That emulator gives a game like this no memory card, so the few lines of `main.c` that open, read and write the file run in no test a workflow runs: everything they are given and everything they write is checked on the computer, and they run as a whole only in the test of the DSi below, which is run by hand. They were checked by hand on an emulated card (DeSmuME's R4, with the SDK's driver for it): a file left in the middle of a game was read and the game taken up, and a file was made, written and read back the same. The sounds were checked by hand too, by recording what the emulator played and comparing it with what was meant. The `Ports` workflow does all of it on every change under `ports/`, with the SDK's image and the emulator checked by their hashes.

## What it showed

| | Nintendo DS |
|---|---|
| The ROM | 835 KB, 307 KB of it the sounds, 75 KB the puzzles and 82 KB the site's texts in three languages |
| Every vector, 989 of them | 6 s in all |
| A move of the computer at level 2 | 0.02 s |
| A move of the computer at level 3 | 0.10 s on average, 0.15 s at most |
| The search of levels 4 and 5 | about 1,900 positions a second: 3,000 for a move of level 4 and 10,000 for one of level 5 |
| The search for a mate | a mate in 2 found in 0.03 s, and none found three moves deep from the start of a game in 0.02 s |
| The same search on a DSi, in melonDS | 3,000 positions in 48 frames at the speed a DSi starts at, 96 at the speed of a DS |
| Drawing both screens again | up to 4 frames of the screen |

So far it has run only in emulators, not yet on a console. DeSmuME, which the tests of the workflow use, imitates a DS only. As a DSi the game runs in another emulator, melonDS, which needs a DSi's own BIOS, firmware and memory. Those are Nintendo's programs and hold what the console's owner kept in it, so they are never in this repository and no workflow has them: `test/dsi.py` (`make dsi`) is run by hand, by whoever has the files of a console of their own, and says at its top which they are. There the ROM starts as a DSi, its settings show the one a DSi has and a DS has not, `computer.nds` gets through the positions of the search twice as fast as at the speed of a DS, and a game written to the console's SD card is there to continue after a restart, which is the one time the lines of `main.c` that read and write the file run in a test. Times are the emulator's count of the console's frames, and DeSmuME is not exact about how long each instruction takes, so they are an order of size and not a measure. On a Game Boy the same vectors take 57 minutes and level 3 takes 26 s a move ([../gameboy](../gameboy/README.md)): this console has the room for the two stronger levels, which that one has not.

## What the ROM carries

Besides ligungi's own code (AGPL-3.0-or-later) and the glyphs (OFL-1.1), the ROM links parts of BlocksDS: libnds and the program of the second processor (Zlib), the startup code (MPL-2.0, whose source is in [the SDK](https://codeberg.org/blocksds/sdk/src/branch/master/sys/crts)), picolibc (BSD) and libgcc (GPL-3.0-or-later with the GCC runtime exception).
