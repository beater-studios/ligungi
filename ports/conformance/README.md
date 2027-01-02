# Conformance vectors

What the rules engine (`packages/@ligungi/engine`) answers for a set of positions and games, written as plain text. An engine written in another language reads these files and must give the same answers before it is used anywhere: that is how every port plays the same Gungi as the site.

The files are generated (`npm run conformance`, from `scripts/conformance/generate.ts`) and never edited by hand. `scripts/conformance/vectors.test.ts` checks them against the engine in `npm test`, so a change to the rules fails there until they are written again.

## Sets

| Folder | What it holds |
|---|---|
| `rulebook/` | The official rules alone: the four modes, White or Black placing first. |
| `options/` | Positions and games with one of the casual rule options on (free draft, done with the last placement, full draft, who moves first after the draft, partial betrayal). |
| `computer/` | What the site's stronger computer opponent answers for positions of `rulebook/`: for a port that carries that opponent, not for the rules. |
| `analysis/` | What the site's board editor and analysis board answer: the problems of a position set up by hand, and the forced mate found in one. For a port that has them. |

A port that plays only the official rules passes `rulebook/` and skips `options/`. No position of `rulebook/` has an option, and every position of `options/` has one. `computer/` and `analysis/` are apart from both: see "The stronger computer" and "The editor and the analysis" below.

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

## The stronger computer

The site's computer opponent has five levels (`packages/@ligungi/bot`). The first three look at most two moves ahead, and a port writes them in its own way. Levels 4 and 5 are a search, and a port that carries it has to look at the same moves in the same order to play as the site does, so `computer/` has what the site's own search answers. It is written by the same `npm run conformance`, and `scripts/conformance/computer.test.ts` fails when the site's search or its weights change until it is written again.

Scores are whole numbers, in thousandths of the site's points: its weights all come to thousandths, so a port that adds them up as whole numbers gets the very number. The positions are those of `rulebook/positions.tsv` that are past the draft, have both Marshals on the board and a move to make.

### `computer/weighed.tsv`: what a position is worth

| Column | Meaning |
|---|---|
| `fen` | The position. |
| `score` | What it is worth to the side to move (`evaluateForSideToMove` with the site's tuned weights). |

### `computer/searched.tsv`: what the search finds

| Column | Meaning |
|---|---|
| `fen` | The position. |
| `depth` | How deep the search looks, in moves, before the captures it goes on through. |
| `move` | The move it finds, in machine notation. |
| `score` | That move's score. |
| `nodes` | How many positions it looked at. |

The search runs with no clock and with the legal moves left in the order the rules list them, where the site shuffles them so that games differ, and with no game before the position. The count of positions is the strict part: only a search that goes through the same moves in the same order gets it. It can still be a few positions off in a row or two: the site adds its weights up in floating point, so two positions worth exactly the same in whole numbers can be a rounding apart there, and a line is cut short in one and not in the other. The move and its score are the same either way.

## The editor and the analysis

The site's board editor lets a person set up any position, and says what keeps it from being one a game can be in (`positionProblems` of the rules engine). Its analysis board looks for a forced mate (`findMate`, over the mate search of `packages/@ligungi/bot`). `analysis/` has what both answer, written by the same `npm run conformance`, and `scripts/conformance/analysis.test.ts` fails when either changes until it is run.

### `analysis/problems.tsv`: what keeps a position from being valid

| Column | Meaning |
|---|---|
| `fen` | A position past its draft, as someone at the editor leaves it. |
| `problems` | The kinds of problem it has, in the order of the alphabet, separated by commas, or `-` for none: `marshalCount` (a side without its one Marshal on the board), `marshalCovered` (a piece on a Marshal), `marshalInHand`, `marshalStacked` (a Marshal on another piece in a mode where it never is), `tooHigh` (a tower higher than the mode allows), `tooMany` (more pieces of a role than a player has in the mode) and `waitingInCheck` (the Marshal of the side that is not to move could be captured, unless play can have just started there). |

The positions are those of games of `rulebook/positions.tsv` with up to three changes made by hand: a piece put on a square or taken off it, a piece into a hand or out of it, the other side to move, another mode. No tower is higher than three pieces, the most a port keeps.

### `analysis/mates.tsv`: the mate found

| Column | Meaning |
|---|---|
| `fen` | The position. |
| `moves` | How many moves of the side to move the shortest mate takes, or `0` when none is found as far as the site looks there. |
| `line` | That mate's moves in machine notation, separated by spaces, with the defender's replies between the attacker's, or `-`. |

The search follows the convention of tsume problems: every move of the attacker attacks the Marshal, so a mate that needs a quiet move is not found. It looks three of the attacker's moves ahead with at most four pieces in the two hands together, two with at most ten, and one with more. The line is the strict part: the attacker plays the first move that forces mate in the order the rules list the moves, and the defender the first of the replies that hold out longest, so only a search that tries the same moves in the same order gets it.

## What the vectors do not cover

Clocks, resigning, draw offers and takebacks belong to the game around the rules, and are not here. Neither is how well the first three levels of the computer play, nor how the stronger ones place their pieces in the draft.

## How they were chosen

The generator plays a few hundred seeded games in every mode and with every option (some at random, some that capture whenever they can, some that place every piece in the draft, some that shuffle a piece back and forth), plays every puzzle, practice position and lesson of the site, and adds short games written by hand for what play seldom reaches. Every position on the way gets the list of what it shows of the rules: each piece's reach in each direction on each tier and for each color, a jump or an arrow blocked or not by a tower, what a piece may do on a tower of each height, a drop at the frontier, a betrayal that can or cannot be paid from the hand, a draft cut short, each way a game ends. The files keep a small set of positions in which each of those appears twice (once, when play reached it a single time), and games that between them play every kind of move.

To see whether that is enough, a copy of the engine was changed in 94 ways, one at a time: a piece's reach, a blocked jump taken as open, a tower limit, the hand not paying for a betrayal, a draft that ends at the wrong moment, a repetition counted without the hands. The files tell 92 of those changed engines from the real one. The other two change nothing that can happen in a game: one only differs for an arrow path that no Archer has, the other for an enemy piece inside a player's own first three rows during the draft.
