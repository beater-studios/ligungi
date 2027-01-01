/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_content.h"

#ifndef LG_NO_TEXT

#include <string.h>

static const char *row_from(const char *at, const char *end) {
  while (at < end && (*at == '#' || *at == '\n' || *at == '\r')) {
    while (at < end && *at != '\n') at++;
    if (at < end) at++;
  }
  return at < end ? at : 0;
}

const char *lg_rows_first(const char *text, const char *end) { return row_from(text, end); }

const char *lg_row_end(const char *row, const char *end) {
  while (row < end && *row != '\n') row++;
  return row;
}

const char *lg_rows_next(const char *row, const char *end) {
  row = lg_row_end(row, end);
  return row < end ? row_from(row + 1, end) : 0;
}

uint8_t lg_row_columns(const char *row, const char *end, const char **start, const char **stop, uint8_t capacity) {
  const char *at = row;
  uint8_t count = 0;
  end = lg_row_end(row, end);
  for (;;) {
    if (count < capacity) start[count] = at;
    while (at < end && *at != '\t') at++;
    if (count < capacity) stop[count] = at;
    if (count < 0xFF) count++;
    if (at == end) return count;
    at++;
  }
}

/* The first column of a row against a key: below 0 when the row comes before the key, 0 when it is the key's. */
static int against(const char *row, const char *end, const char *key) {
  for (; row < end && *row != '\t' && *row != '\n'; row++, key++) {
    if (!*key || (unsigned char)*row > (unsigned char)*key) return 1;
    if ((unsigned char)*row < (unsigned char)*key) return -1;
  }
  return *key ? -1 : 0;
}

const char *lg_rows_find(const char *text, const char *end, const char *key) {
  const char *low = lg_rows_first(text, end);
  const char *high = end;
  const char *middle;
  const char *row;
  int order;
  if (!low) return 0;
  /* Every row between `low` and `high` may be the one, and `low` is always where a row starts. */
  while (low < high) {
    middle = low + (high - low) / 2;
    while (middle > low && middle[-1] != '\n') middle--;
    row = row_from(middle, high);
    if (!row) {
      high = middle;
      continue;
    }
    order = against(row, end, key);
    if (!order) return row;
    if (order > 0) {
      high = middle;
    } else {
      low = lg_row_end(row, high);
      if (low < high) low++;
    }
  }
  return 0;
}

bool lg_text_is(const char *at, const char *stop, const char *word) {
  size_t length = strlen(word);
  return (size_t)(stop - at) == length && memcmp(at, word, length) == 0;
}

bool lg_text_number(const char *at, const char *stop, uint16_t *value) {
  uint32_t read = 0;
  if (at == stop || stop - at > 5) return false;
  for (; at < stop; at++) {
    if (*at < '0' || *at > '9') return false;
    read = read * 10 + (uint32_t)(*at - '0');
  }
  if (read > 0xFFFF) return false;
  *value = (uint16_t)read;
  return true;
}

uint8_t lg_text_square(const char *at, const char *stop) {
  if (stop - at != 2 || at[0] < 'a' || at[0] > 'i' || at[1] < '1' || at[1] > '9') return LG_NO_SQUARE;
  return LG_SQUARE(at[0] - 'a', at[1] - '1');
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

static bool same_move(const lg_move *a, const lg_move *b) { return a->kind == b->kind && a->from == b->from && a->to == b->to && a->detail == b->detail; }

uint8_t lg_answers_judge(lg_answers *answers, const lg_move *move, lg_move *reply) {
  const char *at = answers->at;
  const char *end = answers->end;
  const char *stop;
  lg_move right;
  while (at < end && *at != ')') {
    stop = move_end(at, end);
    if (!read_move(at, stop, &right)) return LG_ANSWER_WRONG;
    at = stop;
    if (at == end || *at != ':') {
      if (same_move(&right, move)) return LG_ANSWER_SOLVED;
    } else {
      stop = move_end(at + 1, end);
      if (same_move(&right, move)) {
        if (stop == end || *stop != '(' || !read_move(at + 1, stop, reply)) return LG_ANSWER_WRONG;
        answers->at = stop + 1;
        return LG_ANSWER_RIGHT;
      }
      at = past_answers(stop, end);
    }
    if (at < end && *at == ' ') at++;
  }
  return LG_ANSWER_WRONG;
}

bool lg_answers_first(const lg_answers *answers, lg_move *move) { return read_move(answers->at, move_end(answers->at, answers->end), move); }

#endif
