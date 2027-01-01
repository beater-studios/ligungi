/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_lesson.h"

#ifndef LG_NO_TEXT

#include <string.h>

#define OTHER(color) ((uint8_t)((color) ^ 1))

/* A position of a row, copied out to be read as text ended by a 0. */
static char text[LG_FEN_MAX];

static bool read_position(lg_position *position, const char *at, const char *stop) {
  if ((size_t)(stop - at) >= sizeof text) return false;
  memcpy(text, at, (size_t)(stop - at));
  text[stop - at] = 0;
  return lg_parse_fen(position, text);
}

/* A goal is written `name` or `name:what`, and a practice goal `name:moves`. */
static const char *name_end(const char *at, const char *stop) {
  while (at < stop && *at != ':') at++;
  return at;
}

/* The squares of a goal, separated by commas, each with `=height` after it when `tall`. */
static bool read_squares(lg_exercise *exercise, const char *at, const char *stop, bool tall) {
  const char *item;
  uint16_t height;
  exercise->square_count = 0;
  while (at < stop) {
    for (item = at; at < stop && *at != ','; at++) {}
    if (exercise->square_count == LG_GOAL_SQUARES || at - item < 2) return false;
    exercise->squares[exercise->square_count] = lg_text_square(item, item + 2);
    if (exercise->squares[exercise->square_count] == LG_NO_SQUARE) return false;
    height = 0;
    if (tall ? (at - item < 4 || item[2] != '=' || !lg_text_number(item + 3, at, &height) || !height || height > LG_MAX_HEIGHT) : at - item != 2) return false;
    exercise->heights[exercise->square_count++] = (uint8_t)height;
    if (at < stop) at++;
  }
  return exercise->square_count > 0;
}

bool lg_exercise_open(lg_exercise *exercise, const char *row, const char *end) {
  static const char *const goals[] = {"targets", "escape", "betray", "mate", "place-marshal", "finish-draft", "build", "trap"};
  const char *column[6];
  const char *stop[6];
  const char *what;
  uint16_t value;
  uint8_t i;
  if (lg_row_columns(row, end, column, stop, 6) != 6) return false;
  if (column[0] == stop[0] || stop[0] - column[0] > 40 || column[1] == stop[1] || stop[1] - column[1] > 40) return false;
  exercise->stage = column[0];
  exercise->stage_length = (uint8_t)(stop[0] - column[0]);
  exercise->id = column[1];
  exercise->id_length = (uint8_t)(stop[1] - column[1]);
  if (!lg_text_number(column[2], stop[2], &value) || !value || value > 99) return false;
  exercise->par = (uint8_t)value;
  what = name_end(column[3], stop[3]);
  for (i = 0; i < 8 && !lg_text_is(column[3], what, goals[i]); i++) {}
  if (i == 8) return false;
  exercise->goal = i;
  exercise->moves = 0;
  exercise->square_count = 0;
  if (what < stop[3]) what++;
  if (i == LG_GOAL_TARGETS || i == LG_GOAL_BETRAY || i == LG_GOAL_BUILD) {
    if (!read_squares(exercise, what, stop[3], i == LG_GOAL_BUILD) || (i == LG_GOAL_BETRAY && exercise->square_count != 1)) return false;
  } else if (i == LG_GOAL_MATE) {
    if (!lg_text_number(what, stop[3], &value) || !value || value > 9) return false;
    exercise->moves = (uint8_t)value;
  } else if (what != stop[3]) {
    return false;
  }
  if (!read_position(&exercise->start, column[4], stop[4])) return false;
  exercise->answers.at = column[5];
  exercise->answers.end = stop[5];
  /* Only a mate has answers, and it has some. */
  return (i == LG_GOAL_MATE) != lg_text_is(column[5], stop[5], "-") && column[5] < stop[5];
}

void lg_lesson_start(lg_lesson *lesson, const lg_exercise *exercise) {
  memcpy(&lesson->position, &exercise->start, sizeof lesson->position);
  lesson->player = exercise->start.turn;
  lesson->collected = 0;
  lesson->moves = 0;
  lesson->mistakes = 0;
  lesson->checked = false;
  lesson->answers = exercise->answers;
}

