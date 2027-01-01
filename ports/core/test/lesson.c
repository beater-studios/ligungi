/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks the lessons and the practice positions as a port reads and judges them, against what the site says:
 *
 *   lesson <ports/content folder>
 *
 * Every row of lessons.tsv and practice.tsv is read. Every play of lesson-plays.tsv, which the site itself judged
 * move by move, is played again: each move is legal by these rules and gets the site's verdict, with the same squares
 * still starred and the same stars. In the mates every legal move of every position the player can reach is judged: a
 * right one leads to mate in the moves the exercise has, and the last one leaves the opponent no move. The texts are
 * found by their keys, and the position of a lesson is handled as a player handles it.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../ligungi_lesson.h"
#include "../ligungi_play.h"

#define MOVES_MAX 1024
#define DEPTH_MAX 4

static lg_move moves[DEPTH_MAX][MOVES_MAX];
static lg_play play;
static unsigned long failures;

static void fail(const char *what, const char *name, unsigned length) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s: %.*s\n", what, (int)length, name);
}

/* Exactly the file's bytes, with nothing after them: reading past the end is a fault the sanitizers tell. */
static char *read_file(const char *folder, const char *name, const char **end) {
  char path[1024];
  FILE *file;
  char *text;
  long size;
  snprintf(path, sizeof path, "%s/%s", folder, name);
  file = fopen(path, "rb");
  if (!file || fseek(file, 0, SEEK_END) != 0 || (size = ftell(file)) <= 0 || fseek(file, 0, SEEK_SET) != 0) {
    fprintf(stderr, "cannot read %s\n", path);
    exit(2);
  }
  text = malloc((size_t)size);
  if (!text || fread(text, 1, (size_t)size, file) != (size_t)size) {
    fprintf(stderr, "cannot read %s\n", path);
    exit(2);
  }
  fclose(file);
  *end = text + size;
  return text;
}

static char *lessons;
static const char *lessons_end;

static bool exercise_of(lg_exercise *exercise, const char *id, size_t length) {
  const char *row;
  for (row = lg_rows_first(lessons, lessons_end); row; row = lg_rows_next(row, lessons_end)) {
    if (lg_exercise_open(exercise, row, lessons_end) && exercise->id_length == length && memcmp(exercise->id, id, length) == 0) return true;
  }
  return false;
}

static char *write_square(char *out, uint8_t square) {
  *out++ = (char)('a' + lg_file_of[square]);
  *out++ = (char)('1' + lg_rank_of[square]);
  return out;
}

/* What came of a move as the site's file writes it: the state, then the squares still starred. */
static void write_verdict(char *out, uint8_t verdict, const lg_lesson *lesson, const lg_exercise *exercise) {
  static const char *const states[] = {"play", "done=", "stuck", "missed", "reply", "wrong"};
  uint8_t squares[LG_GOAL_SQUARES];
  uint8_t count = lg_lesson_targets(lesson, exercise, squares);
  uint8_t i;
  memcpy(out, states[verdict], strlen(states[verdict]));
  out += strlen(states[verdict]);
  if (verdict == LG_LESSON_DONE) *out++ = (char)('0' + lg_lesson_stars(lesson, exercise));
  for (i = 0; i < count; i++) {
    *out++ = i ? ',' : '/';
    out = write_square(out, squares[i]);
  }
  *out = 0;
}

static const char *word_end(const char *at, const char *stop) {
  while (at < stop && *at != ' ') at++;
  return at;
}

static unsigned long plays_checked;
static unsigned long moves_checked;

static void check_play(const char *row, const char *end) {
  const char *column[3];
  const char *stop[3];
  const char *move_at;
  const char *move_stop;
  const char *said_at;
  const char *said_stop;
  lg_exercise exercise;
  lg_lesson lesson;
  lg_move move;
  lg_move reply;
  char text[64];
  uint8_t verdict = LG_LESSON_PLAY;
  if (lg_row_columns(row, end, column, stop, 3) != 3 || !exercise_of(&exercise, column[0], (size_t)(stop[0] - column[0]))) {
    fail("a play is of no exercise", row, 24);
    return;
  }
  plays_checked++;
  lg_lesson_start(&lesson, &exercise);
  move_at = column[1];
  said_at = column[2];
  while (move_at < stop[1]) {
    move_stop = word_end(move_at, stop[1]);
    said_stop = word_end(said_at, stop[2]);
    if (verdict != LG_LESSON_PLAY || (size_t)(move_stop - move_at) >= LG_MOVE_TEXT_MAX) {
      fail("a play goes on after its end", exercise.id, exercise.id_length);
      return;
    }
    memcpy(text, move_at, (size_t)(move_stop - move_at));
    text[move_stop - move_at] = 0;
    if (!lg_parse_move(&move, text) || !lg_is_legal(&lesson.position, &move) || (move.kind == LG_DONE && !lg_lesson_offers_done(&exercise))) {
      fail("a move of a play is not legal here", exercise.id, exercise.id_length);
      return;
    }
    verdict = lg_lesson_play(&lesson, &exercise, &move, &reply);
    moves_checked++;
    write_verdict(text, verdict, &lesson, &exercise);
    if ((size_t)(said_stop - said_at) != strlen(text) || memcmp(said_at, text, strlen(text)) != 0) {
      if (failures < 20) fprintf(stderr, "  the site says %.*s and this says %s\n", (int)(said_stop - said_at), said_at, text);
      fail("a move of a play is not judged as the site judges it", exercise.id, exercise.id_length);
      return;
    }
    move_at = move_stop < stop[1] ? move_stop + 1 : move_stop;
    said_at = said_stop < stop[2] ? said_stop + 1 : said_stop;
  }
  if (said_at < stop[2]) fail("a play has more verdicts than moves", exercise.id, exercise.id_length);
}

