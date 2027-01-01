/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The letters, the kanji and the shapes the game draws, each kept as a small picture (tools/glyphs.py writes them): 4
 * bits of coverage per pixel, two pixels a byte with the left one in the high half, each row starting on a byte.
 */
#ifndef LIGUNGI_GLYPHS_H
#define LIGUNGI_GLYPHS_H

#include <stdint.h>

typedef struct {
  /* The character, or the number of a shape. */
  uint16_t code;
  uint8_t width;
  uint8_t height;
  /* Where the picture starts from the place the glyph is drawn at: the baseline of a letter, the middle of the rest. */
  int8_t left;
  int8_t top;
  uint8_t advance;
  uint16_t offset;
} lg_glyph;

typedef struct {
  /* In the order of their codes. */
  const lg_glyph *glyphs;
  uint16_t count;
  const uint8_t *pixels;
  uint8_t height;
  uint8_t ascent;
} lg_font;

extern const lg_font LG_FONT_TEXT;
extern const lg_font LG_FONT_BOLD;
extern const lg_font LG_FONT_TITLE;
extern const lg_font LG_FONT_KANJI;
extern const lg_font LG_FONT_KANJI_BOARD;
extern const lg_font LG_FONT_KANJI_SMALL;
extern const lg_font LG_FONT_KANJI_LARGE;
extern const lg_font LG_FONT_SHAPES;

/*
 * The shapes: a disc and its rim for a piece in three sizes (in a hand, on the board, and large), the dot of a square
 * to go to, and the ring around a tower to land on.
 */
enum {
  LG_SHAPE_DISC = 1,
  LG_SHAPE_RIM,
  LG_SHAPE_DISC_BOARD,
  LG_SHAPE_RIM_BOARD,
  LG_SHAPE_DISC_LARGE,
  LG_SHAPE_RIM_LARGE,
  LG_SHAPE_DOT,
  LG_SHAPE_RING
};

#endif
