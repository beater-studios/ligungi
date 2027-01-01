/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The conformance vectors run on a Nintendo DS: a ROM with the rules and the pack of vectors (../core/test/packed.h)
 * linked in. It checks every record, shows the count on the screen, and leaves the result in memory for the emulator
 * that runs it (run.py), which reads every `result_` below by its name: 32 bits each, and a time in frames of the
 * screen when the name ends in `_frames`.
 */
#include <nds.h>
#include <stdio.h>

#include "../../core/test/packed.h"
#include "vectors_bin.h"

#define FINISHED 0xA5

volatile uint32_t result_done;
volatile uint32_t result_checked;
volatile uint32_t result_failed;
volatile uint32_t result_first_failed;
volatile uint32_t result_positions;
volatile uint32_t result_positions_frames;
volatile uint32_t result_games;
volatile uint32_t result_games_frames;
volatile uint32_t result_whole_frames;

static volatile uint32_t frames;

static void count_frame(void) { frames++; }

int main(int argc, char **argv) {
  const uint8_t *at = vectors_bin;
  const uint8_t *end = vectors_bin + vectors_bin_size;
  uint32_t started;
  uint32_t took;
  /* Not 0 until the closing record is read, so a pack with nothing in it fails too. */
  uint16_t length = 1;
  (void)argc;
  (void)argv;

  consoleDemoInit();
  irqSet(IRQ_VBLANK, count_frame);
  printf("ligungi\nconformance\n");
  for (;;) {
    if (at + 2 > end) break;
    length = (uint16_t)(at[0] | (at[1] << 8));
    at += 2;
    if (!length || at + length > end) break;
    started = frames;
    if (!lg_packed_check(at)) {
      if (!result_failed) result_first_failed = result_checked;
      result_failed++;
    }
    took = frames - started;
    if (at[0] == LG_PACKED_POSITION) {
      result_positions++;
      result_positions_frames += took;
    } else if (at[0] == LG_PACKED_GAME) {
      result_games++;
      result_games_frames += took;
    }
    at += length;
    result_checked++;
  }
  /* A pack that does not end with its closing record was cut short. */
  if (length) result_failed++;
  result_whole_frames = frames;
  printf("%lu checked\n%lu wrong\n", (unsigned long)result_checked, (unsigned long)result_failed);
  printf(result_failed || !result_checked ? "FAILED\n" : "PASSED\n");
  result_done = FINISHED;
  for (;;) swiWaitForVBlank();
}
