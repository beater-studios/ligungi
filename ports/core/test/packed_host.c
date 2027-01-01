/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Runs a pack of vectors (packed.h) on a computer, with the check a console runs:
 *
 *   packed <pack file>
 */
#include "packed.h"

#include <stdio.h>

static uint8_t record[LG_PACKED_RECORD_MAX];

int main(int argc, char **argv) {
  static const char *const kinds[] = {"?", "setup", "position", "game", "notation"};
  unsigned long checked = 0;
  unsigned long failed = 0;
  int low;
  int high;
  size_t length;
  FILE *file;
  if (argc < 2) {
    fprintf(stderr, "usage: %s <pack file>\n", argv[0]);
    return 2;
  }
  file = fopen(argv[1], "rb");
  if (!file) {
    fprintf(stderr, "cannot open %s\n", argv[1]);
    return 1;
  }
  for (;;) {
    low = fgetc(file);
    high = fgetc(file);
    if (low == EOF || high == EOF) {
      fprintf(stderr, "the pack ends without its closing record\n");
      return 1;
    }
    length = (size_t)(low | (high << 8));
    if (!length) break;
    if (length > sizeof record || fread(record, 1, length, file) != length) {
      fprintf(stderr, "record %lu is cut short or too long\n", checked);
      return 1;
    }
    if (!lg_packed_check(record)) {
      failed++;
      if (failed <= 20) fprintf(stderr, "record %lu, a %s, is not answered as written\n", checked, record[0] <= LG_PACKED_NOTATION ? kinds[record[0]] : kinds[0]);
    }
    checked++;
  }
  fclose(file);
  printf("packed: %lu records, %lu wrong\n", checked, failed);
  return failed || !checked ? 1 : 0;
}
