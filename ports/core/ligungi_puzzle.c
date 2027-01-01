/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_puzzle.h"

#ifndef LG_NO_TEXT

#include <string.h>

/* A position or a move of the row, copied out to be read as text ended by a 0. */
static char text[LG_FEN_MAX];

static const char *row_from(const char *at, const char *end) {
  while (at < end && (*at == '#' || *at == '\n' || *at == '\r')) {
    while (at < end && *at != '\n') at++;
    if (at < end) at++;
  }
  return at < end ? at : 0;
}

const char *lg_puzzle_first(const char *file, const char *end) { return row_from(file, end); }

const char *lg_puzzle_next(const char *row, const char *end) {
  while (row < end && *row != '\n') row++;
  return row < end ? row_from(row + 1, end) : 0;
}

/* Where a column ends: at the tab after it, or at the end of the row. */
static const char *column_end(const char *at, const char *end) {
  while (at < end && *at != '\t') at++;
  return at;
}

static bool same(const char *at, const char *end, const char *word) {
  size_t length = strlen(word);
  return (size_t)(end - at) == length && memcmp(at, word, length) == 0;
}

/* A number of at most five digits, or no: `value` is left alone then. */
static bool number(const char *at, const char *end, uint16_t *value) {
  uint32_t read = 0;
  if (at == end || end - at > 5) return false;
  for (; at < end; at++) {
    if (*at < '0' || *at > '9') return false;
    read = read * 10 + (uint32_t)(*at - '0');
  }
  if (read > 0xFFFF) return false;
  *value = (uint16_t)read;
  return true;
}

bool lg_puzzle_open(lg_puzzle *puzzle, const char *row, const char *end) {
  static const char *const kinds[] = {"mate", "material", "defense"};
  const char *column[7];
  const char *stop[7];
  const char *file_end = end;
  const char *at = row;
  uint16_t value;
  uint8_t i;
  for (end = row; end < file_end && *end != '\n'; end++) {}
  for (i = 0; i < 7; i++) {
    column[i] = at;
    stop[i] = column_end(at, end);
    if (i == 6) break;
    if (stop[i] == end) return false;
    at = stop[i] + 1;
  }
  if (stop[6] != end || stop[0] - column[0] != LG_PUZZLE_ID) return false;
  puzzle->id = column[0];
  for (i = 0; i < 3 && !same(column[1], stop[1], kinds[i]); i++) {}
  if (i == 3) return false;
  puzzle->kind = i;
  if (!number(column[2], stop[2], &value) || !value || value > 3) return false;
  puzzle->moves = (uint8_t)value;
  if (!number(column[3], stop[3], &puzzle->rating)) return false;
  puzzle->source = column[4];
  puzzle->source_length = same(column[4], stop[4], "-") ? 0 : (uint8_t)(stop[4] - column[4]);
  if (stop[4] - column[4] > 40 || (size_t)(stop[5] - column[5]) >= sizeof text) return false;
  memcpy(text, column[5], (size_t)(stop[5] - column[5]));
  text[stop[5] - column[5]] = 0;
  if (!lg_parse_fen(&puzzle->start, text) || puzzle->start.phase != LG_PLAY) return false;
  puzzle->answers = column[6];
  puzzle->end = end;
  return column[6] < end;
}

/* Where a move of the answers ends: at what comes after a move there. */
static const char *move_end(const char *at, const char *end) {
  while (at < end && *at != ' ' && *at != ':' && *at != '(' && *at != ')') at++;
  return at;
}

static bool read_move(const char *at, const char *stop, lg_move *move) {
  char word[LG_MOVE_TEXT_MAX];
  if (at == stop || (size_t)(stop - at) >= sizeof word) return false;
  memcpy(word, at, (size_t)(stop - at));
  word[stop - at] = 0;
  return lg_parse_move(move, word);
}

/* From the bracket that opens the answers after a reply to just past the one that closes them. */
static const char *past_answers(const char *at, const char *end) {
  uint8_t open = 0;
  for (; at < end; at++) {
    if (*at == '(') open++;
    if (*at == ')' && !--open) return at + 1;
  }
  return end;
}

uint8_t lg_puzzle_answer(lg_puzzle *puzzle, const lg_move *move, lg_move *reply) {
  const char *at = puzzle->answers;
  const char *end = puzzle->end;
  const char *stop;
  lg_move right;
  while (at < end && *at != ')') {
    stop = move_end(at, end);
    if (!read_move(at, stop, &right)) return LG_ANSWER_WRONG;
    at = stop;
    if (at == end || *at != ':') {
      if (right.kind == move->kind && right.from == move->from && right.to == move->to && right.detail == move->detail) return LG_ANSWER_SOLVED;
    } else {
      stop = move_end(at + 1, end);
      if (right.kind == move->kind && right.from == move->from && right.to == move->to && right.detail == move->detail) {
        if (stop == end || *stop != '(' || !read_move(at + 1, stop, reply)) return LG_ANSWER_WRONG;
        puzzle->answers = stop + 1;
        return LG_ANSWER_RIGHT;
      }
      at = past_answers(stop, end);
    }
    if (at < end && *at == ' ') at++;
  }
  return LG_ANSWER_WRONG;
}

bool lg_puzzle_solution(const lg_puzzle *puzzle, lg_move *move) { return read_move(puzzle->answers, move_end(puzzle->answers, puzzle->end), move); }

#endif
