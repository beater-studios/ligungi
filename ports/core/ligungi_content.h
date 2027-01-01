/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Reading the files of ../content, which a port carries as they are: text whose rows end in a line feed and whose
 * columns are separated by a tab, with the lines that start with # and the empty ones skipped. The text goes from a
 * first character up to `end` and is never written to, so it can stay in a ROM, and nothing here needs a 0 after it.
 *
 * It also judges a move against the answers a row has for it, which the puzzles and the mates of the lessons share:
 * `move` for a move that ends it and `move:reply(answers)` for one the opponent answers, with the answers that follow
 * in the brackets.
 *
 * It reads moves as text, so it is left out with LG_NO_TEXT.
 */
#ifndef LIGUNGI_CONTENT_H
#define LIGUNGI_CONTENT_H

#include "ligungi.h"

#ifndef LG_NO_TEXT

/* The first row of a file and the one after a row, or 0 when there is none. */
const char *lg_rows_first(const char *text, const char *end);
const char *lg_rows_next(const char *row, const char *end);
/* Where the row that starts at `row` ends: at its line feed, or at the end of the text. */
const char *lg_row_end(const char *row, const char *end);
/*
 * The columns of a row: where each starts and stops, for at most `capacity` of them. Returns how many the row has,
 * which can be more.
 */
uint8_t lg_row_columns(const char *row, const char *end, const char **start, const char **stop, uint8_t capacity);
/*
 * The row whose first column is `key`, in a file whose rows are sorted by it as bytes, or 0. It halves the text, so
 * it needs no list of the rows.
 */
const char *lg_rows_find(const char *text, const char *end, const char *key);

/* Whether the text from `at` up to `stop` is the word, and the number it writes, of at most five digits. */
bool lg_text_is(const char *at, const char *stop, const char *word);
bool lg_text_number(const char *at, const char *stop, uint16_t *value);
/* A square as the files write it, a1 to i9, or LG_NO_SQUARE. */
uint8_t lg_text_square(const char *at, const char *stop);

enum { LG_ANSWER_WRONG, LG_ANSWER_RIGHT, LG_ANSWER_SOLVED };

/* The right moves from where the solver is, and where they end. */
typedef struct {
  const char *at;
  const char *end;
} lg_answers;

/*
 * Judges a move of the solver. A right one that does not end it yet gives the opponent's reply, and the answers go on
 * to the ones after it.
 */
uint8_t lg_answers_judge(lg_answers *answers, const lg_move *move, lg_move *reply);
/* The first right move from where the solver is. */
bool lg_answers_first(const lg_answers *answers, lg_move *move);

#endif

#endif
