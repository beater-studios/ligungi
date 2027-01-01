/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The site's puzzles, for the ports. A port carries ../content/puzzles.tsv as it is: one row a puzzle, with the
 * position, and every answer the site takes as right already worked out from how the site judges. So a move is judged
 * here by looking it up, and a port never has to repeat the site's judging, nor can it judge otherwise.
 *
 * The answers of a row are `move` for a move that solves the puzzle and `move:reply(answers)` for one the opponent
 * answers, with the answers that follow in the brackets. The first of each step is the puzzle's own solution.
 *
 * It reads positions and moves as text, so it is left out with LG_NO_TEXT.
 */
#ifndef LIGUNGI_PUZZLE_H
#define LIGUNGI_PUZZLE_H

#include "ligungi.h"

#ifndef LG_NO_TEXT

/* A mate, in as many moves as the puzzle says; material to win; or the one move that stops a mate. */
enum { LG_PUZZLE_MATE, LG_PUZZLE_MATERIAL, LG_PUZZLE_DEFENSE };

enum { LG_ANSWER_WRONG, LG_ANSWER_RIGHT, LG_ANSWER_SOLVED };

#define LG_PUZZLE_ID 8

typedef struct {
  /* Its name on the site, LG_PUZZLE_ID characters with no 0 after them: ligungi.org/puzzles/<id>. */
  const char *id;
  uint8_t kind;
  /* How many moves the solver plays in its solution. */
  uint8_t moves;
  /* How hard it is before anyone tried it, as the site rates it: from 1000 up. */
  uint16_t rating;
  /* The game on the site it comes from, as `game#ply`, with how many characters that is: none is a length of 0. */
  const char *source;
  uint8_t source_length;
  lg_position start;
  /* The right moves from where the solver is, and where the row ends. */
  const char *answers;
  const char *end;
} lg_puzzle;

/*
 * The rows of the file, whose text goes from `text` up to `end`: the first one, and the one after a row, or 0 when
 * there is none. Lines that start with # and empty lines are no rows.
 */
const char *lg_puzzle_first(const char *text, const char *end);
const char *lg_puzzle_next(const char *row, const char *end);

/* Reads a row into a puzzle, at its start. It says no to a row that is not written as the file's are. */
bool lg_puzzle_open(lg_puzzle *puzzle, const char *row, const char *end);
/*
 * Judges a move of the solver, legal where the solver is. A right one that does not solve the puzzle yet gives the
 * opponent's reply, and the puzzle goes on to the answers after it: the port plays both moves.
 */
uint8_t lg_puzzle_answer(lg_puzzle *puzzle, const lg_move *move, lg_move *reply);
/* The solution's move from where the solver is. */
bool lg_puzzle_solution(const lg_puzzle *puzzle, lg_move *move);

#endif

#endif