static unsigned long mate_moves;

/* Every legal move where the player of a mate is, and on down every right one. */
static void check_mate_from(const lg_exercise *exercise, const lg_lesson *at, uint8_t depth) {
  lg_lesson after;
  lg_position next;
  lg_move reply;
  uint16_t count = lg_moves(&at->position, moves[depth], MOVES_MAX);
  unsigned right = 0;
  uint16_t i;
  uint8_t verdict;
  if (depth + 1 >= DEPTH_MAX || count > MOVES_MAX) {
    fail("a mate goes deeper or wider than this check holds", exercise->id, exercise->id_length);
    return;
  }
  for (i = 0; i < count; i++) {
    memcpy(&after, at, sizeof after);
    memcpy(&next, &at->position, sizeof next);
    lg_apply(&next, &moves[depth][i]);
    verdict = lg_lesson_play(&after, exercise, &moves[depth][i], &reply);
    mate_moves++;
    if (verdict == LG_LESSON_WRONG) {
      if (memcmp(&after.position, &at->position, sizeof after.position) != 0 || after.mistakes != at->mistakes + 1 || after.moves != at->moves) {
        fail("a wrong move of a mate was played, or not counted", exercise->id, exercise->id_length);
      }
      if (after.checked != lg_marshal_attacked(&next, (uint8_t)(at->player ^ 1))) fail("a wrong move of a mate is not told as the check it is", exercise->id, exercise->id_length);
      /* A move that leaves the opponent none wins at once, so it is never wrong. */
      if (!lg_has_move(&next)) fail("a move that mates is judged wrong", exercise->id, exercise->id_length);
      continue;
    }
    right++;
    if (verdict == LG_LESSON_DONE) {
      if (lg_has_move(&next) || after.moves > exercise->moves || memcmp(&after.position, &next, sizeof next) != 0) fail("a mate ends with a move left to the opponent, or late", exercise->id, exercise->id_length);
      continue;
    }
    if (verdict != LG_LESSON_REPLY || !lg_is_legal(&next, &reply) || after.moves >= exercise->moves) {
      fail("the defense of a mate is not a legal move, or comes after the last move", exercise->id, exercise->id_length);
      continue;
    }
    lg_apply(&next, &reply);
    if (memcmp(&after.position, &next, sizeof next) != 0 || after.position.turn != at->player) fail("the defense of a mate was not played", exercise->id, exercise->id_length);
    check_mate_from(exercise, &after, (uint8_t)(depth + 1));
  }
  if (!right) fail("no move is right somewhere in a mate", exercise->id, exercise->id_length);
}

/* The first right move of each step mates in the moves the exercise says, and each wrong move before it costs a star. */
static void check_mate_stars(const lg_exercise *exercise) {
  lg_lesson lesson;
  lg_answers answers;
  lg_move move;
  lg_move reply;
  uint16_t count;
  uint16_t i;
  uint8_t wrong;
  uint8_t verdict;
  for (wrong = 0; wrong < 4; wrong++) {
    lg_lesson_start(&lesson, exercise);
    count = lg_moves(&lesson.position, moves[0], MOVES_MAX);
    /* Wrong moves first, as many as asked: they are not played, so the exercise stays at its start. */
    for (i = 0; i < count && i < MOVES_MAX && lesson.mistakes < wrong; i++) {
      answers = lesson.answers;
      if (lg_answers_judge(&answers, &moves[0][i], &reply) == LG_ANSWER_WRONG) lg_lesson_play(&lesson, exercise, &moves[0][i], &reply);
    }
    if (lesson.mistakes != wrong) {
      fail("a mate has too few wrong moves for this check", exercise->id, exercise->id_length);
      return;
    }
    verdict = LG_LESSON_REPLY;
    while (verdict == LG_LESSON_REPLY && lg_answers_first(&lesson.answers, &move)) verdict = lg_lesson_play(&lesson, exercise, &move, &reply);
    if (verdict != LG_LESSON_DONE || lesson.moves != exercise->moves) fail("the first right moves of a mate do not mate in its moves", exercise->id, exercise->id_length);
    if (lg_lesson_stars(&lesson, exercise) != (wrong >= 2 ? 1 : 3 - wrong)) fail("the stars of a mate are not three less its wrong moves", exercise->id, exercise->id_length);
  }
}

