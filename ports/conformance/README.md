# Conformance vectors

What the rules engine (`packages/@ligungi/engine`) answers for a set of positions and games, written as plain text. An engine written in another language reads these files and must give the same answers before it is used anywhere: that is how every port plays the same Gungi as the site.

The files are generated (`npm run conformance`, from `scripts/conformance/generate.ts`) and never edited by hand. `scripts/conformance/vectors.test.ts` checks them against the engine in `npm test`, so a change to the rules fails there until they are written again.

## Sets

| Folder | What it holds |
|---|---|
| `rulebook/` | The official rules alone: the four modes, White or Black placing first. |
| `options/` | Positions and games with one of the casual rule options on (free draft, done with the last placement, full draft, who moves first after the draft, partial betrayal). |

A port that plays only the official rules passes `rulebook/` and skips `options/`. No position of `rulebook/` has an option, and every position of `options/` has one.

## Format

UTF-8 text, lines ending in a line feed, columns separated by one tab. Lines that start with `#` and empty lines are skipped. A last column can be empty.

Positions are written as FEN and moves in machine notation, both described under "Notation" in [docs/api.md](../../docs/api.md) and in the engine's `fen.ts` and `notation.ts`. The rules themselves are in [docs/rules.md](../../docs/rules.md).

### `setups.tsv`: where a game starts

| Column | Meaning |
|---|---|
| `mode` | `intro`, `beginner`, `intermediate` or `advanced`. |
| `first` | `w` or `b`: who places first in the draft, or moves first without one. |
| `options` | The rule options as the FEN writes them after the phase letter (`+`, `*`, `!`, `^`, then `s`, `f` or `l`), or `-` for none. |
| `fen` | The starting position. |

### `positions.tsv`: the moves of a position

| Column | Meaning |
|---|---|
| `fen` | The position. |
| `check` | `check` when the Marshal of the side to move could be captured, `-` otherwise. |
| `outcome` | How a game that starts here stands, as in `games.tsv`. |
| `count` | How many legal moves there are. |
| `moves` | The legal moves, sorted by their bytes and separated by one space. |

The moves are what the move generator gives for the position, whatever the outcome: a position without a Marshal (as the lessons use) or one already drawn still lists them. When the outcome is not `-` the game is over and none of them can be played.

### `games.tsv`: whole games

| Column | Meaning |
|---|---|
| `start` | The position the game starts from. |
| `moves` | The moves played, in order, separated by one space. Each one is legal when it is played. |
| `outcome` | How the game stands after the last move. |
| `final` | The position after the last move. |

The outcome is `-` while the game goes on, or one of these, looked for in this order and only in the play phase:

| Outcome | When |
|---|---|
| `capture:w`, `capture:b` | The side to move has no Marshal on the board. The letter is the winner. |
| `repetition` | The same board, hands and side to move for the fourth time since the play phase began. A draw. |
| `insufficient` | Only the two Marshals on the board, nothing in either hand, and they are not on neighbouring squares. A draw. |
| `mate:w`, `mate:b` | The side to move has no legal move, attacked or not. The letter is the winner. |

A finished game takes no more moves: when a row plays on after the fourth time a board comes back, that was not a repetition.

### `perft.tsv`: counting move sequences

| Column | Meaning |
|---|---|
| `fen` | The position. |
| `depth` | How many moves deep. |
| `nodes` | How many sequences of that many legal moves start from the position. |

Counted with the move generator and the move application alone: no game ends on the way, so a sequence goes on past a captured Marshal or a repeated position.

### `notation.tsv`: the rulebook notation

| Column | Meaning |
|---|---|
| `fen` | The position before the move. |
| `move` | The move in machine notation. |
| `rulebook` | The same move in the rulebook notation, `column-row-level piece` with 新 for a piece from the hand, 取 for a capture, 返 for a betrayal, and `済み` for done. |

A port that never shows moves as text can skip this file.

## What the vectors do not cover

Clocks, resigning, draw offers and takebacks belong to the game around the rules, and are not here. Neither is how well a computer opponent plays.

## How they were chosen

The generator plays a few hundred seeded games in every mode and with every option (some at random, some that capture whenever they can, some that place every piece in the draft, some that shuffle a piece back and forth), plays every puzzle, practice position and lesson of the site, and adds short games written by hand for what play seldom reaches. Every position on the way gets the list of what it shows of the rules: each piece's reach in each direction on each tier and for each color, a jump or an arrow blocked or not by a tower, what a piece may do on a tower of each height, a drop at the frontier, a betrayal that can or cannot be paid from the hand, a draft cut short, each way a game ends. The files keep a small set of positions in which each of those appears twice (once, when play reached it a single time), and games that between them play every kind of move.

To see whether that is enough, a copy of the engine was changed in 94 ways, one at a time: a piece's reach, a blocked jump taken as open, a tower limit, the hand not paying for a betrayal, a draft that ends at the wrong moment, a repetition counted without the hands. The files tell 92 of those changed engines from the real one. The other two change nothing that can happen in a game: one only differs for an arrow path that no Archer has, the other for an enemy piece inside a player's own first three rows during the draft.
