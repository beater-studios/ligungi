/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Packs the conformance vectors for a machine with no files (see packed.h):
 *
 *   pack <vectors folder> <output file> [set ...]
 *
 * What a record expects comes from the vectors as written, never from the rules being checked.
 */
#include "packed.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define LINE_LENGTH 16384

static char line[LINE_LENGTH];
/* A record is a row of the vectors and a few bytes of its own. */
static uint8_t record[LINE_LENGTH + 16];
static size_t length;
static FILE *output;
static unsigned long records;

static void put(uint8_t byte) { record[length++] = byte; }

static void put_word(unsigned value) {
  put((uint8_t)(value & 0xFF));
  put((uint8_t)(value >> 8));
}

static void put_text(const char *string) {
  size_t size = strlen(string) + 1;
  memcpy(record + length, string, size);
  length += size;
}

static void end_record(const char *what) {
  if (length > LG_PACKED_RECORD_MAX) {
    fprintf(stderr, "a %s record of %lu bytes is longer than LG_PACKED_RECORD_MAX\n", what, (unsigned long)length);
    exit(1);
  }
  fputc((int)(length & 0xFF), output);
  fputc((int)(length >> 8), output);
  fwrite(record, 1, length, output);
  length = 0;
  records++;
}

static void put_outcome(const char *outcome) {
  static const char *const names[] = {"-", "mate", "capture", "repetition", "insufficient"};
  const char *colon = strchr(outcome, ':');
  size_t size = colon ? (size_t)(colon - outcome) : strlen(outcome);
  uint8_t code;
  for (code = 0; code < 5; code++) {
    if (strlen(names[code]) == size && strncmp(names[code], outcome, size) == 0) break;
  }
  if (code == 5) {
    fprintf(stderr, "unknown outcome %s\n", outcome);
    exit(1);
  }
  put(code);
  put(colon && colon[1] == 'b' ? LG_BLACK : LG_WHITE);
}

static void pack_setup(char **columns) {
  static const char *const modes[] = {"intro", "beginner", "intermediate", "advanced"};
  const char *flags;
  uint8_t mode = 0;
  uint8_t options = 0;
  uint8_t after = LG_AFTER_FIRST;
  while (mode < 4 && strcmp(columns[0], modes[mode]) != 0) mode++;
  for (flags = columns[2]; *flags; flags++) {
    if (*flags == '+') options |= LG_FREE_DRAFT;
    if (*flags == '*') options |= LG_FULL_DRAFT;
    if (*flags == '!') options |= LG_DONE_WITH_LAST;
    if (*flags == '^') options |= LG_PARTIAL_BETRAYAL;
    if (*flags == 's') after = LG_AFTER_SECOND;
    if (*flags == 'f') after = LG_AFTER_FINISHED_FIRST;
    if (*flags == 'l') after = LG_AFTER_FINISHED_LAST;
  }
  put(LG_PACKED_SETUP);
  put(mode);
  put(columns[1][0] == 'w' ? LG_WHITE : LG_BLACK);
  put(options);
  put(after);
  put_text(columns[3]);
  end_record("setup");
}

static void pack_position(char **columns) {
  unsigned low = 0;
  unsigned high = 0;
  unsigned move_low = 0;
  unsigned move_high = 0;
  const char *character;
  for (character = columns[4];; character++) {
    if (*character && *character != ' ') {
      move_low = (move_low * 31 + (unsigned char)*character) & 0xFFFF;
      move_high = (move_high * 257 + (unsigned char)*character) & 0xFFFF;
      continue;
    }
    low = (low + move_low) & 0xFFFF;
    high = (high + move_high) & 0xFFFF;
    move_low = 0;
    move_high = 0;
    if (!*character) break;
  }
  put(LG_PACKED_POSITION);
  put(strcmp(columns[1], "check") == 0);
  put_outcome(columns[2]);
  put_word((unsigned)atoi(columns[3]));
  put_word(low);
  put_word(high);
  put_text(columns[0]);
  end_record("position");
}

static void pack_game(char **columns) {
  char *move = columns[1];
  char *space;
  unsigned moves = 0;
  size_t count_at;
  put(LG_PACKED_GAME);
  put_outcome(columns[2]);
  count_at = length;
  put_word(0);
  put_text(columns[0]);
  put_text(columns[3]);
  while (*move) {
    space = strchr(move, ' ');
    if (space) *space = 0;
    put_text(move);
    moves++;
    if (!space) break;
    move = space + 1;
  }
  record[count_at] = (uint8_t)(moves & 0xFF);
  record[count_at + 1] = (uint8_t)(moves >> 8);
  end_record("game");
}

static void pack_notation(char **columns) {
  put(LG_PACKED_NOTATION);
  put_text(columns[0]);
  put_text(columns[1]);
  put_text(columns[2]);
  end_record("notation");
}

static void pack_file(const char *folder, const char *set, const char *name, int wanted, void (*pack)(char **columns)) {
  static char path[1024];
  char *columns[5];
  char *tab;
  FILE *file;
  size_t size;
  int found;
  snprintf(path, sizeof path, "%s/%s/%s.tsv", folder, set, name);
  file = fopen(path, "r");
  if (!file) {
    fprintf(stderr, "cannot open %s\n", path);
    exit(1);
  }
  while (fgets(line, sizeof line, file)) {
    size = strlen(line);
    if (size && line[size - 1] == '\n') line[--size] = 0;
    if (!size || line[0] == '#') continue;
    columns[0] = line;
    for (found = 1; found < wanted; found++) {
      tab = strchr(columns[found - 1], '\t');
      if (!tab) break;
      *tab = 0;
      columns[found] = tab + 1;
    }
    if (found != wanted) {
      fprintf(stderr, "%s: a row has too few columns\n", path);
      exit(1);
    }
    pack(columns);
  }
  fclose(file);
}

int main(int argc, char **argv) {
  static const char *const all[] = {"rulebook", "options"};
  const char *const *sets = all;
  int set_count = 2;
  int set;
  if (argc < 3) {
    fprintf(stderr, "usage: %s <vectors folder> <output file> [set ...]\n", argv[0]);
    return 2;
  }
  if (argc > 3) {
    sets = (const char *const *)(argv + 3);
    set_count = argc - 3;
  }
  output = fopen(argv[2], "wb");
  if (!output) {
    fprintf(stderr, "cannot write %s\n", argv[2]);
    return 1;
  }
  for (set = 0; set < set_count; set++) {
    pack_file(argv[1], sets[set], "setups", 4, pack_setup);
    pack_file(argv[1], sets[set], "positions", 5, pack_position);
    pack_file(argv[1], sets[set], "games", 4, pack_game);
    pack_file(argv[1], sets[set], "notation", 3, pack_notation);
  }
  fputc(0, output);
  fputc(0, output);
  printf("%lu records, %ld bytes\n", records, ftell(output));
  return fclose(output) ? 1 : 0;
}
