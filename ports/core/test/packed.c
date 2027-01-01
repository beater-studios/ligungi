/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "packed.h"

#include <string.h>

static lg_game game;
static lg_position position;
static lg_move moves[LG_PACKED_MOVES];
static char text[LG_FEN_MAX];
static uint16_t count;
static uint16_t sum_low;
static uint16_t sum_high;

static const char *after(const char *string) { return string + strlen(string) + 1; }

static uint16_t word_at(const uint8_t *bytes) { return (uint16_t)(bytes[0] | (bytes[1] << 8)); }

/* The winner only means something when someone won. */
static bool stands(uint8_t outcome, uint8_t winner) {
  if (game.outcome != outcome) return false;
  return (outcome != LG_MATE && outcome != LG_CAPTURE) || game.winner == winner;
}

static void add_move(const lg_move *move) {
  uint16_t low = 0;
  uint16_t high = 0;
  const char *character;
  lg_write_move(move, text);
  for (character = text; *character; character++) {
    low = (uint16_t)((low << 5) - low + (uint8_t)*character);
    high = (uint16_t)((high << 8) + high + (uint8_t)*character);
  }
  sum_low = (uint16_t)(sum_low + low);
  sum_high = (uint16_t)(sum_high + high);
  count++;
}

static bool check_setup(const uint8_t *record) {
  lg_setup(&position, record[1], record[2], record[3], record[4]);
  lg_write_fen(&position, text);
  return strcmp(text, (const char *)(record + 5)) == 0;
}

static bool check_position(const uint8_t *record) {
  const char *fen = (const char *)(record + 10);
  lg_move done;
  uint16_t made;
  uint16_t i;
  uint8_t source;
  if (!lg_parse_fen(&position, fen)) return false;
  lg_write_fen(&position, text);
  if (strcmp(text, fen) != 0) return false;
  if (lg_marshal_attacked(&position, position.turn) != (record[1] != 0)) return false;
  lg_game_start(&game, &position);
  if (!stands(record[2], record[3])) return false;

  count = 0;
  sum_low = 0;
  sum_high = 0;
  for (source = 0; source < LG_ROLES + LG_SQUARES; source++) {
    made = source < LG_ROLES ? lg_drops(&position, source, moves, LG_PACKED_MOVES) : lg_moves_from(&position, (uint8_t)(source - LG_ROLES), moves, LG_PACKED_MOVES);
    if (made > LG_PACKED_MOVES) return false;
    for (i = 0; i < made; i++) add_move(&moves[i]);
  }
  if (lg_can_declare_done(&position)) {
    done.kind = LG_DONE;
    done.from = 0;
    done.to = 0;
    done.detail = 0;
    add_move(&done);
  }
  return count == word_at(record + 4) && sum_low == word_at(record + 6) && sum_high == word_at(record + 8);
}

static bool check_game(const uint8_t *record) {
  const char *start = (const char *)(record + 5);
  const char *final = after(start);
  const char *played = after(final);
  lg_move move;
  uint16_t left;
  if (!lg_parse_fen(&position, start)) return false;
  lg_game_start(&game, &position);
  for (left = word_at(record + 3); left; left--) {
    if (!lg_parse_move(&move, played) || !lg_game_play(&game, &move)) return false;
    played = after(played);
  }
  if (!stands(record[1], record[2])) return false;
  lg_write_fen(&game.position, text);
  return strcmp(text, final) == 0;
}

static bool check_notation(const uint8_t *record) {
  const char *fen = (const char *)(record + 1);
  const char *written = after(fen);
  const char *rulebook = after(written);
  lg_move move;
  if (!lg_parse_fen(&position, fen) || !lg_parse_move(&move, written)) return false;
  lg_write_move(&move, text);
  if (strcmp(text, written) != 0) return false;
  lg_write_rulebook(&position, &move, text);
  return strcmp(text, rulebook) == 0;
}

bool lg_packed_check(const uint8_t *record) {
  switch (record[0]) {
    case LG_PACKED_SETUP:
      return check_setup(record);
    case LG_PACKED_POSITION:
      return check_position(record);
    case LG_PACKED_GAME:
      return check_game(record);
    case LG_PACKED_NOTATION:
      return check_notation(record);
    default:
      return false;
  }
}