/* A lesson's position handled as a player handles it: nothing ends it, and the turn comes back after a move. */
static void check_study(const lg_exercise *exercise) {
  lg_lesson lesson;
  lg_move reply;
  uint8_t square;
  uint8_t to;
  uint8_t changed;
  lg_lesson_start(&lesson, exercise);
  lg_play_study(&play, &lesson.position);
  if (play.game.outcome != LG_ONGOING || !lg_play_person_to_move(&play) || lg_play_can_take_back(&play)) fail("a lesson's position is taken for a game that is over", exercise->id, exercise->id_length);
  for (square = 0; square < LG_SQUARES; square++) {
    if (!play.game.position.height[square]) continue;
    if (lg_play_pick_square(&play, square) != LG_PLAY_PICKED) continue;
    for (to = 0; to < LG_SQUARES && !play.marks[to]; to++) {}
    if (to == LG_SQUARES) continue;
    changed = lg_play_pick_square(&play, to);
    if (changed == LG_PLAY_CHOICE) changed = lg_play_choose(&play, 0) ? LG_PLAY_MOVED : LG_PLAY_NOTHING;
    if (changed != LG_PLAY_MOVED || !play.moved || play.recorded) {
      fail("a piece of a lesson is not moved by picking", exercise->id, exercise->id_length);
      return;
    }
    if (exercise->goal == LG_GOAL_MATE) return;
    lg_lesson_play(&lesson, exercise, &play.last, &reply);
    lg_play_set(&play, &lesson.position);
    if (play.game.position.turn != lesson.player || !play.moved || play.pick != LG_PICK_NONE || play.game.outcome != LG_ONGOING) fail("the turn does not come back after a move of a lesson", exercise->id, exercise->id_length);
    return;
  }
}

static void check_practice(const char *text, const char *end) {
  lg_practice practice;
  lg_game game;
  const char *row;
  unsigned by_goal[3] = {0, 0, 0};
  unsigned count = 0;
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) {
    if (!lg_practice_open(&practice, row, end)) {
      fail("a practice position is not read", row, 24);
      continue;
    }
    count++;
    by_goal[practice.goal]++;
    lg_game_start(&game, &practice.start);
    if (game.outcome != LG_ONGOING) fail("a practice position is over before it starts", practice.id, practice.id_length);
    if (lg_practice_result(&practice, &game, 0, practice.start.turn) != LG_PRACTICE_PLAYING) fail("a practice position is not being played at its start", practice.id, practice.id_length);
    if (lg_practice_result(&practice, &game, (uint16_t)(practice.moves - 1), practice.start.turn) != LG_PRACTICE_PLAYING) fail("a practice position ends a move early", practice.id, practice.id_length);
    /* Out of moves: holding on is what a defense asks, and anything else is not done. */
    if (lg_practice_result(&practice, &game, practice.moves, practice.start.turn) != (practice.goal == LG_PRACTICE_SURVIVE ? LG_PRACTICE_WON : LG_PRACTICE_FAILED)) {
      fail("a practice position out of moves is not told as the site tells it", practice.id, practice.id_length);
    }
    game.outcome = LG_MATE;
    game.winner = practice.start.turn;
    if (lg_practice_result(&practice, &game, 1, practice.start.turn) != LG_PRACTICE_WON) fail("a mate does not win a practice position", practice.id, practice.id_length);
    game.winner = (uint8_t)(practice.start.turn ^ 1);
    if (lg_practice_result(&practice, &game, 1, practice.start.turn) != LG_PRACTICE_FAILED) fail("being mated does not fail a practice position", practice.id, practice.id_length);
    game.outcome = LG_REPETITION;
    if (lg_practice_result(&practice, &game, 1, practice.start.turn) != (practice.goal == LG_PRACTICE_SURVIVE ? LG_PRACTICE_WON : LG_PRACTICE_FAILED)) {
      fail("a draw is not told as the site tells it", practice.id, practice.id_length);
    }
  }
  if (!by_goal[0] || !by_goal[1] || !by_goal[2]) fail("the practice positions lack a kind of goal", "", 0);
  printf("%u practice positions\n", count);
}

