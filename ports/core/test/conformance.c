/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks the C rules against the conformance vectors (ports/conformance/README.md) on a computer:
 *
 *   conformance <vectors folder> [set ...]
 *
 * Every row must be answered as written. On top of that, the lists made in parts (the moves of one square, the
 * placements of one role) must add up to the whole list, every move of it must be found legal on its own, and the
 * shortcuts the rules take for speed must agree with the plain way: where a Marshal is remembered to stand, whether a
 * piece reaches a square, and whether a square is attacked.
 */
#include "../ligungi.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define LINE_LENGTH 16384
#define MOVES_MAX 1024
#define COLUMNS_MAX 5
#define FAILURES_SHOWN 20

static char line[LINE_LENGTH];
static char joined[LINE_LENGTH];
static char texts[MOVES_MAX][LG_MOVE_TEXT_MAX];
static lg_game game;

static const char *file_name;
static unsigned long line_number;
static unsigned long failures;

static void fail(const char *what, const char *expected, const char *got) {
  failures++;
  if (failures > FAILURES_SHOWN) return;
  fprintf(stderr, "%s:%lu: %s\n  expected: %s\n  got:      %s\n", file_name, line_number, what, expected, got);
}

static void expect(const char *what, const char *expected, const char *got) {
  if (strcmp(expected, got) != 0) fail(what, expected, got);
}

static int split(char *text, char separator, char **out, int most) {
  int count = 0;
  out[count++] = text;
  for (; *text; text++) {
    if (*text != separator || count == most) continue;
    *text = 0;
    out[count++] = text + 1;
  }
  return count;
}

static int compare_texts(const void *a, const void *b) { return strcmp((const char *)a, (const char *)b); }

static const char *outcome_text(const lg_game *played) {
  switch (played->outcome) {
    case LG_MATE:
      return played->winner == LG_WHITE ? "mate:w" : "mate:b";
    case LG_CAPTURE:
      return played->winner == LG_WHITE ? "capture:w" : "capture:b";
    case LG_REPETITION:
      return "repetition";
    case LG_INSUFFICIENT:
      return "insufficient";
    default:
      return "-";
  }
}

/* The Marshals a position remembers must be the ones a look at the whole board finds. */
static void check_marshals(const lg_position *position) {
  lg_position looked;
  memcpy(&looked, position, sizeof looked);
  lg_find_marshals(&looked);
  if (looked.marshal[LG_WHITE] != position->marshal[LG_WHITE] || looked.marshal[LG_BLACK] != position->marshal[LG_BLACK]) {
    fail("a Marshal is remembered on the wrong square", "the square it stands on", "another");
  }
}

static bool read_position(lg_position *position, const char *fen) {
  char written[LG_FEN_MAX];
  if (!lg_parse_fen(position, fen)) {
    fail("the position is not read", fen, "(refused)");
    return false;
  }
  lg_write_fen(position, written);
  expect("the position is written back differently", fen, written);
  return true;
}

static void check_setup(char **columns) {
  static const char *const modes[] = {"intro", "beginner", "intermediate", "advanced"};
  lg_position position;
  char written[LG_FEN_MAX];
  const char *flags = columns[2];
  uint8_t mode = 0;
  uint8_t options = 0;
  uint8_t after = LG_AFTER_FIRST;
  while (mode < 4 && strcmp(columns[0], modes[mode]) != 0) mode++;
  if (mode == 4) {
    fail("unknown mode", "one of the four", columns[0]);
    return;
  }
  for (; *flags; flags++) {
    if (*flags == '+') options |= LG_FREE_DRAFT;
    if (*flags == '*') options |= LG_FULL_DRAFT;
    if (*flags == '!') options |= LG_DONE_WITH_LAST;
    if (*flags == '^') options |= LG_PARTIAL_BETRAYAL;
    if (*flags == 's') after = LG_AFTER_SECOND;
    if (*flags == 'f') after = LG_AFTER_FINISHED_FIRST;
    if (*flags == 'l') after = LG_AFTER_FINISHED_LAST;
  }
  lg_setup(&position, mode, columns[1][0] == 'w' ? LG_WHITE : LG_BLACK, options, after);
  lg_write_fen(&position, written);
  expect("the starting position", columns[3], written);
}

static void check_position(char **columns) {
  static lg_move moves[MOVES_MAX];
  static lg_move part[MOVES_MAX];
  lg_position position;
  char number[16];
  uint16_t count;
  uint16_t parts = 0;
  uint16_t i;
  uint8_t at;
  char *end = joined;

  if (!read_position(&position, columns[0])) return;
  if (!lg_test_reach_agrees(&position)) fail("the two ways of telling what a piece reaches disagree", "the same squares", "different ones");
  if (!lg_test_attack_agrees(&position)) fail("the two ways of telling what is attacked disagree", "the same squares", "different ones");
  expect("whether the Marshal is attacked", columns[1], lg_marshal_attacked(&position, position.turn) ? "check" : "-");
  lg_game_start(&game, &position);
  expect("how the game stands", columns[2], outcome_text(&game));

  count = lg_moves(&position, moves, MOVES_MAX);
  snprintf(number, sizeof number, "%u", (unsigned)count);
  expect("how many legal moves", columns[3], number);
  if (count > MOVES_MAX) return;
  for (i = 0; i < count; i++) lg_write_move(&moves[i], texts[i]);
  qsort(texts, count, sizeof texts[0], compare_texts);
  for (i = 0; i < count; i++) {
    size_t length = strlen(texts[i]);
    if (i) *end++ = ' ';
    memcpy(end, texts[i], length);
    end += length;
  }
  *end = 0;
  expect("the legal moves", columns[4], joined);

  for (at = 0; at < LG_SQUARES; at++) parts = (uint16_t)(parts + lg_moves_from(&position, at, part, MOVES_MAX));
  for (at = 0; at < LG_ROLES; at++) parts = (uint16_t)(parts + lg_drops(&position, at, part, MOVES_MAX));
  if (lg_can_declare_done(&position)) parts++;
  if (parts != count) fail("the moves made in parts do not add up to the whole list", columns[3], "another count");
  if (lg_has_move(&position) != (count > 0)) fail("whether there is any legal move", count ? "yes" : "no", count ? "no" : "yes");
  for (i = 0; i < count; i++) {
    if (!lg_is_legal(&position, &moves[i])) fail("a listed move is not found legal on its own", "legal", "illegal");
  }
}