bool lg_lesson_offers_done(const lg_exercise *exercise) { return exercise->goal == LG_GOAL_FINISH_DRAFT; }

uint8_t lg_lesson_targets(const lg_lesson *lesson, const lg_exercise *exercise, uint8_t *squares) {
  const lg_position *position = &lesson->position;
  uint8_t count = 0;
  uint8_t square;
  uint8_t i;
  bool left;
  if (exercise->goal != LG_GOAL_TARGETS && exercise->goal != LG_GOAL_BUILD) return 0;
  for (i = 0; i < exercise->square_count; i++) {
    square = exercise->squares[i];
    if (exercise->goal == LG_GOAL_TARGETS) left = !(lesson->collected & (1 << i));
    else left = position->height[square] < exercise->heights[i] || LG_COLOR_OF(position->board[square][position->height[square] - 1]) != lesson->player;
    if (left) squares[count++] = square;
  }
  return count;
}

static lg_position scratch;

/* Whether a trap ended its draft with the opponent still able to move: 1 or 0, and below 0 while the draft goes on. */
static int8_t trap_missed(const lg_lesson *lesson, const lg_exercise *exercise) {
  if (exercise->goal != LG_GOAL_TRAP || lesson->position.phase != LG_PLAY) return -1;
  memcpy(&scratch, &lesson->position, sizeof scratch);
  scratch.turn = OTHER(lesson->player);
  return lg_has_move(&scratch) ? 1 : 0;
}

static bool is_done(const lg_lesson *lesson, const lg_exercise *exercise) {
  const lg_position *position = &lesson->position;
  uint8_t squares[LG_GOAL_SQUARES];
  uint8_t square;
  uint8_t level;
  switch (exercise->goal) {
    case LG_GOAL_TARGETS:
    case LG_GOAL_BUILD:
      return lg_lesson_targets(lesson, exercise, squares) == 0;
    case LG_GOAL_ESCAPE:
      return lesson->moves > 0;
    case LG_GOAL_BETRAY:
      square = exercise->squares[0];
      if (position->height[square] < 2 || position->board[square][position->height[square] - 1] != LG_PIECE(LG_TACTICIAN, lesson->player)) return false;
      for (level = 0; level < position->height[square]; level++) {
        if (LG_COLOR_OF(position->board[square][level]) != lesson->player) return false;
      }
      return true;
    case LG_GOAL_PLACE_MARSHAL:
      return position->marshal[lesson->player] != LG_NO_SQUARE;
    case LG_GOAL_FINISH_DRAFT:
      return position->phase == LG_PLAY;
    case LG_GOAL_TRAP:
      return trap_missed(lesson, exercise) == 0;
    default:
      return false;
  }
}

/* A move where the opponent does not answer: the turn comes straight back. */
static void step(lg_lesson *lesson, const lg_exercise *exercise, const lg_move *move) {
  uint8_t i;
  lg_apply(&lesson->position, move);
  lesson->position.turn = lesson->player;
  if (exercise->goal == LG_GOAL_TARGETS && move->kind != LG_DONE) {
    for (i = 0; i < exercise->square_count; i++) {
      if (exercise->squares[i] == move->to) lesson->collected |= (uint8_t)(1 << i);
    }
  }
  if (lesson->moves < 0xFF) lesson->moves++;
}

/*
 * Whether no move can reach the goal any more. The site looks through at most 100 positions, closest to the goal
 * first, and takes the exercise as still possible when that is not enough. Whatever the order, that says stuck
 * exactly when fewer than 100 positions can be reached and none of them is the goal, which is what is counted here.
 * A position reached is kept as the move that led to it from another, and known again by two sums of it.
 */
#define REACHED_MAX 99
#define FOUND_MAX 170

static struct {
  uint8_t from;
  lg_move move;
} reached[REACHED_MAX];
static uint32_t sums[REACHED_MAX][2];
static uint8_t path[REACHED_MAX];
static lg_move found[FOUND_MAX];
static lg_lesson at_state;
static lg_lesson after_state;

