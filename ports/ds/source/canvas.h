/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Drawing on one screen of the console, as a picture in memory of 256 by 192 pixels of 15-bit color. Everything the
 * game shows is drawn here by the processor, so the same code draws on a computer, where the tests look at it.
 */
#ifndef LIGUNGI_CANVAS_H
#define LIGUNGI_CANVAS_H

#include <stdint.h>

#include "glyphs.h"

#define LG_SCREEN_WIDTH 256
#define LG_SCREEN_HEIGHT 192

/* Five bits each of red, green and blue from the low bits up, and the top bit set, which the console's layers need. */
typedef uint16_t lg_color;
#define LG_RGB(red, green, blue) ((lg_color)(0x8000 | (((blue) >> 3) << 10) | (((green) >> 3) << 5) | ((red) >> 3)))

typedef struct {
  lg_color *pixels;
} lg_canvas;

void lg_fill(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, lg_color color);
/* The same with the color let through: `cover` is 0 for none of it to 15 for all. */
void lg_tint(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, lg_color color, uint8_t cover);
void lg_frame(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, lg_color color);

/*
 * A box with rounded corners, from one color at its top to another at its bottom. `radius` is at most 8 and at most
 * half of either side.
 */
void lg_box(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, uint8_t radius, lg_color top, lg_color bottom);
/* The same color of one over another, for a color the canvas has no pixel of yet: `cover` from 0 to 15. */
lg_color lg_mix(lg_color under, lg_color over, uint8_t cover);
void lg_image_draw(const lg_canvas *canvas, const lg_image *image, int16_t x, int16_t y);

/*
 * Draws one glyph at a place and returns how far the next one goes, in quarters of a pixel. A glyph the font lacks
 * draws nothing.
 */
uint8_t lg_glyph_draw(const lg_canvas *canvas, const lg_font *font, uint16_t code, int16_t x, int16_t y, lg_color color);
/* Text in UTF-8 from a baseline. Returns where it ended. */
int16_t lg_text(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, lg_color color);
int16_t lg_text_width(const lg_font *font, const char *text);
/* Text with its middle at `x`. */
void lg_text_centered(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, lg_color color);

#endif
