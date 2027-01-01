/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_puzzle.h"

#ifndef LG_NO_TEXT

#include <string.h>

/* The position of the row, copied out to be read as text ended by a 0. */
static char text[LG_FEN_MAX];

const char *lg_puzzle_first(const char *file, const char *end) { return lg_rows_first(file, end); }

const char *lg_puzzle_next(const char *row, const char *end) { return lg_rows_next(row, end); }

bool lg_puzzle_open(lg_puzzle *puzzle, const char *row, const char *end) {
  static const char *const kinds[] = {"mate", "material", "defense"};
  const char *column[7];
  const char *stop[7];
  uint16_t value;
  uint8_t i;
  if (lg_row_columns(row, end, column, stop, 7) != 7 || stop[0] - column[0] != LG_PUZZLE_ID) return false;
  puzzle->id = column[0];
  for (i = 0; i < 3 && !lg_text_is(column[1], stop[1], kinds[i]); i++) {}
  if (i == 3) return false;
  puzzle->kind = i;
  if (!lg_text_number(column[2], stop[2], &value) || !value || value > 3) return false;
  puzzle->moves = (uint8_t)value;
  if (!lg_text_number(column[3], stop[3], &puzzle->rating)) return false;
  puzzle->source = column[4];
  puzzle->source_length = lg_text_is(column[4], stop[4], "-") ? 0 : (uint8_t)(stop[4] - column[4]);
  if (stop[4] - column[4] > 40 || (size_t)(stop[5] - column[5]) >= sizeof text) return false;
  memcpy(text, column[5], (size_t)(stop[5] - column[5]));
  text[stop[5] - column[5]] = 0;
  if (!lg_parse_fen(&puzzle->start, text) || puzzle->start.phase != LG_PLAY) return false;
  puzzle->answers = column[6];
  puzzle->end = stop[6];
  return column[6] < stop[6];
}

uint8_t lg_puzzle_answer(lg_puzzle *puzzle, const lg_move *move, lg_move *reply) {
  lg_answers answers;
  uint8_t verdict;
  answers.at = puzzle->answers;
  answers.end = puzzle->end;
  verdict = lg_answers_judge(&answers, move, reply);
  puzzle->answers = answers.at;
  return verdict;
}

bool lg_puzzle_solution(const lg_puzzle *puzzle, lg_move *move) {
  lg_answers answers;
  answers.at = puzzle->answers;
  answers.end = puzzle->end;
  return lg_answers_first(&answers, move);
}

#endif
