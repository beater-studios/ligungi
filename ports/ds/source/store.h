/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * What the game keeps from one day to the next, as it lies in its file. A console is turned off with no warning, so
 * the file has two copies: each carries a number that grows with every writing and a sum of its bytes, the newer whole
 * one is the one read, and a writing goes over the other. A writing cut short then costs what changed last, never
 * everything.
 *
 * It knows nothing of files: it is given the bytes of one and says which of them to write.
 */
#ifndef LIGUNGI_STORE_H
#define LIGUNGI_STORE_H

#include <stdint.h>

#define LG_STORE_COPY 16384
#define LG_STORE_SIZE (2 * LG_STORE_COPY)
#define LG_STORE_HEAD 12
/* The most one copy keeps. */
#define LG_STORE_ROOM (LG_STORE_COPY - LG_STORE_HEAD)

/*
 * The newer whole copy among the bytes of a file, LG_STORE_SIZE of them, with zeros where the file was shorter. Returns
 * how many bytes it keeps, with `kept` where they are, or 0 when the file has no whole copy.
 */
uint16_t lg_store_read(const uint8_t *file, const uint8_t **kept);
/*
 * Puts what is to be kept over the older copy in the bytes of the file, and says which of them changed: `length` bytes
 * from `offset`. `size` is at most LG_STORE_ROOM.
 */
void lg_store_write(uint8_t *file, const uint8_t *kept, uint16_t size, uint16_t *offset, uint16_t *length);

#endif
