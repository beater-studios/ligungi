# Nintendo DS and DSi

ligungi as a game for the Nintendo DS family: the rules and the computer opponent of [../core](../core/README.md) with two screens around them. One ROM runs on the DS, the DS Lite and the DSi. It plays offline, against the computer at three levels or between two people on one console, in the four modes of the official rules.

## Playing

The lower screen has the board, with the rulebook's numbers around it, and beside it the hand of whoever is to place a piece. The upper screen says whose turn it is and shows the other hand, then the tower that was picked, piece by piece, with how its top piece moves, or the last moves in rulebook notation.

| To | Touch | Buttons |
|---|---|---|
| Pick a tower, or look at one | the tower | the directions, then A |
| Pick a piece from the hand | the piece | L and R |
| Move or place what was picked | a marked square | the directions, then A |
| Drop the pick | the same tower or piece again | B |
| Declare done in a draft | Done | Y |
| Open the menu (take back, play again, new game) | Menu | START |

A square the pick can go to has a dot, and a tower it can land on has a ring, red when it can be captured. When a square takes more than one move, as a tower that can be captured or stacked on, a menu asks which. The game opens in English, or in Spanish on a console set to it, and Portuguese is chosen on the first screen.

Not there yet: keeping a game for later, sound, the rule options of casual games, and playing online, which is the next step of the ports.

## Building it

```sh
make            # build/ligungi.nds
make check      # the game played on this computer, with no console and no SDK
make test       # that, then the ROMs built and run in an emulator
```

The ROM needs [BlocksDS](https://blocksds.skylyrac.net/docs/setup/) 2.1.0 (`BLOCKSDS` and `WONDERFUL_TOOLCHAIN` say where it is when not under `/opt`). The tests need a C compiler, and Python with [py-desmume](https://github.com/SkyTemple/py-desmume) 0.0.9 (`pip install py-desmume==0.0.9` in a virtual environment, `PYTHON=/path/to/python` when it is not the one on the path). On Linux the emulator also loads the system's OpenGL and GLib libraries (`libgl1` and `libglib2.0-0` on Ubuntu), though it opens no window.

`build/ligungi.nds` opens in an emulator (melonDS, DeSmuME) and on a console that starts homebrew from its SD card.

## How it is made

| File | What it is |
|---|---|
| `source/ui.c` | The two screens and what the player does on them, over `ligungi_play` of the core. It knows nothing of the console: it is told of a touch or a button and draws on two pictures in memory. |
| `source/canvas.c` | Drawing on such a picture: rectangles, and glyphs blended with a color. |
| `source/texts.c` | Every text, in English, Portuguese and Spanish, with the site's names for the pieces and the modes. |
| `source/glyphs_*.c` | The letters, the kanji and the discs of the pieces as small pictures, written by `tools/glyphs.py` from the fonts the site uses (Noto Sans and Noto Serif JP, under the SIL Open Font License). They are kept here, so building needs neither the script nor the fonts. |
| `source/main.c` | The console around it: the pen, the buttons, and the copy of the two pictures to the screens. |
| `icon.png` | The site's icon in the 16 colors a ROM's icon has. |

Since only `main.c` touches the console, the game is played whole on a computer: `test/screens.c` sets games up and plays them to the end, one move by touch and the next by buttons, against the computer from both sides, through the menu and the taking back, with both screens drawn after every step and the sanitizers watching. Given a folder (`build/screens <folder>`), it leaves pictures of the screens there.

Three ROMs then run in the DeSmuME emulator, with no window: `conformance.nds` checks every vector of [../conformance](../conformance/README.md) with the rules as the console's compiler built them, `computer.nds` has the computer place two armies and play itself, and on the game itself `test/play.py` starts a game, moves a piece by touching the screen, waits for the computer's answer and takes it back from the menu. The `Ports` workflow does all of it on every change under `ports/`, with the SDK's image and the emulator checked by their hashes.

## What it showed

| | Nintendo DS |
|---|---|
| The ROM | 137 KB |
| Every vector, 989 of them | 8 s in all |
| A move of the computer at level 2 | 0.02 s |
| A move of the computer at level 3 | 0.12 s on average, 0.18 s at most |
| Drawing both screens again | up to 4 frames of the screen |

So far it has run only in the emulator, as a DS: not yet on a console, nor as a DSi, which the emulator does not imitate. Times are the emulator's count of the console's frames, and DeSmuME is not exact about how long each instruction takes, so they are an order of size and not a measure. On a Game Boy the same vectors take 57 minutes and level 3 takes 26 s a move ([../gameboy](../gameboy/README.md)): this console has room for a stronger opponent than the three levels the core has.

## What the ROM carries

Besides ligungi's own code (AGPL-3.0-or-later) and the glyphs (OFL-1.1), the ROM links parts of BlocksDS: libnds and the program of the second processor (Zlib), the startup code (MPL-2.0, whose source is in [the SDK](https://codeberg.org/blocksds/sdk/src/branch/master/sys/crts)), picolibc (BSD) and libgcc (GPL-3.0-or-later with the GCC runtime exception).
