# Content

The site's content as the ports carry it. For now that is its puzzles; the lessons and the practice positions come next.

The files are generated (`npm run content`, from `scripts/content/generate.ts`) from `packages/@ligungi/content` and never edited by hand. `scripts/content/puzzles.test.ts` checks them in `npm test`, so a change to the puzzles, or to how the site judges them, fails there until they are written again.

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

The site judges a move by the stored solution, by other wins and defenses worked out when the puzzle was made, and, in a mate, by whether the opponent is left without a move (`judgeMove` in `packages/@ligungi/content/src/judge.ts`). All of that is already in the answers, so a port judges a move by looking it up: it never repeats the site's judging and cannot judge otherwise. [../core](../core/README.md) reads and judges these rows in C (`ligungi_puzzle`), and its test judges every legal move of every position a solver can reach against this file.
