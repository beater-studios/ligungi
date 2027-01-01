# Game Boy

Where the shared C code of [../core](../core/README.md) is proved on the weakest machine the ports target, before any game is built on it. For now this folder holds two test ROMs and no game.

| ROM | What it does |
|---|---|
| `conformance.gb` | Checks the conformance vectors with the rules as the Game Boy's compiler built them: every starting position, position, game and notation of [../conformance](../conformance/README.md), packed into the ROM's banks. |
| `computer.gb` | Has the computer opponent place an army in a draft, play a game at level 2 against level 1, and give two moves at level 3. Every move goes through the rules, which refuse an illegal one. |

Both show their progress on the screen and end with `PASSED` or `FAILED`, so they can be run on a console. `test/run.py` runs them in an emulator with no window and reads the result from the ROM's memory.

## Running them

```sh
make test GBDK_HOME=/path/to/gbdk PYTHON=/path/to/venv/bin/python
```

It needs [GBDK-2020](https://github.com/gbdk-2020/gbdk-2020) 4.6.0, a C compiler for the packer, and Python with [PyBoy](https://github.com/Baekalfen/PyBoy) 2.9.1 (`pip install pyboy==2.9.1` in a virtual environment). The `Ports` workflow does the same on every change under `ports/`, with both tools checked by their hashes.

## What it showed

The same source builds for the Game Boy, and every vector is answered there as written.

| | Original Game Boy |
|---|---|
| Code of the rules, with reading and writing text | 13.7 KB, in one bank of the ROM |
| Code of the computer opponent | about 5 KB |
| Memory of a game with the rules | about 1 KB of the console's 8 KB |
| Memory of the computer opponent | about 1.5 KB more |
| Every legal move of a position | 1.4 s on average, 8 s for the largest draft |
| The moves of one piece | a small part of that, since the list is made piece by piece |
| Playing a move through the rules | about 0.25 s |
| The computer placing a piece in the draft | 0.05 s |
| A move of the computer at level 2 | 8 s on average, up to 14 s |
| A move of the computer at level 3 | about 26 s |

Times are the emulator's count of the console's own frames, not a clock on a real console. A Game Boy Color runs the same code at twice the speed.

Getting there took four changes to the shared code, all of them kept for every port and checked on a computer against the plain way of doing the same thing: the Marshal's safety looks outwards from the Marshal instead of asking every piece on the board, each Marshal's square is remembered, a question that has its answer stops the walk over the moves, and repetition compares positions by a number that takes no multiplication. The first measure of the whole list of moves was 12 seconds.

What it means for the game: the rules fit and answer fast enough for a player. The computer at level 2 is slow but playable, and level 3 is for the Game Boy Color or a faster console. The rules take most of one bank, so the game's own code goes in other banks.
