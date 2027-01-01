/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The conformance vectors run on a Game Boy: a ROM with the rules in bank 1 and the pack of vectors (../core/test/
 * packed.h) from bank 2 on. It checks every record, shows the count on the screen, and leaves the result in memory for
 * the emulator that runs it (run.py), which reads every `result_` below by its name: 16 bits each, or 32 when the name
 * ends in `_frames`.
 */
#include <gb/gb.h>
#include <gbdk/console.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../../core/test/packed.h"

#define PACK_BANK 2
#define BANK_START ((const uint8_t *)0x4000)
#define BANK_END ((const uint8_t *)0x8000)
#define FINISHED 0xA5

volatile uint16_t result_done;
uint16_t result_checked;
uint16_t result_failed;
uint16_t result_first_failed;
uint16_t result_positions;
uint32_t result_positions_frames;
uint16_t result_games;
uint32_t result_games_frames;
uint32_t result_others_frames;
uint16_t result_slowest_position;
uint32_t result_slowest_position_frames;

static uint8_t record[LG_PACKED_RECORD_MAX];
static uint8_t bank = PACK_BANK;
static const uint8_t *at = BANK_START;

/*
 * Copies the next bytes of the pack, which runs on from one bank to the next. The rules are in bank 1 and the pack is
 * read through the same window of the ROM, so this stays in bank 0 and puts bank 1 back before it returns.
 */
static void fetch(uint8_t *to, uint16_t length) NONBANKED {
  uint16_t part;
  while (length) {
    part = (uint16_t)(BANK_END - at);
    if (part > length) part = length;
    SWITCH_ROM(bank);
    memcpy(to, at, part);
    SWITCH_ROM(1);
    to += part;
    at += part;
    length -= part;
    if (at == BANK_END) {
      at = BANK_START;
      bank++;
    }
  }
}

static void show(void) {
  gotoxy(0, 3);
  printf("%u checked\n%u wrong", result_checked, result_failed);
}

void main(void) {
  uint8_t size[2];
  uint16_t length;
  uint16_t started;
  uint16_t took;

  printf("ligungi\nconformance");
  for (;;) {
    fetch(size, 2);
    length = (uint16_t)(size[0] | (size[1] << 8));
    if (!length || length > sizeof record) break;
    fetch(record, length);
    started = sys_time;
    if (!lg_packed_check(record)) {
      if (!result_failed) result_first_failed = result_checked;
      result_failed++;
    }
    took = (uint16_t)(sys_time - started);
    if (record[0] == LG_PACKED_POSITION) {
      result_positions++;
      result_positions_frames += took;
      if (took > result_slowest_position_frames) {
        result_slowest_position_frames = took;
        result_slowest_position = result_checked;
      }
    } else if (record[0] == LG_PACKED_GAME) {
      result_games++;
      result_games_frames += took;
    } else {
      result_others_frames += took;
    }
    result_checked++;
    if (!(result_checked & 0x0F)) show();
  }
  /* A record longer than the room for one means the pack and this ROM were not built together. */
  if (length) result_failed = 0xFFFF;
  show();
  gotoxy(0, 6);
  printf(result_failed || !result_checked ? "FAILED" : "PASSED");
  result_done = FINISHED;
  for (;;) vsync();
}
