# Core

The rules of Gungi and a computer opponent in C, shared by the ports. A port adds its own screen, input and sound on top of it.

| File | What it is |
|---|---|
| `ligungi.h`, `ligungi.c` | The rules: positions, legal moves, applying a move, how a game ends, and reading and writing positions and moves as text. |
| `ligungi_ai.h`, `ligungi_ai.c` | The computer opponent, in three levels. |
| `test/conformance.c` | Checks the rules against every vector of [../conformance](../conformance/README.md). |
| `test/ai.c` | Checks the computer opponent: a legal move in every position, mates found, and the levels playing each other. |

## How it is written

For the weakest machine a port targets, an 8-bit console with a few kilobytes of memory, so the same code serves every port:

- C99, with no recursion, no dynamic memory, no floating point and nothing wider than 32 bits.
- Structures go by pointer, never by value, and are copied field by field or with `memcpy`.
- Nothing large on the stack: the working positions and move buffers are static, so the functions are not reentrant.
- A list of moves is never needed whole. `lg_moves_from` gives the moves of one piece and `lg_drops` the placements of one role, and the computer opponent walks the moves that way.
- Tables instead of divisions, and scores in 16 bits.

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
| A position (`lg_position`) | 359 |
| A move (`lg_move`) | 4 |
| A game (`lg_game`), with `LG_HISTORY` of 256 | 1388 |
| The rules' own working memory | about 380 |
| The computer opponent's, with `LG_AI_MOVES` of 170 | about 2080 |

Three macros shrink it, defined when compiling:

| Macro | Effect |
|---|---|
| `LG_HISTORY` | How many positions a game remembers to tell a repetition, counted since the last capture or placement. 32 is plenty for play and brings a game down to 492 bytes. |
| `LG_AI_MOVES` | How many moves of one piece, or placements of one role, the computer weighs at a time. A smaller number only leaves some out. |
| `LG_NO_TEXT` | Leaves out reading and writing positions and moves as text, for a port that never does. |

Compiled for size on a 64-bit computer, the rules take about 10 KB of code (6.5 KB without text) and the computer opponent about 4 KB. An 8-bit processor needs several times that.

## Checking it

```sh
make test                 # every vector, then the computer opponent
make test SETS=rulebook   # the official rules only
make test SANITIZE=1      # the same, stopping at any invalid memory access or undefined behaviour
```

It needs a C compiler and `make`, nothing else. The `Ports` workflow runs it with Clang (every warning an error, then with the sanitizers) and with GCC whenever something under `ports/` changes, which a change to the rules does, since it writes the vectors again.

## Where it differs from the site's engine

Nothing in the rules. In what surrounds them:

- A position written with a tower of more than three pieces is refused. The site's engine reads it, and its board editor reports it as a problem.
- A repetition compares positions by a 32-bit hash of the board, the hands and the side to move, where the site compares them whole. Two different positions sharing a hash, four times in one game, is not something that happens in practice.
- A game forgets its earlier positions after a capture, a placement or a betrayal. None of them can come back: a hand never grows and a captured piece never returns. When more than `LG_HISTORY` positions pile up without one of those, the oldest is dropped.

The computer opponent follows the site's levels 1 to 3 (`packages/@ligungi/bot`), with the same evaluation: both give the same number, counted in halves, for every position of the vectors. Its draft is simpler than the site's: it never stacks, and before declaring done it looks only at the best single capture it would leave, not at the exchanges that follow or at a mate on the first move.
