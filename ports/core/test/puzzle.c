/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks the puzzles as a port reads and judges them, against the file the site's own judge wrote:
 *
 *   puzzle <ports/content/puzzles.tsv>
 *
 * Every row is read, and from every position a solver can reach, every legal move is judged: it is right exactly when
 * the file has it there, with the reply the file gives. The file's moves are all legal by these rules, a mate is
 * solved exactly by the moves that leave the opponent none, and the first answer of each step solves the puzzle in
 * the moves the row says.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../ligungi_puzzle.h"

#define MOVES_MAX 1024
#define DEPTH_MAX 4

static lg_move moves[DEPTH_MAX][MOVES_MAX];
static unsigned long failures;
static unsigned long judged;
static unsigned long right_moves;
static unsigned long positions;

static void fail(const char *what, const lg_puzzle *puzzle) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s: %.8s\n", what, puzzle->id);
}

/* How many moves the file has as right where the solver is, counted here by the brackets and not by the reader. */
static unsigned answers_here(const lg_puzzle *puzzle) {
  const char *at;
  unsigned count = 0;
  int depth = 0;
  bool in_move = false;
  for (at = puzzle->answers; at < puzzle->end && depth >= 0; at++) {
    if (*at == '(') depth++;
    else if (*at == ')') depth--;
    else if (depth == 0 && *at != ' ' && *at != ':' && !in_move) {
      count++;
      in_move = true;
    }
    if (depth == 0 && *at == ' ') in_move = false;
  }
  return count;
}

static void check_from(const lg_puzzle *at, const lg_position *position, uint8_t depth) {
  lg_puzzle after;
  lg_position next;
  lg_move reply;
  uint16_t count = lg_moves(position, moves[depth], MOVES_MAX);
  unsigned right = 0;
  uint16_t i;
  uint8_t verdict;
  bool mates;
  positions++;
  if (depth + 1 >= DEPTH_MAX || count > MOVES_MAX) {
    fail("a puzzle goes deeper or wider than this check holds", at);
    return;
  }
  for (i = 0; i < count; i++) {
    memcpy(&after, at, sizeof after);
    memset(&reply, 0xFF, sizeof reply);
    verdict = lg_puzzle_answer(&after, &moves[depth][i], &reply);
    judged++;
    memcpy(&next, position, sizeof next);
    lg_apply(&next, &moves[depth][i]);
    mates = !lg_has_move(&next);
    if (at->kind == LG_PUZZLE_MATE && mates != (verdict == LG_ANSWER_SOLVED)) fail("a mate is solved by a move that leaves the opponent one, or not by one that leaves none", at);
    if (at->kind != LG_PUZZLE_MATE && mates) fail("a puzzle that is no mate has a move that mates", at);
    if (verdict == LG_ANSWER_WRONG) continue;
    right++;
    right_moves++;
    if (verdict == LG_ANSWER_SOLVED) continue;
    if (!lg_is_legal(&next, &reply)) {
      fail("the reply to a right move is not legal", at);
      continue;
    }
    lg_apply(&next, &reply);
    check_from(&after, &next, (uint8_t)(depth + 1));
  }
  if (right != answers_here(at)) fail("the moves judged right are not the ones the file has", at);
  if (!right) fail("no move is right somewhere in a puzzle", at);
}

/* The first answer of each step, played to the end. */
static void check_solution(const lg_puzzle *puzzle) {
  lg_puzzle at;
  lg_position position;
  lg_move move;
  lg_move reply;
  uint8_t played = 0;
  uint8_t verdict = LG_ANSWER_RIGHT;
  memcpy(&at, puzzle, sizeof at);
  memcpy(&position, &puzzle->start, sizeof position);
  while (verdict == LG_ANSWER_RIGHT && played < 4) {
    if (!lg_puzzle_solution(&at, &move) || !lg_is_legal(&position, &move)) {
      fail("a step of the solution is not a legal move", puzzle);
      return;
    }
    verdict = lg_puzzle_answer(&at, &move, &reply);
    lg_apply(&position, &move);
    played++;
    if (verdict == LG_ANSWER_RIGHT) lg_apply(&position, &reply);
  }
  if (verdict != LG_ANSWER_SOLVED || played != puzzle->moves) fail("the solution does not solve the puzzle in the moves it says", puzzle);
}

int main(int argc, char **argv) {
  static const char *const kinds[] = {"mates", "of material", "defenses"};
  unsigned long by_kind[3] = {0, 0, 0};
  lg_puzzle puzzle;
  FILE *file;
  char *text;
  const char *row;
  const char *end;
  long size;
  if (argc != 2) {
    fprintf(stderr, "usage: %s <puzzles.tsv>\n", argv[0]);
    return 2;
  }
  file = fopen(argv[1], "rb");
  if (!file || fseek(file, 0, SEEK_END) != 0 || (size = ftell(file)) <= 0 || fseek(file, 0, SEEK_SET) != 0) {
    fprintf(stderr, "cannot read %s\n", argv[1]);
    return 2;
  }
  /* Exactly the file's bytes, with nothing after them: reading past the end is a fault the sanitizers tell. */
  text = malloc((size_t)size);
  if (!text || fread(text, 1, (size_t)size, file) != (size_t)size) {
    fprintf(stderr, "cannot read %s\n", argv[1]);
    return 2;
  }
  fclose(file);
  end = text + size;
  for (row = lg_puzzle_first(text, end); row; row = lg_puzzle_next(row, end)) {
    if (!lg_puzzle_open(&puzzle, row, end)) {
      failures++;
      if (failures <= 20) fprintf(stderr, "a row is not read: %.8s\n", row);
      continue;
    }
    by_kind[puzzle.kind]++;
    if (puzzle.kind == LG_PUZZLE_DEFENSE && puzzle.moves != 1) fail("a defense has more than one move", &puzzle);
    if (puzzle.rating < 1000 || puzzle.rating > 1700) fail("a puzzle is rated outside what the site gives", &puzzle);
    check_from(&puzzle, &puzzle.start, 0);
    check_solution(&puzzle);
  }
  /* A row cut anywhere is refused or read, never read past its end. */
  row = lg_puzzle_first(text, end);
  for (end = row; end < text + size && end - row < 400; end++) lg_puzzle_open(&puzzle, row, end);
  free(text);
  if (!by_kind[0] || !by_kind[1] || !by_kind[2]) {
    fprintf(stderr, "the file has no puzzle of some kind\n");
    failures++;
  }
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  printf("%lu %s, %lu %s, %lu %s: %lu moves judged in %lu positions, %lu of them right\n", by_kind[0], kinds[0], by_kind[1], kinds[1], by_kind[2], kinds[2], judged, positions, right_moves);
  return failures ? 1 : 0;
}
