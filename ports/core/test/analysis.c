/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks what the analysis board and the board editor ask of the rules against what the site answers:
 *
 *   analysis <ports/conformance folder>
 *
 * Every position of analysis/problems.tsv, set up by hand, has the site's problems and no other. Every position of
 * analysis/mates.tsv gives the mate the site's analysis finds, looking as far as it looks there: as many moves, and
 * the same line, which only the same moves tried in the same order can give. Looking a few positions at a time comes
 * to the same as looking at once, and the line is one the rules allow, ending with the defender out of moves.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../ligungi_analysis.h"
#include "../ligungi_content.h"

static unsigned long failures;

static void fail(const char *what, const char *row) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s: %.90s\n", what, row);
}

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

static bool read_position(lg_position *position, const char *at, const char *stop) {
  char fen[LG_FEN_MAX];
  if ((size_t)(stop - at) >= sizeof fen) return false;
  memcpy(fen, at, (size_t)(stop - at));
  fen[stop - at] = 0;
  return lg_parse_fen(position, fen);
}

/* The problems a row names, as the bits they are here; 0xFF for a name this does not know. */
static uint8_t read_problems(const char *at, const char *stop) {
  static const struct {
    const char *name;
    uint8_t bit;
  } KINDS[] = {
      {"marshalCount", LG_PROBLEM_MARSHAL_COUNT},     {"marshalInHand", LG_PROBLEM_MARSHAL_IN_HAND},   {"tooMany", LG_PROBLEM_TOO_MANY},
      {"tooHigh", LG_PROBLEM_TOO_HIGH},               {"marshalCovered", LG_PROBLEM_MARSHAL_COVERED}, {"marshalStacked", LG_PROBLEM_MARSHAL_STACKED},
      {"waitingInCheck", LG_PROBLEM_WAITING_IN_CHECK},
  };
  const char *comma;
  uint8_t problems = 0;
  size_t i;
  if (stop - at == 1 && *at == '-') return 0;
  while (at < stop) {
    for (comma = at; comma < stop && *comma != ','; comma++) {}
    for (i = 0; i < sizeof KINDS / sizeof KINDS[0]; i++) {
      if (lg_text_is(at, comma, KINDS[i].name)) break;
    }
    if (i == sizeof KINDS / sizeof KINDS[0]) return 0xFF;
    problems |= KINDS[i].bit;
    at = comma < stop ? comma + 1 : stop;
  }
  return problems;
}

/* Looks for the mate of a position as far as the site looks there, so many positions at a time, and writes its line. */
static uint8_t look(const lg_position *position, uint32_t at_a_time, char *written, unsigned long *steps) {
  lg_move line[LG_MATE_LINE];
  lg_position at;
  uint8_t moves = 0;
  uint8_t length;
  uint8_t i;
  uint8_t state;
  char *out = written;
  lg_mate_start(position, lg_mate_reach(position));
  while ((state = lg_mate_step(at_a_time)) == LG_MATE_LOOKING) (*steps)++;
  length = lg_mate_line(line, &moves);
  if ((state == LG_MATE_FOUND) != (length > 0)) return 0xFF;
  memcpy(&at, position, sizeof at);
  for (i = 0; i < length; i++) {
    if (!lg_is_legal(&at, &line[i])) return 0xFF;
    lg_apply(&at, &line[i]);
    if (i) *out++ = ' ';
    lg_write_move(&line[i], out);
    out += strlen(out);
  }
  if (!length) strcpy(written, "-");
  /* A line as long as the mate ends it: the defender is attacked and has no move. */
  if (length == 2 * moves - 1 && (lg_has_move(&at) || !lg_marshal_attacked(&at, at.turn))) return 0xFF;
  return moves;
}

int main(int argc, char **argv) {
  const char *column[3];
  const char *stop[3];
  const char *end;
  const char *row;
  char *text;
  char written[LG_MATE_LINE * (LG_MOVE_TEXT_MAX + 1)];
  char again[LG_MATE_LINE * (LG_MOVE_TEXT_MAX + 1)];
  lg_position position;
  uint8_t limits[LG_ROLES];
  uint8_t wanted;
  uint8_t moves;
  unsigned long problems = 0;
  unsigned long with = 0;
  unsigned long mates = 0;
  unsigned long found = 0;
  unsigned long steps = 0;
  unsigned long none = 0;
  if (argc != 2) {
    fprintf(stderr, "usage: %s <ports/conformance folder>\n", argv[0]);
    return 2;
  }
  lg_piece_limits(LG_ADVANCED, limits);
  if (limits[LG_MARSHAL] != 1 || limits[LG_SOLDIER] != 4 || limits[LG_LANCER] != 3) {
    fprintf(stderr, "the pieces of a player are not counted as the rulebook has them\n");
    failures++;
  }
  text = read_file(argv[1], "analysis/problems.tsv", &end);
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) {
    if (lg_row_columns(row, end, column, stop, 3) != 2 || !read_position(&position, column[0], stop[0]) || (wanted = read_problems(column[1], stop[1])) == 0xFF) {
      fail("a position set up by hand is not read", row);
      continue;
    }
    problems++;
    if (wanted) with++;
    if (lg_position_problems(&position) != wanted) {
      if (failures < 20) fprintf(stderr, "  this says %02X and the site %02X\n", lg_position_problems(&position), wanted);
      fail("a position does not have the problems the site finds in it", row);
    }
  }
  free(text);

  text = read_file(argv[1], "analysis/mates.tsv", &end);
  for (row = lg_rows_first(text, end); row; row = lg_rows_next(row, end)) {
    if (lg_row_columns(row, end, column, stop, 3) != 3 || !read_position(&position, column[0], stop[0])) {
      fail("a position to find a mate in is not read", row);
      continue;
    }
    mates++;
    moves = look(&position, 1000000, written, &none);
    if (moves) found++;
    if (moves == 0xFF || moves != strtol(column[1], 0, 10) || (size_t)(stop[2] - column[2]) != strlen(written) || memcmp(column[2], written, strlen(written)) != 0) {
      if (failures < 20) fprintf(stderr, "  this finds: %u, %s\n", moves, written);
      fail("the mate found is not the one the site's analysis finds", row);
      continue;
    }
    if (look(&position, 5, again, &steps) != moves || strcmp(again, written) != 0) fail("looking a few positions at a time does not come to the same", row);
  }
  free(text);
  if (!problems || !with || !mates || !found || !steps) {
    fprintf(stderr, "the vectors of the analysis are missing, or show nothing\n");
    failures++;
  }
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  printf("%lu positions set up by hand, %lu of them with problems, and %lu looked at for a mate, %lu of them with one, as the site does\n", problems, with, mates, found);
  return failures ? 1 : 0;
}
