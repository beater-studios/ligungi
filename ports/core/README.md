# Core

The rules of Gungi, a computer opponent in the site's five levels, the judging of the site's puzzles and lessons and what its board editor and analysis board ask of the rules in C, shared by the ports. A port adds its own screen, input and sound on top of it.

| File | What it is |
|---|---|
| `ligungi.h`, `ligungi.c` | The rules: positions, legal moves, applying a move, how a game ends, and reading and writing positions and moves as text. |
| `ligungi_ai.h`, `ligungi_ai.c` | The computer opponent's first three levels, which any machine runs. |
| `ligungi_search.h`, `ligungi_search.c` | Its levels 4 and 5: the site's search, move for move, for the machines with the speed and the memory for it (about 60 KB of its own). It stops by a count of positions where the site stops by its clock, and thinks in steps, so a port goes on drawing and listening while it does. |
| `ligungi_analysis.h`, `ligungi_analysis.c` | What the site's board editor and analysis board ask of the rules: what keeps a position set up by hand from being one a game can be in, and the search for a forced mate, which looks in steps like the stronger levels (about 40 KB of its own). |
| `ligungi_play.h`, `ligungi_play.c` | A game as a player handles it: a tower or a piece in hand is picked, the squares it can go to are marked, and picking one plays the move or offers the moves that go there. It keeps the moves to take them back, knows which side the computer plays, and writes a game as bytes for a port to keep (`lg_play_save`, `lg_play_load`, which plays the moves again through the rules), so every port plays the same way. A position that is no game, as a lesson's, is handled the same way with nothing that ends it (`lg_play_study`). The computer plays at any of the five levels: the two stronger ones think a few positions at a time (`lg_play_computer_think`), as many for a move as the port says its machine has time for (`lg_play_thinking`), and a port that cannot carry them builds with `LG_NO_SEARCH`. |
| `ligungi_content.h`, `ligungi_content.c` | Reading the files of [../content](../content/README.md) where they are, as in a ROM: their rows and columns, a row found by its key in a sorted file, and a move judged against the answers a row has for it. |
| `ligungi_puzzle.h`, `ligungi_puzzle.c` | The site's puzzles: a row opened as a position, a move judged by looking it up among the answers the site's judge wrote, and the solution given. |
| `ligungi_lesson.h`, `ligungi_lesson.c` | The site's lessons and practice positions: what an exercise asks judged as the site judges it (the squares to reach, a betrayal, towers to build, a trap, whether the goal went out of reach, the stars), its mates by looking the move up, and how a practice game stands. |
| `test/conformance.c` | Checks the rules against every vector of [../conformance](../conformance/README.md). |
| `test/ai.c` | Checks the computer opponent: a legal move in every position, mates found, and the levels playing each other. |
| `test/play.c` | Checks the game as a player handles it: every game of the vectors played again by picking and taken back to its start, a person against the computer, and games written as bytes and read back, whole, cut short and with changed bytes. |
| `test/puzzle.c` | Checks the puzzles: every row read, and every legal move of every position a solver can reach judged against the file, with a mate solved exactly by the moves that leave the opponent none. |
| `test/search.c` | Checks the stronger levels against [../conformance/computer](../conformance/README.md): every position weighed to the site's score, every search finding the site's move with its score and its count of positions looked at, thinking in steps coming to the same as thinking at once, level 4 winning against level 3 through the layer a port plays through, and two games that think in turns each getting a move of their own. |
| `test/analysis.c` | Checks the editor and the analysis against [../conformance/analysis](../conformance/README.md): every position set up by hand with the site's problems and no other, and every mate found in as many moves and by the same line as the site's, looking in steps or at once. |
| `test/lesson.c` | Checks the lessons and the practice positions: every play the site judged is played again and judged the same move by move, every legal move of every position of a mate is judged, the texts are found by their keys, and a lesson's position is handled by picking. |
| `test/pack.c`, `test/packed.c` | The vectors packed for a machine with no files, and the check a console runs on them (`test/packed.h` has the format). [../gameboy](../gameboy/README.md) runs it in a ROM. |

## How it is written

For the weakest machine a port targets, an 8-bit console with a few kilobytes of memory, so the same code serves every port:

- C99, with no recursion, no dynamic memory, no floating point and nothing wider than 32 bits. The stronger levels keep to that too: their search walks a list of positions of its own instead of calling itself.
- Structures go by pointer, never by value, and are copied field by field or with `memcpy`.
- Nothing large on the stack: the working positions and move buffers are static, so the functions are not reentrant.
- A list of moves is never needed whole. `lg_moves_from` gives the moves of one piece and `lg_drops` the placements of one role, and the computer opponent walks the moves that way.
- Tables instead of multiplications and divisions, and scores in 16 bits. The stronger levels, which a small machine does not carry, are the exception: their scores take 32.
- Where the plain way was too slow for such a processor, a shortcut does the same and the tests compare the two: whether a square is attacked is looked for outwards from the square, not by asking every piece; each Marshal's square is remembered instead of looked for; and a question that has its answer stops the walk over the moves.

## Using it

```c
lg_game game;
lg_position start;
lg_move moves[64], move;

lg_setup(&start, LG_ADVANCED, LG_WHITE, 0, LG_AFTER_FIRST);
lg_game_start(&game, &start);

/* The player picks a piece: show where it can go. */
uint16_t count = lg_moves_from(&game.position, square, moves, 64);

/* The computer answers. */
lg_ai_seed(seed);
if (lg_ai_choose(&game.position, 2, &move)) lg_game_play(&game, &move);

if (game.outcome != LG_ONGOING) { /* LG_MATE, LG_CAPTURE, LG_REPETITION or LG_INSUFFICIENT */ }
```

`lg_game_play` refuses a move that is not legal, and any move once the game is over. `lg_apply` checks nothing and is for code that already knows the move is legal.

## Memory

| What | Bytes |
|---|---|
| A position (`lg_position`) | 361 |
| A move (`lg_move`) | 4 |
| A game (`lg_game`), with `LG_HISTORY` of 256 | 1392 |
| The rules' own working memory | about 380 |
| The computer opponent's, with `LG_AI_MOVES` of 170 | about 2080 |

Three macros shrink it, defined when compiling:

| Macro | Effect |
|---|---|
| `LG_HISTORY` | How many positions a game remembers to tell a repetition, counted since the last capture or placement. 32 is plenty for play and brings a game down to 496 bytes. |
| `LG_AI_MOVES` | How many moves of one piece, or placements of one role, the computer weighs at a time. A smaller number only leaves some out. |
| `LG_NO_TEXT` | Leaves out reading and writing positions and moves as text, for a port that never does. |

Compiled for size on a 64-bit computer, the rules take about 11.5 KB of code (8 KB without text) and the computer opponent about 4.5 KB. For the Game Boy they come to 13.7 KB and about 5 KB.

## Checking it

```sh
make test                 # every vector, the same vectors packed, the computer opponent, then a game by picking
make test SETS=rulebook   # the official rules only
make test SANITIZE=1      # the same, stopping at any invalid memory access or undefined behaviour
```

It needs a C compiler and `make`, nothing else. The `Ports` workflow runs it with Clang (every warning an error, then with the sanitizers) and with GCC whenever something under `ports/` changes, which a change to the rules does, since it writes the vectors again. It then builds the same code for the Game Boy and for the Nintendo DS and runs it in an emulator of each.

## Where it differs from the site's engine

Nothing in the rules. In what surrounds them:

- A position written with a tower of more than three pieces is refused. The site's engine reads it, and its board editor reports it as a problem.
- A repetition compares positions by a 32-bit number made from the board, the hands and the side to move (a CRC-32), where the site compares them whole. Two different positions sharing a number, four times in one game, is not something that happens in practice.
- A game forgets its earlier positions after a capture, a placement or a betrayal. None of them can come back: a hand never grows and a captured piece never returns. When more than `LG_HISTORY` positions pile up without one of those, the oldest is dropped.

The computer opponent follows the site's levels 1 to 3 (`packages/@ligungi/bot`), with the same evaluation: both give the same number, counted in halves, for every position of the vectors. Its draft is simpler than the site's: it never stacks, and before declaring done it looks only at the best single capture it would leave, not at the exchanges that follow or at a mate on the first move.