static void sum_of(const lg_lesson *lesson, uint32_t *sum) {
  const uint8_t *bytes = &lesson->position.board[0][0];
  uint16_t i;
  uint32_t a = 2166136261u;
  uint32_t b = 0x9747B28Cu;
  for (i = 0; i < sizeof lesson->position.board; i++) {
    a = (a ^ bytes[i]) * 16777619u;
    b = (b + bytes[i]) * 0x01000193u ^ (b >> 15);
  }
  bytes = &lesson->position.hands[0][0];
  for (i = 0; i < sizeof lesson->position.hands; i++) {
    a = (a ^ bytes[i]) * 16777619u;
    b = (b + bytes[i]) * 0x01000193u ^ (b >> 15);
  }
  a = (a ^ lesson->collected) * 16777619u;
  b = (b + lesson->collected) * 0x01000193u ^ (b >> 15);
  sum[0] = a;
  sum[1] = b;
}

/* The position a reached one stands for, by playing the moves that led to it again. */
static void rebuild(const lg_lesson *root, const lg_exercise *exercise, uint8_t index) {
  uint8_t length = 0;
  memcpy(&at_state, root, sizeof at_state);
  for (; index; index = reached[index].from) path[length++] = index;
  while (length) step(&at_state, exercise, &reached[path[--length]].move);
}

static bool stuck(const lg_lesson *lesson, const lg_exercise *exercise) {
  const lg_position *position = &lesson->position;
  uint32_t sum[2];
  uint16_t moves;
  uint16_t i;
  uint8_t count = 1;
  uint8_t missing = 0;
  uint8_t in_hand = 0;
  uint8_t enemies[LG_ROLES];
  uint8_t at;
  uint8_t known;
  uint8_t square;
  uint8_t piece;
  uint8_t part;
  if (exercise->goal == LG_GOAL_BETRAY) {
    /* The enemy pieces never move and the hand never grows: each one there needs its match in hand from the start. */
    square = exercise->squares[0];
    memset(enemies, 0, sizeof enemies);
    for (i = 0; i < position->height[square]; i++) {
      piece = position->board[square][i];
      if (LG_COLOR_OF(piece) == lesson->player) continue;
      missing++;
      if (++enemies[LG_ROLE_OF(piece)] > position->hands[lesson->player][LG_ROLE_OF(piece)]) return true;
    }
    return missing == 0;
  }
  if (exercise->goal == LG_GOAL_BUILD && position->phase == LG_DRAFT) {
    /* Nothing moves in the draft: every level still missing takes a piece from the hand. */
    for (i = 0; i < exercise->square_count; i++) {
      if (position->height[exercise->squares[i]] < exercise->heights[i]) missing = (uint8_t)(missing + exercise->heights[i] - position->height[exercise->squares[i]]);
    }
    for (i = 0; i < LG_ROLES; i++) in_hand = (uint8_t)(in_hand + position->hands[lesson->player][i]);
    return missing > in_hand;
  }
  if (exercise->goal != LG_GOAL_TARGETS && exercise->goal != LG_GOAL_BUILD) return false;
  sum_of(lesson, sums[0]);
  for (at = 0; at < count; at++) {
    rebuild(lesson, exercise, at);
    /* The moves of each tower of the player, then the placements of each role in hand: every move but declaring done. */
    for (part = 0; part < LG_SQUARES + LG_ROLES; part++) {
      if (part < LG_SQUARES) {
        if (!at_state.position.height[part] || LG_COLOR_OF(at_state.position.board[part][at_state.position.height[part] - 1]) != lesson->player) continue;
        moves = lg_moves_from(&at_state.position, part, found, FOUND_MAX);
      } else {
        if (!at_state.position.hands[lesson->player][part - LG_SQUARES]) continue;
        moves = lg_drops(&at_state.position, (uint8_t)(part - LG_SQUARES), found, FOUND_MAX);
      }
      /* More moves than there is room for: the exercise is taken as still possible. */
      if (moves > FOUND_MAX) return false;
      for (i = 0; i < moves; i++) {
        memcpy(&after_state, &at_state, sizeof after_state);
        step(&after_state, exercise, &found[i]);
        if (is_done(&after_state, exercise)) return false;
        sum_of(&after_state, sum);
        for (known = 0; known < count && (sums[known][0] != sum[0] || sums[known][1] != sum[1]); known++) {}
        if (known < count) continue;
        if (count == REACHED_MAX) return false;
        reached[count].from = at;
        reached[count].move = found[i];
        sums[count][0] = sum[0];
        sums[count][1] = sum[1];
        count++;
      }
    }
  }
  return true;
}