/* Every text is found by its key, a key that is not there is not, and every exercise has what it says. */
static void check_texts(const char *text, const char *end) {
  const char *column[5];
  const char *stop[5];
  const char *row;
  const char *found;
  lg_exercise exercise;
  char key[96];
  unsigned count = 0;
  size_t length;
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) {
    if (lg_row_columns(row, end, column, stop, 5) != 4 || (length = (size_t)(stop[0] - column[0])) + 2 > sizeof key) {
      fail("a text is not a key and three languages", row, 40);
      continue;
    }
    count++;
    memcpy(key, column[0], length);
    key[length] = 0;
    if (lg_rows_find(text, end, key) != row) fail("a text is not found by its key", key, (unsigned)length);
    key[length] = '!';
    key[length + 1] = 0;
    if (lg_rows_find(text, end, key)) fail("a key that is not there is found", key, (unsigned)length + 1);
    key[length - 1] = 0;
    found = lg_rows_find(text, end, key);
    if (found && lg_row_columns(found, end, column, stop, 1) && (size_t)(stop[0] - column[0]) != length - 1) fail("the start of a key is found as the key", key, (unsigned)length - 1);
  }
  if (lg_rows_find(text, end, "") || lg_rows_find(text, end, "a") || lg_rows_find(text, end, "zzz")) fail("a key before or after every text is found", "", 0);
  for (row = lg_rows_first(lessons, lessons_end); row; row = lg_rows_next(row, lessons_end)) {
    if (!lg_exercise_open(&exercise, row, lessons_end)) continue;
    snprintf(key, sizeof key, "lessons.exercises.%.*s.instruction", exercise.id_length, exercise.id);
    if (!lg_rows_find(text, end, key)) fail("an exercise has no instruction", exercise.id, exercise.id_length);
    snprintf(key, sizeof key, "lessons.exercises.%.*s.hint", exercise.id_length, exercise.id);
    if (!lg_rows_find(text, end, key)) fail("an exercise has no hint", exercise.id, exercise.id_length);
    snprintf(key, sizeof key, "lessons.stages.%.*s.title", exercise.stage_length, exercise.stage);
    if (!lg_rows_find(text, end, key)) fail("a stage has no title", exercise.stage, exercise.stage_length);
  }
  printf("%u texts\n", count);
}

int main(int argc, char **argv) {
  static const char *const goals[] = {"targets", "escapes", "betrayals", "mates", "Marshals to place", "drafts to finish", "builds", "traps"};
  unsigned by_goal[8] = {0, 0, 0, 0, 0, 0, 0, 0};
  lg_exercise exercise;
  lg_lesson lesson;
  const char *row;
  const char *end;
  const char *cut;
  char *text;
  unsigned i;
  if (argc != 2) {
    fprintf(stderr, "usage: %s <ports/content folder>\n", argv[0]);
    return 2;
  }
  lessons = read_file(argv[1], "lessons.tsv", &lessons_end);
  for (row = lg_rows_first(lessons, lessons_end); row; row = lg_rows_next(row, lessons_end)) {
    if (!lg_exercise_open(&exercise, row, lessons_end)) {
      fail("an exercise is not read", row, 40);
      continue;
    }
    by_goal[exercise.goal]++;
    check_study(&exercise);
    if (exercise.goal != LG_GOAL_MATE) continue;
    lg_lesson_start(&lesson, &exercise);
    check_mate_from(&exercise, &lesson, 0);
    check_mate_stars(&exercise);
  }
  for (i = 0; i < 8; i++) {
    if (!by_goal[i]) fail("the lessons lack a kind of goal", goals[i], (unsigned)strlen(goals[i]));
    printf("%s%u %s", i ? ", " : "", by_goal[i], goals[i]);
  }
  printf(": %lu moves judged in the mates\n", mate_moves);
  /* A row cut anywhere is refused or read, never read past its end. */
  row = lg_rows_first(lessons, lessons_end);
  for (cut = row; cut < lessons_end && cut - row < 200; cut++) lg_exercise_open(&exercise, row, cut);

  text = read_file(argv[1], "lesson-plays.tsv", &end);
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) check_play(row, end);
  printf("%lu plays the site judged, %lu moves\n", plays_checked, moves_checked);
  free(text);

  text = read_file(argv[1], "practice.tsv", &end);
  check_practice(text, end);
  row = lg_rows_first(text, end);
  for (cut = row; cut < end && cut - row < 200; cut++) {
    lg_practice practice;
    lg_practice_open(&practice, row, cut);
  }
  free(text);

  text = read_file(argv[1], "texts.tsv", &end);
  check_texts(text, end);
  free(text);
  free(lessons);
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  return failures ? 1 : 0;
}
