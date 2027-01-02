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
  /* How far the next glyph goes, in quarters of a pixel: small letters moved by whole pixels are unevenly spaced. */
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
extern const lg_font LG_FONT_HEAD;
extern const lg_font LG_FONT_TITLE;
extern const lg_font LG_FONT_KANJI;
extern const lg_font LG_FONT_KANJI_BOARD;
extern const lg_font LG_FONT_KANJI_SMALL;
extern const lg_font LG_FONT_KANJI_LARGE;
/* The site's illustrated pieces, in the same three sizes: the glyph of a role is its number plus one. */
extern const lg_font LG_FONT_ICON;
extern const lg_font LG_FONT_ICON_BOARD;
extern const lg_font LG_FONT_ICON_LARGE;
extern const lg_font LG_FONT_SHAPES;

/*
 * The shapes: a disc and its rim for a piece in three sizes (in a hand, on the board, and large), the dot of a square
 * to go to, the ring around a tower to land on, the small disc that says whose turn it is, and the studio's mark for
 * the opening.
 */
enum {
  LG_SHAPE_DISC = 1,
  LG_SHAPE_RIM,
  LG_SHAPE_DISC_BOARD,
  LG_SHAPE_RIM_BOARD,
  LG_SHAPE_DISC_LARGE,
  LG_SHAPE_RIM_LARGE,
  LG_SHAPE_DOT,
  LG_SHAPE_RING,
  LG_SHAPE_DISC_TURN,
  LG_SHAPE_RIM_TURN,
  LG_SHAPE_STUDIO,
  LG_SHAPE_STAR,
  LG_SHAPE_STAR_LARGE,
  /* The koma, as the discs: for the hand, the board and large, each whole and then its edge, pointing up and then down. */
  LG_SHAPE_KOMA,
  LG_SHAPE_KOMA_BOARD = LG_SHAPE_KOMA + 4,
  LG_SHAPE_KOMA_LARGE = LG_SHAPE_KOMA_BOARD + 4
};

/* A picture in color: 15 bits a pixel, with its coverage kept as a glyph's is. */
typedef struct {
  uint8_t width;
  uint8_t height;
  const uint16_t *colors;
  const uint8_t *cover;
} lg_image;

extern const lg_image LG_IMAGE_LOGO;
extern const lg_image LG_IMAGE_LOGO_SMALL;

#endif
