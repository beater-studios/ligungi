/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "canvas.h"

/*
 * A color let through over another: `cover` from 0 to 15. Red and blue are mixed in one multiplication and green in
 * another, by sixteenths, since the console's processor has no division.
 */
static lg_color mixed(lg_color under, lg_color over, uint8_t cover) {
  uint32_t weight = (uint32_t)cover + (cover >> 3);
  uint32_t red_blue = (((under & 0x7C1Fu) * (16 - weight) + (over & 0x7C1Fu) * weight) >> 4) & 0x7C1Fu;
  uint32_t green = (((under & 0x03E0u) * (16 - weight) + (over & 0x03E0u) * weight) >> 4) & 0x03E0u;
  return (lg_color)(0x8000u | red_blue | green);
}

/* Brings a rectangle inside the screen, and says whether anything of it is left. */
static int clipped(int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  if (*x < 0) {
    *width = (int16_t)(*width + *x);
    *x = 0;
  }
  if (*y < 0) {
    *height = (int16_t)(*height + *y);
    *y = 0;
  }
  if (*x + *width > LG_SCREEN_WIDTH) *width = (int16_t)(LG_SCREEN_WIDTH - *x);
  if (*y + *height > LG_SCREEN_HEIGHT) *height = (int16_t)(LG_SCREEN_HEIGHT - *y);
  return *width > 0 && *height > 0;
}

void lg_fill(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, lg_color color) {
  lg_color *row;
  int16_t i;
  if (!clipped(&x, &y, &width, &height)) return;
  for (; height; height--, y++) {
    row = canvas->pixels + y * LG_SCREEN_WIDTH + x;
    for (i = 0; i < width; i++) row[i] = color;
  }
}

void lg_tint(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, lg_color color, uint8_t cover) {
  lg_color *row;
  int16_t i;
  if (!clipped(&x, &y, &width, &height)) return;
  for (; height; height--, y++) {
    row = canvas->pixels + y * LG_SCREEN_WIDTH + x;
    for (i = 0; i < width; i++) row[i] = mixed(row[i], color, cover);
  }
}

void lg_frame(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, lg_color color) {
  lg_fill(canvas, x, y, width, 1, color);
  lg_fill(canvas, x, (int16_t)(y + height - 1), width, 1, color);
  lg_fill(canvas, x, y, 1, height, color);
  lg_fill(canvas, (int16_t)(x + width - 1), y, 1, height, color);
}

static const lg_glyph *glyph_of(const lg_font *font, uint16_t code) {
  uint16_t low = 0;
  uint16_t high = font->count;
  uint16_t middle;
  while (low < high) {
    middle = (uint16_t)((low + high) / 2);
    if (font->glyphs[middle].code == code) return &font->glyphs[middle];
    if (font->glyphs[middle].code < code) low = (uint16_t)(middle + 1);
    else high = middle;
  }
  return 0;
}

uint8_t lg_glyph_draw(const lg_canvas *canvas, const lg_font *font, uint16_t code, int16_t x, int16_t y, lg_color color) {
  const lg_glyph *glyph = glyph_of(font, code);
  const uint8_t *row;
  lg_color *pixel;
  uint8_t stride;
  uint8_t cover;
  int16_t at_x;
  int16_t at_y;
  uint8_t i;
  uint8_t j;
  if (!glyph) return 0;
  stride = (uint8_t)((glyph->width + 1) / 2);
  row = font->pixels + glyph->offset;
  for (j = 0; j < glyph->height; j++, row += stride) {
    at_y = (int16_t)(y + glyph->top + j);
    if (at_y < 0 || at_y >= LG_SCREEN_HEIGHT) continue;
    for (i = 0; i < glyph->width; i++) {
      cover = (i & 1) ? (row[i / 2] & 0x0F) : (uint8_t)(row[i / 2] >> 4);
      at_x = (int16_t)(x + glyph->left + i);
      if (!cover || at_x < 0 || at_x >= LG_SCREEN_WIDTH) continue;
      pixel = canvas->pixels + at_y * LG_SCREEN_WIDTH + at_x;
      *pixel = cover == 15 ? color : mixed(*pixel, color, cover);
    }
  }
  return glyph->advance;
}

/* The next character of UTF-8 text, of up to three bytes, which covers every character the game has. */
static uint16_t next_code(const char **text) {
  const uint8_t *bytes = (const uint8_t *)*text;
  uint16_t code = bytes[0];
  if (code < 0x80) {
    *text += 1;
  } else if ((code & 0xE0) == 0xC0 && bytes[1]) {
    code = (uint16_t)(((code & 0x1F) << 6) | (bytes[1] & 0x3F));
    *text += 2;
  } else if ((code & 0xF0) == 0xE0 && bytes[1] && bytes[2]) {
    code = (uint16_t)(((code & 0x0F) << 12) | ((bytes[1] & 0x3F) << 6) | (bytes[2] & 0x3F));
    *text += 3;
  } else {
    *text += 1;
  }
  return code;
}

int16_t lg_text(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, lg_color color) {
  while (*text) x = (int16_t)(x + lg_glyph_draw(canvas, font, next_code(&text), x, y, color));
  return x;
}

int16_t lg_text_width(const lg_font *font, const char *text) {
  const lg_glyph *glyph;
  int16_t width = 0;
  while (*text) {
    glyph = glyph_of(font, next_code(&text));
    if (glyph) width = (int16_t)(width + glyph->advance);
  }
  return width;
}

void lg_text_centered(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, lg_color color) {
  lg_text(canvas, font, text, (int16_t)(x - lg_text_width(font, text) / 2), y, color);
}