uint8_t lg_lesson_play(lg_lesson *lesson, const lg_exercise *exercise, const lg_move *move, lg_move *reply) {
  uint8_t verdict;
  if (exercise->goal == LG_GOAL_MATE) {
    verdict = lg_answers_judge(&lesson->answers, move, reply);
    if (verdict == LG_ANSWER_WRONG) {
      memcpy(&scratch, &lesson->position, sizeof scratch);
      lg_apply(&scratch, move);
      lesson->checked = lg_marshal_attacked(&scratch, OTHER(lesson->player));
      if (lesson->mistakes < 0xFF) lesson->mistakes++;
      return LG_LESSON_WRONG;
    }
    lg_apply(&lesson->position, move);
    if (lesson->moves < 0xFF) lesson->moves++;
    if (verdict == LG_ANSWER_SOLVED) return LG_LESSON_DONE;
    lg_apply(&lesson->position, reply);
    return LG_LESSON_REPLY;
  }
  step(lesson, exercise, move);
  if (is_done(lesson, exercise)) return LG_LESSON_DONE;
  if (trap_missed(lesson, exercise) == 1) return LG_LESSON_MISSED;
  return stuck(lesson, exercise) ? LG_LESSON_STUCK : LG_LESSON_PLAY;
}

uint8_t lg_lesson_stars(const lg_lesson *lesson, const lg_exercise *exercise) {
  if (exercise->goal == LG_GOAL_MATE) return lesson->mistakes >= LG_STARS_MAX - 1 ? 1 : (uint8_t)(LG_STARS_MAX - lesson->mistakes);
  if (lesson->moves <= exercise->par) return 3;
  return lesson->moves - exercise->par <= 2 ? 2 : 1;
}

bool lg_practice_open(lg_practice *practice, const char *row, const char *end) {
  static const char *const goals[] = {"mate", "win", "survive"};
  const char *column[4];
  const char *stop[4];
  const char *what;
  uint16_t value;
  uint8_t i;
  if (lg_row_columns(row, end, column, stop, 4) != 4) return false;
  if (column[0] == stop[0] || stop[0] - column[0] > 40 || column[1] == stop[1] || stop[1] - column[1] > 40) return false;
  practice->section = column[0];
  practice->section_length = (uint8_t)(stop[0] - column[0]);
  practice->id = column[1];
  practice->id_length = (uint8_t)(stop[1] - column[1]);
  what = name_end(column[2], stop[2]);
  for (i = 0; i < 3 && !lg_text_is(column[2], what, goals[i]); i++) {}
  if (i == 3 || what == stop[2] || !lg_text_number(what + 1, stop[2], &value) || !value || value > 0xFF) return false;
  practice->goal = i;
  practice->moves = (uint8_t)value;
  return read_position(&practice->start, column[3], stop[3]) && practice->start.phase == LG_PLAY;
}

uint8_t lg_practice_result(const lg_practice *practice, const lg_game *game, uint16_t player_moves, uint8_t player) {
  if (game->outcome == LG_MATE || game->outcome == LG_CAPTURE) return game->winner == player ? LG_PRACTICE_WON : LG_PRACTICE_FAILED;
  if (game->outcome != LG_ONGOING) return practice->goal == LG_PRACTICE_SURVIVE ? LG_PRACTICE_WON : LG_PRACTICE_FAILED;
  if (player_moves >= practice->moves) return practice->goal == LG_PRACTICE_SURVIVE ? LG_PRACTICE_WON : LG_PRACTICE_FAILED;
  return LG_PRACTICE_PLAYING;
}

#endif