static void check_game(char **columns) {
  lg_position position;
  lg_move move;
  char written[LG_FEN_MAX];
  char *text = columns[1];
  char *next;

  if (!read_position(&position, columns[0])) return;
  lg_game_start(&game, &position);
  while (*text) {
    next = strchr(text, ' ');
    if (next) *next = 0;
    if (!lg_parse_move(&move, text)) {
      fail("the move is not read", text, "(refused)");
      return;
    }
    if (!lg_game_play(&game, &move)) {
      fail("the move is refused", text, game.outcome == LG_ONGOING ? "illegal" : "the game was over");
      return;
    }
    check_marshals(&game.position);
    if (!next) break;
    text = next + 1;
  }
  expect("how the game stands", columns[2], outcome_text(&game));
  lg_write_fen(&game.position, written);
  expect("the final position", columns[3], written);
}

/* The vectors go three moves deep at most, so plain recursion is fine on a computer. */
static unsigned long perft(const lg_position *position, int depth) {
  lg_move moves[MOVES_MAX];
  lg_position next;
  unsigned long nodes = 0;
  uint16_t count = lg_moves(position, moves, MOVES_MAX);
  uint16_t i;
  if (depth <= 1) return depth == 1 ? count : 1;
  for (i = 0; i < count && i < MOVES_MAX; i++) {
    memcpy(&next, position, sizeof next);
    lg_apply(&next, &moves[i]);
    check_marshals(&next);
    if (depth == 2 && !lg_test_attack_agrees(&next)) fail("the two ways of telling what is attacked disagree", "the same squares", "different ones");
    nodes += perft(&next, depth - 1);
  }
  return nodes;
}

static void check_perft(char **columns) {
  lg_position position;
  char number[24];
  if (!read_position(&position, columns[0])) return;
  snprintf(number, sizeof number, "%lu", perft(&position, atoi(columns[1])));
  expect("how many move sequences", columns[2], number);
}

static void check_notation(char **columns) {
  lg_position position;
  lg_move move;
  char written[LG_RULEBOOK_TEXT_MAX];
  char machine[LG_MOVE_TEXT_MAX];
  if (!read_position(&position, columns[0])) return;
  if (!lg_parse_move(&move, columns[1])) {
    fail("the move is not read", columns[1], "(refused)");
    return;
  }
  lg_write_move(&move, machine);
  expect("the move is written back differently", columns[1], machine);
  lg_write_rulebook(&position, &move, written);
  expect("the rulebook notation", columns[2], written);
}

typedef struct {
  const char *name;
  int columns;
  void (*check)(char **columns);
} kind;

static const kind KINDS[] = {
    {"setups", 4, check_setup}, {"positions", 5, check_position}, {"games", 4, check_game}, {"perft", 3, check_perft}, {"notation", 3, check_notation},
};

static bool check_file(const char *folder, const char *set, const kind *what) {
  static char path[1024];
  char *columns[COLUMNS_MAX];
  unsigned long rows = 0;
  unsigned long before = failures;
  size_t length;
  FILE *file;

  snprintf(path, sizeof path, "%s/%s/%s.tsv", folder, set, what->name);
  file = fopen(path, "r");
  if (!file) {
    fprintf(stderr, "cannot open %s\n", path);
    return false;
  }
  file_name = path;
  line_number = 0;
  while (fgets(line, sizeof line, file)) {
    line_number++;
    length = strlen(line);
    if (length && line[length - 1] == '\n') line[--length] = 0;
    if (!length || line[0] == '#') continue;
    rows++;
    if (split(line, '\t', columns, what->columns) != what->columns) {
      fail("the row has too few columns", what->name, line);
      continue;
    }
    what->check(columns);
  }
  fclose(file);
  printf("%s/%s: %lu rows, %lu wrong\n", set, what->name, rows, failures - before);
  return rows > 0;
}

int main(int argc, char **argv) {
  static const char *const all[] = {"rulebook", "options"};
  const char *const *sets = all;
  int set_count = 2;
  int set;
  size_t i;
  bool read = true;

  if (argc < 2) {
    fprintf(stderr, "usage: %s <vectors folder> [set ...]\n", argv[0]);
    return 2;
  }
  if (argc > 2) {
    sets = (const char *const *)(argv + 2);
    set_count = argc - 2;
  }
  for (set = 0; set < set_count; set++) {
    for (i = 0; i < sizeof KINDS / sizeof KINDS[0]; i++) read = check_file(argv[1], sets[set], &KINDS[i]) && read;
  }
  if (failures > FAILURES_SHOWN) fprintf(stderr, "... and %lu more\n", failures - FAILURES_SHOWN);
  return failures || !read ? 1 : 0;
}
