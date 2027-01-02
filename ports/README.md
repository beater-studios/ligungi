# Ports

ligungi on machines that cannot run the site. Each port has a folder of its own here, with its own build and its own workflow, and stays out of the npm workspaces and of the server's image.

A port never changes a rule: [docs/rules.md](../docs/rules.md) is the source of truth for all of them, as it is for the site. An engine written for a port must give the same answers as the site's engine for every vector of [conformance/](conformance/README.md) before it is released.

A port's game has a catalog code of the project's own, `LGG-<platform>-<edition>`, for its releases and for whatever is ever printed for it. The edition is a number that counts the editions of that game, from 001, the one the project's releases carry: `LGG-NDS-001` is the game for the Nintendo DS and DSi, and the Game Boy's will be `LGG-GB-001`. Which version of a game it is comes beside the code, and is the project's own version. The code is not a product code of the console's maker and does not take the form of one.

[features.md](features.md) says what each port has of the site and what it still owes, and is updated with every change that gives the site something new for players.

| Folder | What it is |
|---|---|
| `conformance/` | The positions, games and expected answers every port is checked against, generated from the site's engine. |
| `content/` | The site's puzzles, lessons, practice positions and texts for learning as the ports carry them, with every right answer worked out by the site's own judge. |
| `core/` | The rules, a computer opponent, the judging of the puzzles and the lessons and what the analysis board asks of the rules in C, written for the weakest machine a port targets and shared by all of them. |
| `gameboy/` | The Game Boy: for now, the test ROMs that prove `core/` on the console, run in an emulator. |
| `ds/` | The Nintendo DS and DSi: the first whole game, offline, against the computer or between two people on one console, with the site's puzzles, what it teaches the game with, its analysis board and its board editor. |
