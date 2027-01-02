# Content

The site's content as the ports carry it: its puzzles, its lessons, its practice positions, and what it says about them and about the rules, in English, Portuguese and Spanish.

The files are generated (`npm run content`, from `scripts/content/generate.ts`) from `packages/@ligungi/content` and from the site's messages (`apps/web/src/i18n/locales`), and never edited by hand. `scripts/content/puzzles.test.ts` and `lessons.test.ts` check them in `npm test`, so a change to the puzzles, the lessons, the practice positions, how the site judges them, or one of those texts fails there until they are written again.

| File | What it has |
|---|---|
| `puzzles.tsv` | The puzzles, with every right answer. |
| `lessons.tsv` | The exercises of the lessons, stage by stage, with the right moves of the mates. |
| `lesson-plays.tsv` | Plays of the lessons with what the site says after each move, to check a port's own judging against. |
| `practice.tsv` | The practice positions. |
| `texts.tsv` | The site's texts for learning, by key, in three languages. |

## Format

UTF-8 text, lines ending in a line feed, columns separated by one tab. Lines that start with `#` and empty lines are skipped. Positions are written as FEN and moves in machine notation, as in [../conformance](../conformance/README.md).

### `puzzles.tsv`: one row a puzzle

| Column | Meaning |
|---|---|
| `id` | The puzzle's name on the site, eight hexadecimal digits: `/puzzles/<id>`. |
| `kind` | `mate`, `material` or `defense`. |
| `moves` | How many moves the solver plays in the puzzle's own solution, 1 to 3. For a mate, it is a mate in that many. |
| `rating` | How hard the site takes the puzzle to be before anyone tried it. |
| `source` | The game on the site the position comes from, as `game#ply`, or `-`. It goes on with the solution, so it is for after the puzzle. |
| `fen` | The position, with the solver to move. |
| `answers` | Every move the site takes as right, here and after each of them. |

The answers are separated by spaces. A move alone solves the puzzle. `move:reply(answers)` is a right move that the opponent meets with `reply`, after which the answers in the brackets are the right ones. The first answer of each step is the puzzle's own solution, which is what a port shows when asked for it.

```
f1f4:f6g5(e2g2:g5h6(g2g7=) e2g4:g5h6(g4g7=))
```

Here `f1f4` is the only right first move and is answered by `f6g5`. Then both `e2g2` and `e2g4` are right, each answered by `g5h6`, and each followed by the one move that ends it.

The mates of the lessons have their answers in the same form.

The site judges a move by the stored solution, by other wins and defenses worked out when the puzzle was made, and, in a mate, by whether the opponent is left without a move (`judgeMove` in `packages/@ligungi/content/src/judge.ts`). All of that is already in the answers, so a port judges a move by looking it up: it never repeats the site's judging and cannot judge otherwise. [../core](../core/README.md) reads and judges these rows in C (`ligungi_puzzle`), and its test judges every legal move of every position a solver can reach against this file.

### `lessons.tsv`: one row an exercise

| Column | Meaning |
|---|---|
| `stage` | The stage the exercise belongs to, by the site's name for it. The rows are in the site's order, so a stage is the rows that follow one another with its name. |
| `id` | The exercise's name on the site. |
| `par` | The fewest moves that reach the goal: done in that many, the exercise earns three stars. |
| `goal` | What the exercise asks, as below. |
| `fen` | The position, with the player to move. Many have no Marshal, or pieces of one side only. |
| `answers` | For a mate, every move that still forces it, as in the puzzles; `-` otherwise. |

| Goal | What it asks |
|---|---|
| `targets:e3,f4` | End moves on every one of these squares, in any order. |
| `escape` | Get the Marshal out of attack. |
| `betray:e3` | Turn the enemy pieces of the tower on that square with the Tactician. |
| `mate:2` | Mate in that many moves, against the defense that holds out longest. |
| `place-marshal` | Place the Marshal in the draft. |
| `finish-draft` | End the draft. It is the one exercise where declaring done is offered. |
| `build:d3=2,e3=2` | Have an own tower at least that tall on each of those squares. |
| `trap` | End the draft with the opponent, who moves first, left without a move. |

In every goal but `mate` the opponent does not move: the turn comes straight back to the player. In a mate the site asks a search whether a move still forces mate in the moves left and for the longest defense (`solvesMate` and `longestDefense` of `packages/@ligungi/bot`). All of that is worked out here, so a port looks the move up and searches nothing: a move that is not among the answers is wrong, and costs a star.

The other goals a port judges itself, as `packages/@ligungi/content/src/lessons.ts` does. [../core](../core/README.md) has that in C (`ligungi_lesson`).

### `lesson-plays.tsv`: one row a play of an exercise

What the site's own judging says of sample plays of every exercise that is no mate: its solution, plays by chance and plays that head for the goal. A port plays each one again and must say the same after every move.

| Column | Meaning |
|---|---|
| `id` | The exercise. |
| `moves` | The player's moves, separated by spaces. |
| `verdicts` | What the site says after each move, in the same order. |

A verdict is `play` (the exercise goes on), `done=3` (done, with its stars), `stuck` (no move can reach the goal any more, so it has to start over) or `missed` (a trap whose draft ended with the opponent still able to move). After a `/` come the squares still to reach, which the site marks with a star: `play/e3,f4`.

### `practice.tsv`: one row a position

| Column | Meaning |
|---|---|
| `section` | The section the position belongs to, by the site's name for it. |
| `id` | The position's name on the site. |
| `goal` | `mate:12`, `win:12` or `survive:20`: win by mate, win in any way, or still be in the game, after that many moves of the player. |
| `fen` | The position, with the player to move. The computer plays the other side. |

### `texts.tsv`: one row a text

| Column | Meaning |
|---|---|
| `key` | The text's key in the site's messages, as `lessons.exercises.pieces-marshal.hint`. |
| `en`, `pt`, `es` | The text in English, Portuguese and Spanish. |

It has the messages of the parts of the site a port teaches from (`coordinates`, `learn`, `lessons`, `practice`, `sheet` and `trainer`), of the casual rule options (`create.rules`, `freeDraftHint`), the short names of the pieces (`pieces.short`), the achievements a player earns alone (three of `achievements.list`) and the names of the themes, the piece shapes, the piece colors and the holiday looks (some of `settings`, `holiday.boards` and `holiday.pieceSets`) that take no argument, with their markup taken out. A line break is written `\n` and a backslash `\\`. A text missing in a language is the English one, as on the site. The rows are sorted by key as bytes, so a port finds one by halving the file, with no list of its rows.

The texts name kanji and kana (`帥`, `ツケ`), so a port that draws its own letters needs those too. What the exercise `pieces-marshal` says is `lessons.exercises.pieces-marshal.instruction` and `.hint`; a stage has `lessons.stages.<stage>.title` and `.intro`; a practice position is named by `practice.positions.<id>` and its section by `practice.sections.<section>.title` and `.intro`.
