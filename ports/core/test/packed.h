/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The conformance vectors packed for a machine with no files and little memory, and the check of one of them. `pack.c`
 * writes the pack on a computer, from the vectors as text; this check runs wherever the rules do, a console included.
 *
 * A pack is a row of records, each one a 16-bit length (low byte first) and that many bytes, ended by a length of 0. A
 * record starts with its kind, and holds positions and moves as the text of the vectors, each ended by a 0 byte:
 *
 *   LG_PACKED_SETUP     mode, first, options, after, then the starting position
 *   LG_PACKED_POSITION  check (0 or 1), outcome, winner, the count of legal moves (16 bits), their sum (4 bytes), then
 *                       the position
 *   LG_PACKED_GAME      outcome, winner, the count of moves (16 bits), then the start, the final position and each move
 *   LG_PACKED_NOTATION  the position, the move and its rulebook notation
 *
 * The legal moves of a position are compared by their count and their sum instead of one by one, to keep a record
 * small: two 16-bit numbers per move, each starting at 0 and taking `number * 31 + character` and `number * 257 +
 * character` for every character of its text, added up over the moves, whatever their order.
 *
 * The perft vectors are left out: they count sequences three moves deep, which is hours on an 8-bit processor, and add
 * nothing for the same source already counted on a computer.
 */
#ifndef LIGUNGI_PACKED_H
#define LIGUNGI_PACKED_H

#include "../ligungi.h"

enum { LG_PACKED_SETUP = 1, LG_PACKED_POSITION, LG_PACKED_GAME, LG_PACKED_NOTATION };

/* The longest record a pack may hold, so a console knows how much room to keep for one. */
#define LG_PACKED_RECORD_MAX 2560

/* How many moves of one piece, or placements of one role, the check holds at a time. */
#ifndef LG_PACKED_MOVES
#define LG_PACKED_MOVES 170
#endif

/* Whether the rules answer one record, held whole in memory, as it says. */
bool lg_packed_check(const uint8_t *record);

#endif
