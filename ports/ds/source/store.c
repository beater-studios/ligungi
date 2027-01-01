/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "store.h"

#include <stdbool.h>
#include <string.h>

/* A copy starts with these four bytes, then its number, how many bytes it keeps and the sum of all that follows. */
static const uint8_t MARK[4] = {'L', 'G', 'K', '1'};
#define NUMBER_AT 4
#define SIZE_AT 8
#define SUM_AT 10

static uint32_t number_of(const uint8_t *copy) {
  return (uint32_t)copy[NUMBER_AT] | ((uint32_t)copy[NUMBER_AT + 1] << 8) | ((uint32_t)copy[NUMBER_AT + 2] << 16) | ((uint32_t)copy[NUMBER_AT + 3] << 24);
}

static uint16_t size_of(const uint8_t *copy) { return (uint16_t)(copy[SIZE_AT] | (copy[SIZE_AT + 1] << 8)); }

/* CRC-16/CCITT, which tells a copy cut short or with a changed bit from a whole one. */
static uint16_t sum_add(uint16_t sum, const uint8_t *bytes, uint16_t count) {
  uint16_t i;
  uint8_t bit;
  for (i = 0; i < count; i++) {
    sum = (uint16_t)(sum ^ (bytes[i] << 8));
    for (bit = 0; bit < 8; bit++) sum = (uint16_t)((sum & 0x8000) ? (sum << 1) ^ 0x1021 : sum << 1);
  }
  return sum;
}

/* The number and the size are in the sum too: a copy with a whole body and a changed number would pass for newer. */
static uint16_t sum_of(const uint8_t *copy, uint16_t size) {
  return sum_add(sum_add(0xFFFF, copy + NUMBER_AT, SUM_AT - NUMBER_AT), copy + LG_STORE_HEAD, size);
}

static bool whole(const uint8_t *copy) {
  uint16_t size = size_of(copy);
  if (memcmp(copy, MARK, sizeof MARK) != 0 || !size || size > LG_STORE_ROOM) return false;
  return sum_of(copy, size) == (uint16_t)(copy[SUM_AT] | (copy[SUM_AT + 1] << 8));
}

/* Which copy is the one to read: 0 or 1, or 2 when neither is whole. */
static uint8_t newer(const uint8_t *file) {
  bool first = whole(file);
  bool second = whole(file + LG_STORE_COPY);
  if (first && second) return number_of(file + LG_STORE_COPY) > number_of(file) ? 1 : 0;
  return first ? 0 : second ? 1 : 2;
}

uint16_t lg_store_read(const uint8_t *file, const uint8_t **kept) {
  uint8_t copy = newer(file);
  if (copy > 1) return 0;
  *kept = file + copy * LG_STORE_COPY + LG_STORE_HEAD;
  return size_of(file + copy * LG_STORE_COPY);
}

void lg_store_write(uint8_t *file, const uint8_t *kept, uint16_t size, uint16_t *offset, uint16_t *length) {
  uint8_t read = newer(file);
  uint32_t number = read > 1 ? 1 : number_of(file + read * LG_STORE_COPY) + 1;
  uint8_t *copy = file + (read == 0 ? LG_STORE_COPY : 0);
  uint16_t sum;
  memcpy(copy, MARK, sizeof MARK);
  copy[NUMBER_AT] = (uint8_t)number;
  copy[NUMBER_AT + 1] = (uint8_t)(number >> 8);
  copy[NUMBER_AT + 2] = (uint8_t)(number >> 16);
  copy[NUMBER_AT + 3] = (uint8_t)(number >> 24);
  copy[SIZE_AT] = (uint8_t)size;
  copy[SIZE_AT + 1] = (uint8_t)(size >> 8);
  memmove(copy + LG_STORE_HEAD, kept, size);
  sum = sum_of(copy, size);
  copy[SUM_AT] = (uint8_t)sum;
  copy[SUM_AT + 1] = (uint8_t)(sum >> 8);
  *offset = (uint16_t)(copy - file);
  *length = (uint16_t)(LG_STORE_HEAD + size);
}
