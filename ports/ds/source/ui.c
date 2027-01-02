/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ui.h"

#include <string.h>

#include "../../core/ligungi_ai.h"
#include "texts.h"
#include "training.h"
#include "learn.h"
#include "ui_parts.h"

/* What the game says of itself, which the build gives: the project's version and where the source of the build is. */
#ifndef LG_VERSION
#define LG_VERSION ""
#endif
#ifndef LG_SOURCE
#define LG_SOURCE "github.com/beater-studios/ligungi"
#endif
/* The official site and where the project is supported, which a fork changes to its own or leaves out of its build. */
#ifndef LG_SITE
#define LG_SITE "ligungi.org"
#endif
#ifndef LG_SUPPORT
#define LG_SUPPORT "ko-fi.com/beaterstudios"
#endif
#define STUDIO "Beater Studios"
/* The studio's own colors, for the opening. */
#define C_STUDIO_PAGE LG_RGB(0x0A, 0x0A, 0x0B)
#define C_STUDIO_MARK LG_RGB(0xED, 0xED, 0xEE)
#define C_STUDIO_STEEL LG_RGB(0x9F, 0xB1, 0xC4)

const lg_theme LG_THEMES[THEMES] = {
    {LG_RGB(0x16, 0x15, 0x12), LG_RGB(0x26, 0x24, 0x21), LG_RGB(0x33, 0x31, 0x2E), LG_RGB(0x4A, 0x47, 0x42), LG_RGB(0x46, 0x42, 0x3C), LG_RGB(0x33, 0x31, 0x2E), LG_RGB(0xBA, 0xBA, 0xBA),
     LG_RGB(0xD4, 0xD4, 0xD4), LG_RGB(0xF2, 0xF0, 0xEC), LG_RGB(0x8C, 0x8A, 0x86), LG_RGB(0x28, 0x36, 0x44), LG_RGB(0x62, 0x99, 0x24), LG_RGB(0xDC, 0x46, 0x3C), LG_RGB(0xE8, 0xB4, 0x3C)},
    {LG_RGB(0xED, 0xEB, 0xE9), LG_RGB(0xFF, 0xFF, 0xFF), LG_RGB(0xF3, 0xF2, 0xF0), LG_RGB(0xC9, 0xC6, 0xC2), LG_RGB(0xF7, 0xF6, 0xF5), LG_RGB(0xE4, 0xE2, 0xDF), LG_RGB(0x4D, 0x4D, 0x4D),
     LG_RGB(0x3A, 0x3A, 0x3A), LG_RGB(0x1C, 0x1C, 0x1C), LG_RGB(0x82, 0x80, 0x7C), LG_RGB(0xDB, 0xE9, 0xF8), LG_RGB(0x4F, 0x7F, 0x18), LG_RGB(0xC2, 0x33, 0x2A), LG_RGB(0x9A, 0x6E, 0x0A)},
};

/* A board of the site: its wood and the marks that stay readable on it. */
typedef struct {
  lg_color board;
  lg_color line;
  lg_color last;
  lg_color pick;
  lg_color go;
  lg_color take;
  uint8_t last_cover;
} board_look;

/* The pieces of the site in some colors: the face, the edge and the ink, White's and then Black's. */
typedef struct {
  lg_color face[2];
  lg_color rim[2];
  lg_color ink[2];
} piece_look;

/*
 * The site's four boards, the last its high contrast one, with blue and yellow marks, and then the four of its
 * holidays: snow, fir tree, starry night and first sunrise.
 */
enum { BOARD_WOOD, BOARD_WALNUT, BOARD_SLATE, BOARD_CONTRAST, BOARDS };
static const board_look LOOKS[BOARDS + HOLIDAY_LOOKS] = {
    {LG_RGB(0xE3, 0xC3, 0x89), LG_RGB(0x87, 0x6E, 0x46), LG_RGB(0x9B, 0xC7, 0x00), LG_RGB(0x14, 0x55, 0x1E), LG_RGB(0x2E, 0x6E, 0x32), LG_RGB(0xC8, 0x2D, 0x1E), 7},
    {LG_RGB(0x9A, 0x6A, 0x44), LG_RGB(0x43, 0x2A, 0x17), LG_RGB(0xFF, 0xE1, 0x5A), LG_RGB(0xAA, 0xE1, 0x6E), LG_RGB(0xBB, 0xD5, 0x7E), LG_RGB(0xF0, 0x8F, 0x79), 9},
    {LG_RGB(0xB8, 0xBD, 0xC3), LG_RGB(0x61, 0x67, 0x6E), LG_RGB(0x9B, 0xC7, 0x00), LG_RGB(0x14, 0x55, 0x1E), LG_RGB(0x2E, 0x6E, 0x32), LG_RGB(0xC8, 0x2D, 0x1E), 7},
    {LG_RGB(0xD6, 0xD6, 0xD6), LG_RGB(0x00, 0x00, 0x00), LG_RGB(0xFF, 0xC8, 0x00), LG_RGB(0x00, 0x50, 0xE6), LG_RGB(0x00, 0x3C, 0xD2), LG_RGB(0xE6, 0x6E, 0x00), 10},
    {LG_RGB(0xBC, 0xD1, 0xE4), LG_RGB(0x65, 0x7F, 0x9B), LG_RGB(0xFF, 0xBE, 0x28), LG_RGB(0x14, 0x55, 0x1E), LG_RGB(0x0F, 0x4B, 0x3C), LG_RGB(0xC8, 0x2D, 0x1E), 9},
    {LG_RGB(0x24, 0x51, 0x3A), LG_RGB(0x9A, 0x94, 0x4E), LG_RGB(0xE2, 0xBD, 0x5A), LG_RGB(0xAA, 0xE1, 0x6E), LG_RGB(0xBB, 0xD5, 0x7E), LG_RGB(0xF0, 0x8F, 0x79), 8},
    {LG_RGB(0x1D, 0x2A, 0x4D), LG_RGB(0x65, 0x73, 0x96), LG_RGB(0xFF, 0xCD, 0x5A), LG_RGB(0xAA, 0xE1, 0x6E), LG_RGB(0xBB, 0xD5, 0x7E), LG_RGB(0xF0, 0x8F, 0x79), 7},
    {LG_RGB(0xEE, 0x9A, 0x86), LG_RGB(0x97, 0x61, 0x65), LG_RGB(0xFF, 0xF0, 0x82), LG_RGB(0x1E, 0x5F, 0x28), LG_RGB(0x14, 0x2D, 0x1E), LG_RGB(0xC8, 0x2D, 0x1E), 10},
};

/*
 * The colors of the pieces: the site's four of the disc (ivory, lacquer, indigo, jade), its four of the koma (light
 * wood, cherry, bamboo, lacquer) and the four of its holidays (frost, festive, gingerbread, gilded). The edge of a dark
 * piece is lighter than the piece, unlike the site's: the edge of one under another must show. The high contrast board
 * has its own, in plain black and white.
 */
#define LACQUER {{LG_RGB(0xB3, 0x26, 0x1E), LG_RGB(0x19, 0x19, 0x19)}, {LG_RGB(0x7C, 0x19, 0x13), LG_RGB(0x6A, 0x6A, 0x6A)}, {LG_RGB(0xFF, 0xF5, 0xE8), LG_RGB(0xE2, 0xBD, 0x5A)}}
static const piece_look PIECE_LOOKS[SHAPES * PALETTES + HOLIDAY_LOOKS] = {
    {{LG_RGB(0xF6, 0xF1, 0xE7), LG_RGB(0x2B, 0x2B, 0x2B)}, {LG_RGB(0x8C, 0x82, 0x72), LG_RGB(0x74, 0x74, 0x74)}, {LG_RGB(0x1B, 0x1B, 0x1B), LG_RGB(0xF4, 0xF1, 0xEA)}},
    LACQUER,
    {{LG_RGB(0xEE, 0xF1, 0xF6), LG_RGB(0x1F, 0x3A, 0x68)}, {LG_RGB(0x87, 0x92, 0xA6), LG_RGB(0x6F, 0x8F, 0xC4)}, {LG_RGB(0x1F, 0x3A, 0x68), LG_RGB(0xF2, 0xF5, 0xFA)}},
    {{LG_RGB(0xCF, 0xE6, 0xD6), LG_RGB(0x6B, 0x45, 0x28)}, {LG_RGB(0x6F, 0x9A, 0x7E), LG_RGB(0xB0, 0x8A, 0x63)}, {LG_RGB(0x1D, 0x4D, 0x36), LG_RGB(0xF6, 0xE7, 0xCC)}},
    {{LG_RGB(0xE0, 0xC0, 0x88), LG_RGB(0x56, 0x37, 0x20)}, {LG_RGB(0x8F, 0x6A, 0x34), LG_RGB(0xA0, 0x7A, 0x52)}, {LG_RGB(0x1B, 0x12, 0x08), LG_RGB(0xF6, 0xE9, 0xCF)}},
    {{LG_RGB(0xD9, 0xA2, 0x7C), LG_RGB(0x2B, 0x21, 0x1C)}, {LG_RGB(0x8F, 0x5A, 0x36), LG_RGB(0x6E, 0x5A, 0x4E)}, {LG_RGB(0x2A, 0x14, 0x0A), LG_RGB(0xEF, 0xE3, 0xCF)}},
    {{LG_RGB(0xE6, 0xD4, 0x9A), LG_RGB(0x6B, 0x4A, 0x33)}, {LG_RGB(0x9C, 0x87, 0x48), LG_RGB(0xAF, 0x8A, 0x6C)}, {LG_RGB(0x2B, 0x2A, 0x12), LG_RGB(0xF3, 0xE6, 0xCF)}},
    LACQUER,
    {{LG_RGB(0xF6, 0xFB, 0xFF), LG_RGB(0x20, 0x47, 0x6F)}, {LG_RGB(0x2C, 0x5D, 0x8A), LG_RGB(0x4D, 0x83, 0xB5)}, {LG_RGB(0x17, 0x3D, 0x60), LG_RGB(0xF1, 0xF8, 0xFF)}},
    {{LG_RGB(0xFB, 0xF5, 0xE9), LG_RGB(0x8E, 0x1B, 0x20)}, {LG_RGB(0xB9, 0x8A, 0x2F), LG_RGB(0xE2, 0xBD, 0x5A)}, {LG_RGB(0x17, 0x50, 0x2F), LG_RGB(0xFF, 0xE9, 0xB0)}},
    {{LG_RGB(0xDB, 0xA5, 0x66), LG_RGB(0x57, 0x30, 0x1A)}, {LG_RGB(0xFF, 0xF7, 0xEA), LG_RGB(0xF6, 0xDF, 0xC3)}, {LG_RGB(0x43, 0x20, 0x0A), LG_RGB(0xFF, 0xF3, 0xDF)}},
    {{LG_RGB(0xFB, 0xF3, 0xDF), LG_RGB(0x1C, 0x14, 0x14)}, {LG_RGB(0xC9, 0x9A, 0x35), LG_RGB(0xC9, 0x9A, 0x35)}, {LG_RGB(0x8E, 0x1D, 0x14), LG_RGB(0xF0, 0xC9, 0x5F)}},
};
static const piece_look CONTRAST_PIECES = {{LG_RGB(0xFF, 0xFF, 0xFF), LG_RGB(0x00, 0x00, 0x00)}, {LG_RGB(0x00, 0x00, 0x00), LG_RGB(0xFF, 0xFF, 0xFF)}, {LG_RGB(0x00, 0x00, 0x00), LG_RGB(0xFF, 0xFF, 0xFF)}};

/* The first setting of each page of the settings, and where they end. */
static const uint8_t PAGE_FIRST[PAGES + 1] = {SET_LANGUAGE, SET_PIECES, SET_THEME, SET_SOUND, SETTINGS};

/* How many positions the stronger levels look at between two frames: about what the console gets through in one. */
static uint16_t think_nodes = 28;

/*
 * A console whose processor runs at twice the speed, as a DSi, with the positions a move of each stronger level looks at
 * on a console that does not. The last setting of the game's page is for such a console only.
 */
static bool fast_console;
static uint32_t plain_thinking[2];

static uint8_t page_end(uint8_t page) { return (uint8_t)(PAGE_FIRST[page + 1] - (page == PAGE_GAME && !fast_console ? 1 : 0)); }

/* The kanji of the pieces, in the order of the roles, then the marks of the rulebook notation. */
static const uint16_t KANJI[LG_ROLES] = {0x5E25, 0x5927, 0x4E2D, 0x5C0F, 0x4F8D, 0x69CD, 0x99AC, 0x5FCD, 0x7826, 0x5175, 0x7832, 0x5F13, 0x7B52, 0x8B00};
#define KANJI_PLACED 0x65B0
#define KANJI_TAKES 0x53D6
#define KANJI_BETRAYS 0x8FD4
#define KANJI_DONE_1 0x6E08
#define KANJI_DONE_2 0x307F

struct lg_ui_state ui;

/* The game against the computer or between two people, which a puzzle leaves as it is, and the puzzle's own. */
lg_play game_play;
lg_play puzzle_play;

static lg_position scratch;
static lg_move reach[64];

uint8_t lg_ui_screen(void) { return ui.screen; }
uint8_t lg_ui_dark(void) { return ui.dark; }
const lg_play *lg_ui_play(void) { return ui.play; }

static bool two_players(void) { return !ui.play->computer[LG_WHITE] && !ui.play->computer[LG_BLACK]; }

/* A game that has moves and can go on: it is offered on the first screen and kept for another day. */
static bool unfinished(void) { return ui.started && game_play.recorded && game_play.game.outcome == LG_ONGOING; }

void play_sound(uint8_t sound) {
  if (ui.sound == SOUND_ON) ui.sound_now = sound;
}

uint8_t lg_ui_sound(uint8_t *set) {
  uint8_t sound = ui.sound_now;
  ui.sound_now = LG_SOUND_NONE;
  *set = ui.sound_set;
  return sound;
}

/* The hand on the lower screen: the side to move between two people, and otherwise the person's. */
static uint8_t near_color(void) { return ui.screen == LG_SCREEN_GAME && (ui.review ? ui.two : two_players()) ? ui.play->game.position.turn : ui.bottom; }

static void puzzle_moved(void);
static uint16_t puzzle_action(void);

/* Numbers, since the console's own printing of them is far larger than this. */
char *write_number(char *out, uint16_t value) {
  char digits[6];
  uint8_t count = 0;
  do {
    digits[count++] = (char)('0' + value % 10);
    value /= 10;
  } while (value);
  while (count) *out++ = digits[--count];
  *out = 0;
  return out;
}

char *write_with(char *out, const char *label, uint16_t first, uint16_t second) {
  bool was_first = false;
  for (; *label; label++) {
    if (*label != '#') {
      *out++ = *label;
      continue;
    }
    out = write_number(out, was_first ? second : first);
    was_first = true;
  }
  *out = 0;
  return out;
}

static const char *const JAPANESE_NAMES[LG_ROLES] = {"Sui", "Taish\xC5\x8D", "Ch\xC5\xAB" "j\xC5\x8D", "Sh\xC5\x8D" "sh\xC5\x8D", "Samurai", "Yari", "Kiba",
                                                     "Shinobi", "Toride", "Hy\xC5\x8D", "\xC5\x8C" "zutsu", "Yumi", "Tsutsu", "B\xC5\x8D" "sh\xC5\x8D"};

const char *piece_name(uint8_t role) { return ui.names ? JAPANESE_NAMES[role] : t((uint16_t)(T_PIECE + role)); }

/*
 * How much of the pieces on the board is hidden, as the site has it: in a game of one's own all that the setting
 * says, and in a puzzle or a practice position never more than their faces, since those are to be solved by looking.
 */
static uint8_t hidden(void) {
  if (analysis_on() || analysis_screen()) return VISIBLE;
  if (ui.screen == LG_SCREEN_GAME) return ui.play == &game_play || ui.review || !ui.visibility ? ui.visibility : COLOR_ONLY;
  return ui.screen == LG_SCREEN_PUZZLE && ui.visibility ? COLOR_ONLY : VISIBLE;
}

/*
 * The site's holidays, by the console's clock: its Christmas from 20 to 26 December, which offers the first three of
 * the holiday boards and pieces, and its New Year from 27 December to 7 January, which offers them all. They come back
 * every year, and what a player chose of them goes back to the player's own once they are over.
 */
static uint8_t holiday_offers(void) {
  if (ui.month == 12 && ui.day >= 27) return HOLIDAY_LOOKS;
  if (ui.month == 1 && ui.day <= 7) return HOLIDAY_LOOKS;
  return ui.month == 12 && ui.day >= 20 ? HOLIDAY_LOOKS - 1 : 0;
}

static uint8_t board_shown(void) { return ui.holiday_board && ui.holiday_board <= holiday_offers() ? (uint8_t)(BOARDS - 1 + ui.holiday_board) : ui.board; }

static uint8_t pieces_shown(void) {
  if (ui.holiday_pieces && ui.holiday_pieces <= holiday_offers()) return (uint8_t)(SHAPES * PALETTES - 1 + ui.holiday_pieces);
  return ui.shape == SHAPE_KOMA ? (uint8_t)(PALETTES + ui.koma_palette) : ui.disc_palette;
}

static const board_look *board_now(void) { return &LOOKS[board_shown()]; }

static const piece_look *pieces_now(void) { return board_shown() == BOARD_CONTRAST ? &CONTRAST_PIECES : &PIECE_LOOKS[pieces_shown()]; }

/* Drawing */

/* A piece in some colors, with its middle at a place: a disc, or a koma, which points away from its side of the board. */
static void draw_shape(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t side, uint8_t size, const piece_look *look) {
  uint16_t shape;
  if (ui.shape == SHAPE_KOMA) shape = (uint16_t)((size == LARGE ? LG_SHAPE_KOMA_LARGE : size == IN_HAND ? LG_SHAPE_KOMA : LG_SHAPE_KOMA_BOARD) + (side != ui.bottom ? 2 : 0));
  else shape = size == LARGE ? LG_SHAPE_DISC_LARGE : size == IN_HAND ? LG_SHAPE_DISC : LG_SHAPE_DISC_BOARD;
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, shape, x, y, look->face[side]);
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, (uint16_t)(shape + 1), x, y, look->rim[side]);
}

/* A piece with its middle at a place. `covered` is one under another in a tower, which shows only its edge. */
void draw_piece(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t piece, uint8_t size, bool covered) {
  const piece_look *look = pieces_now();
  uint8_t side = LG_COLOR_OF(piece);
  bool kanji = ui.style == KANJI_STYLE;
  const lg_font *font;
  if (size == LARGE) font = kanji ? &LG_FONT_KANJI_LARGE : &LG_FONT_ICON_LARGE;
  else if (size == IN_HAND) font = kanji ? &LG_FONT_KANJI : &LG_FONT_ICON;
  else font = kanji ? &LG_FONT_KANJI_BOARD : &LG_FONT_ICON_BOARD;
  draw_shape(canvas, x, y, side, size, look);
  if (!covered) lg_glyph_draw(canvas, font, kanji ? KANJI[LG_ROLE_OF(piece)] : (uint16_t)(LG_ROLE_OF(piece) + 1), x, y, look->ink[side]);
}

/* Squares of the board from a corner: the wood and then, over whatever marks were put on it, the lines. */
static void draw_wood(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t columns, uint8_t rows) {
  lg_fill(canvas, x, y, (int16_t)(columns * CELL), (int16_t)(rows * CELL), board_now()->board);
}

static void draw_lines(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t columns, uint8_t rows) {
  uint8_t i;
  for (i = 0; i <= columns; i++) lg_fill(canvas, (int16_t)(x + i * CELL - (i == columns)), y, 1, (int16_t)(rows * CELL), board_now()->line);
  for (i = 0; i <= rows; i++) lg_fill(canvas, x, (int16_t)(y + i * CELL - (i == rows)), (int16_t)(columns * CELL), 1, board_now()->line);
}

/*
 * A tower in the square with its corner at a place, drawn from its bottom, each piece a little above the one under
 * it, whose edge stays in sight. The larger squares of a board with no numbers take the larger pieces.
 */
static void draw_tower(const lg_canvas *canvas, int16_t x, int16_t y, const uint8_t *pieces, uint8_t height, bool faceless) {
  uint8_t level;
  for (level = 0; level < height; level++) {
    draw_piece(canvas, (int16_t)(x + CELL / 2), (int16_t)(y + CELL / 2 + (height - 1) * TOWER_STEP(height) / 2 - level * TOWER_STEP(height)), pieces[level], ui.coordinates == SHOWN ? ON_BOARD : IN_HAND, faceless || level + 1 < height);
  }
}

/* A square the pick can go to: a dot on an empty one, a ring around a tower, in another color when it can be taken. */
static void draw_mark(const lg_canvas *canvas, int16_t x, int16_t y, bool tower, bool capture) {
  const board_look *look = board_now();
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, tower ? LG_SHAPE_RING : LG_SHAPE_DOT, (int16_t)(x + CELL / 2), (int16_t)(y + CELL / 2), capture ? look->take : look->go);
}

/* A box with an edge of another color around it. */
void draw_edged(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, uint8_t radius, lg_color edge, lg_color top, lg_color bottom) {
  lg_box(canvas, x, y, width, height, radius, edge, edge);
  lg_box(canvas, (int16_t)(x + 1), (int16_t)(y + 1), (int16_t)(width - 2), (int16_t)(height - 2), (uint8_t)(radius - 1), top, bottom);
}

/* The ring of a control the buttons have moved to. */
void draw_focus(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height) {
  lg_frame(canvas, (int16_t)(x - 2), (int16_t)(y - 2), (int16_t)(width + 4), (int16_t)(height + 4), C_BRIGHT);
}

/* A button: the site's blue for the one that goes on, its gray for the others. */
void draw_button(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, const lg_font *font, const char *label, uint8_t kind, bool focused) {
  if (kind == PRIMARY) draw_edged(canvas, x, y, width, height, 5, C_PRIMARY_EDGE, C_PRIMARY_TOP, C_PRIMARY_BOTTOM);
  else if (kind == METAL) draw_edged(canvas, x, y, width, height, 5, C_BORDER, C_METAL_TOP, C_METAL_BOTTOM);
  else draw_edged(canvas, x, y, width, height, 5, C_ZEBRA, C_BOX, C_BOX);
  if (focused) draw_focus(canvas, x, y, width, height);
  lg_text_centered(canvas, font, label, (int16_t)(x + width / 2), (int16_t)(y + height / 2 + font->ascent / 2 - 1), kind == PRIMARY ? C_ON_PRIMARY : kind == METAL ? C_CLEAR : C_DIM);
}

/* A choice among others, as the site's option cards: the chosen one has the blue edge and a blue tint. */
void draw_card(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, bool chosen, bool focused) {
  draw_edged(canvas, x, y, width, height, 5, chosen ? C_PRIMARY : C_BORDER, chosen ? C_CHOSEN : C_ZEBRA, chosen ? C_CHOSEN : C_ZEBRA);
  if (focused) draw_focus(canvas, x, y, width, height);
}

/* A small piece with no face, for whose turn it is and who made a move. */
void draw_turn_disc(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t color) {
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_DISC_TURN, x, y, pieces_now()->face[color]);
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_RIM_TURN, x, y, pieces_now()->rim[color]);
}

/*
 * Text broken at its spaces to fit a width. Returns the baseline after the last line. With no canvas it only measures.
 */
int16_t draw_wrapped(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, int16_t width, lg_color color) {
  char line[96];
  char word[48];
  uint8_t line_length = 0;
  uint8_t word_length;
  line[0] = 0;
  while (*text) {
    word_length = 0;
    while (*text && *text != ' ' && word_length < sizeof word - 1) word[word_length++] = *text++;
    word[word_length] = 0;
    while (*text == ' ') text++;
    if (line_length + word_length + 2 >= (uint8_t)sizeof line) break;
    if (line_length) {
      line[line_length] = ' ';
      memcpy(line + line_length + 1, word, (size_t)word_length + 1);
      if (lg_text_width(font, line) > width) {
        line[line_length] = 0;
        if (canvas) lg_text(canvas, font, line, x, y, color);
        y = (int16_t)(y + font->height);
        memcpy(line, word, (size_t)word_length + 1);
        line_length = word_length;
      } else {
        line_length = (uint8_t)(line_length + 1 + word_length);
      }
    } else {
      memcpy(line, word, (size_t)word_length + 1);
      line_length = word_length;
    }
  }
  if (line_length) {
    if (canvas) lg_text(canvas, font, line, x, y, color);
    y = (int16_t)(y + font->height);
  }
  return y;
}

/* The page behind everything. */
void draw_page(const lg_canvas *top, const lg_canvas *bottom) {
  lg_fill(top, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_PAGE);
  lg_fill(bottom, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_PAGE);
}

/* The bar across the top of the upper screen: the logo and the name, and on the right where the player is. */
void draw_bar(const lg_canvas *canvas, const char *where) {
  lg_fill(canvas, 0, 0, LG_SCREEN_WIDTH, 20, C_BOX);
  lg_image_draw(canvas, &LG_IMAGE_LOGO_SMALL, 4, 2);
  lg_text(canvas, &LG_FONT_BOLD, "ligungi", 24, 14, C_BRIGHT);
  lg_text(canvas, &LG_FONT_TEXT, where, (int16_t)(LG_SCREEN_WIDTH - 6 - lg_text_width(&LG_FONT_TEXT, where)), 14, C_FONT);
}

static char site_buffer[512];

/* A text of the site in the language of the game, in a place the next one asked for takes. */
static const char *site_text(const char *key) {
  lg_learn_text(key, ui.language, site_buffer, sizeof site_buffer);
  return site_buffer;
}

/* Home */

static bool home_shown(uint8_t item) { return item != HOME_CONTINUE || unfinished(); }

/* The rows of the first screen: the game that was not over, the computer, the other ways to play and to learn, and the rest. */
#define HOME_ROWS 5
static const uint8_t HOME_ROW_FIRST[HOME_ROWS + 1] = {HOME_CONTINUE, HOME_COMPUTER, HOME_TWO, HOME_ANALYSIS, HOME_SETTINGS, HOME_ITEMS};

static uint8_t home_row(uint8_t item) { return item <= HOME_COMPUTER ? item : item <= HOME_LEARN ? 2 : item <= HOME_FEATS ? 3 : 4; }

static uint8_t home_column(uint8_t item) { return (uint8_t)(item - HOME_ROW_FIRST[home_row(item)]); }

/* Where an item of the first screen is. The game that was not over comes first, and the others make room for it. */
static void home_box(uint8_t item, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  static const int16_t tops[2][HOME_ROWS] = {{0, 10, 60, 108, 150}, {4, 44, 80, 117, 154}};
  static const int16_t heights[2][HOME_ROWS] = {{0, 46, 44, 38, 36}, {36, 32, 33, 33, 33}};
  /* The third row is of three, each as wide as the longest of its names in any language, and the last two are of two. */
  static const int16_t lefts[3] = {12, 114, 178};
  static const int16_t widths[3] = {98, 60, 66};
  uint8_t more = unfinished() ? 1 : 0;
  if (item < HOME_TWO) *x = 12;
  else *x = item <= HOME_LEARN ? lefts[home_column(item)] : home_column(item) ? 131 : 12;
  if (item < HOME_TWO) *width = 232;
  else *width = item <= HOME_LEARN ? widths[home_column(item)] : 113;
  *y = tops[more][home_row(item)];
  *height = heights[more][home_row(item)];
}

char *write_text(char *out, const char *text) {
  size_t length = strlen(text);
  memcpy(out, text, length + 1);
  return out + length;
}

/*
 * What the game that was not over is, as the site says it: its mode, who it is against and how far it went. `moves` is
 * where the last of the three starts, for a place too narrow for all of them.
 */
static void write_unfinished(char *out, char **moves) {
  uint8_t level = (uint8_t)(game_play.computer[LG_WHITE] + game_play.computer[LG_BLACK]);
  out = write_text(out, t((uint16_t)(T_MODE_NAME + game_play.game.position.mode)));
  out = write_text(out, " \xC2\xB7 ");
  if (!level) {
    out = write_text(out, t(T_TWO_PLAYERS));
  } else {
    out = write_text(out, t(T_LEVEL));
    *out++ = ' ';
    out = write_number(out, level);
  }
  *moves = out;
  out = write_text(out, " \xC2\xB7 ");
  out = write_number(out, game_play.recorded);
  *out++ = ' ';
  write_text(out, t(game_play.recorded == 1 ? T_MOVES_ONE : T_MOVES_MANY));
}

/* The logo, the name and what the game is, from a line down the upper screen. */
static void draw_title(const lg_canvas *canvas, int16_t y) {
  lg_image_draw(canvas, &LG_IMAGE_LOGO, (int16_t)((LG_SCREEN_WIDTH - LG_IMAGE_LOGO.width) / 2), y);
  lg_text_centered(canvas, &LG_FONT_TITLE, "ligungi", LG_SCREEN_WIDTH / 2, (int16_t)(y + 88), C_BRIGHT);
  lg_text_centered(canvas, &LG_FONT_TEXT, t(T_TAGLINE), LG_SCREEN_WIDTH / 2, (int16_t)(y + 110), C_FONT);
}

static void draw_home(const lg_canvas *top, const lg_canvas *bottom) {
  static const uint16_t labels[HOME_ITEMS] = {T_CONTINUE, T_AGAINST_COMPUTER, T_TWO_PLAYERS, T_PUZZLES, T_LEARN, T_ANALYSIS, T_COUNT, T_SETTINGS, T_ABOUT};
  char text[96];
  char *moves;
  uint8_t first = unfinished() ? HOME_CONTINUE : HOME_COMPUTER;
  uint8_t item;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;

  draw_page(top, bottom);
  draw_title(top, 30);
  if (!ui.keeps) lg_text_centered(top, &LG_FONT_TEXT, t(T_NOT_KEPT), LG_SCREEN_WIDTH / 2, 178, C_DIM);
  for (item = first; item < HOME_ITEMS; item++) {
    home_box(item, &x, &y, &width, &height);
    if (item != HOME_CONTINUE) {
      /* The achievements go by the site's name for them. */
      draw_button(bottom, x, y, width, height, item == HOME_COMPUTER ? &LG_FONT_HEAD : &LG_FONT_BOLD, item == HOME_FEATS ? site_text("achievements.title") : t(labels[item]), item == first ? PRIMARY : METAL, ui.keys && ui.focus == item);
      continue;
    }
    /* The button that goes on is the game that was not over, with what it is under its name. */
    draw_button(bottom, x, y, width, height, &LG_FONT_HEAD, "", PRIMARY, ui.keys && ui.focus == item);
    lg_text_centered(bottom, &LG_FONT_HEAD, t(labels[item]), (int16_t)(x + width / 2), (int16_t)(y + 15), C_ON_PRIMARY);
    write_unfinished(text, &moves);
    if (lg_text_width(&LG_FONT_TEXT, text) > width - 10) *moves = 0;
    lg_text_centered(bottom, &LG_FONT_TEXT, text, (int16_t)(x + width / 2), (int16_t)(y + 29), C_ON_PRIMARY);
  }
}

/* The bar across the top of the lower screen, on the screens that go back: the way back and where the player is. */
void back_box(int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = 3;
  *y = 2;
  *width = 22;
  *height = 17;
}

void draw_back_bar(const lg_canvas *canvas, const char *where, bool focused) {
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  lg_fill(canvas, 0, 0, LG_SCREEN_WIDTH, 21, C_BOX);
  back_box(&x, &y, &width, &height);
  draw_button(canvas, x, y, width, height, &LG_FONT_BOLD, "\xE2\x80\xB9", METAL, focused);
  lg_text(canvas, &LG_FONT_BOLD, where, 32, 15, C_BRIGHT);
}

/* Opening */

static void draw_opening(const lg_canvas *top, const lg_canvas *bottom) {
  lg_fill(top, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_STUDIO_PAGE);
  lg_fill(bottom, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_STUDIO_PAGE);
  lg_glyph_draw(top, &LG_FONT_SHAPES, LG_SHAPE_STUDIO, LG_SCREEN_WIDTH / 2, LG_SCREEN_HEIGHT / 2, C_STUDIO_MARK);
  lg_text_centered(bottom, &LG_FONT_HEAD, LG_SITE, LG_SCREEN_WIDTH / 2, 100, C_STUDIO_STEEL);
}

/* About */

/* What the lower screen says of the game. Returns the baseline after its last line; with no canvas it only measures. */
static int16_t draw_about_text(const lg_canvas *canvas) {
  int16_t y = draw_wrapped(canvas, &LG_FONT_TEXT, t(T_ABOUT_FREE), 8, 36, 240, C_FONT);
  int16_t x;
  if (canvas) lg_text(canvas, &LG_FONT_BOLD, LG_SOURCE, 8, y, C_BRIGHT);
  y = (int16_t)(y + LG_FONT_BOLD.height + 3);
  if (LG_SUPPORT[0]) {
    if (canvas) {
      x = lg_text(canvas, &LG_FONT_TEXT, t(T_ABOUT_SUPPORT), 8, y, C_FONT);
      lg_text(canvas, &LG_FONT_BOLD, LG_SUPPORT, (int16_t)(x + 5), y, C_BRIGHT);
    }
    y = (int16_t)(y + LG_FONT_BOLD.height + 3);
  }
  y = draw_wrapped(canvas, &LG_FONT_TEXT, t(T_ABOUT_CREDITS), 8, y, 240, C_FONT);
  return draw_wrapped(canvas, &LG_FONT_TEXT, t(T_ABOUT_OWNERS), 8, (int16_t)(y + 3), 240, C_DIM);
}

static void draw_about(const lg_canvas *top, const lg_canvas *bottom) {
  char text[48];
  size_t length = strlen(t(T_VERSION));
  draw_page(top, bottom);
  draw_title(top, 4);
  lg_text_centered(top, &LG_FONT_BOLD, LG_SITE, LG_SCREEN_WIDTH / 2, 132, C_PRIMARY);
  if (LG_VERSION[0] && length + sizeof LG_VERSION + 1 <= sizeof text) {
    memcpy(text, t(T_VERSION), length);
    text[length] = ' ';
    memcpy(text + length + 1, LG_VERSION, sizeof LG_VERSION);
    lg_text_centered(top, &LG_FONT_BOLD, text, LG_SCREEN_WIDTH / 2, 149, C_CLEAR);
  }
  lg_text_centered(top, &LG_FONT_TEXT, "\xC2\xA9 2026 " STUDIO, LG_SCREEN_WIDTH / 2, 166, C_DIM);
  lg_text_centered(top, &LG_FONT_TEXT, t(T_CONTRIBUTORS), LG_SCREEN_WIDTH / 2, 180, C_DIM);
  draw_back_bar(bottom, t(T_ABOUT), ui.keys);
  draw_about_text(bottom);
}

/* Achievements */

static const char *feat_text(uint8_t feat, bool how) {
  static const char *const keys[FEATS][2] = {{"achievements.list.dayByDay.title", "achievements.list.dayByDay.how"},
                                             {"achievements.list.traitor.title", "achievements.list.traitor.how"},
                                             {"achievements.list.shadow.title", "achievements.list.shadow.how"}};
  return site_text(keys[feat][how ? 1 : 0]);
}

static const char *feat_title(uint8_t feat) { return feat_text(feat, false); }

/*
 * How far an achievement went, of how far it goes. The days in a row with the puzzle of the day solved have the
 * site's three levels, at 7, 30 and 100 days; the others are earned once.
 */
static uint8_t feat_level(uint8_t feat, uint8_t *of) {
  uint16_t row;
  uint16_t best;
  uint8_t week;
  *of = feat == FEAT_DAILY ? 3 : 1;
  if (feat != FEAT_DAILY) return (ui.feats >> feat) & 1;
  lg_training_days(ui.today, &row, &best, &week);
  return best >= 100 ? 3 : best >= 30 ? 2 : best >= 7 ? 1 : 0;
}

static void feat_box(uint8_t feat, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = 6;
  *y = (int16_t)(28 + feat * 54);
  *width = 244;
  *height = 50;
}

/* The three of them on the lower screen, each with a star a level; the upper one says how the chosen one is earned. */
static void draw_feats(const lg_canvas *top, const lg_canvas *bottom) {
  char line[96];
  uint16_t row;
  uint16_t best;
  uint8_t week;
  /* On the way back the upper screen stays on the first of them. */
  uint8_t shown = ui.item < FEATS ? ui.item : FEAT_DAILY;
  uint8_t feat;
  uint8_t level;
  uint8_t of;
  uint8_t i;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;

  draw_page(top, bottom);
  draw_bar(top, "");
  draw_edged(top, 8, 30, 240, 154, 6, C_BORDER, C_BOX, C_BOX);
  level = feat_level(shown, &of);
  for (i = 0; i < of; i++) lg_glyph_draw(top, &LG_FONT_SHAPES, LG_SHAPE_STAR_LARGE, (int16_t)(26 + i * 18), 50, i < level ? C_GOLD : C_BORDER);
  lg_text(top, &LG_FONT_HEAD, feat_title(shown), (int16_t)(22 + of * 18), 56, C_BRIGHT);
  y = draw_wrapped(top, &LG_FONT_TEXT, feat_text(shown, true), 18, 80, 220, C_FONT);
  if (shown == FEAT_DAILY) {
    lg_training_days(ui.today, &row, &best, &week);
    write_with(line, t(T_FEATS_DAYS), best, 0);
    lg_text(top, &LG_FONT_TEXT, line, 18, (int16_t)(y + 8), C_CLEAR);
  } else {
    draw_wrapped(top, &LG_FONT_TEXT, t(T_FEATS_NOTE), 18, (int16_t)(y + 8), 220, C_DIM);
  }

  draw_back_bar(bottom, site_text("achievements.title"), ui.keys && ui.item == FEATS);
  for (feat = 0; feat < FEATS; feat++) {
    feat_box(feat, &x, &y, &width, &height);
    draw_card(bottom, x, y, width, height, ui.item == feat, ui.keys && ui.item == feat);
    level = feat_level(feat, &of);
    for (i = 0; i < of; i++) lg_glyph_draw(bottom, &LG_FONT_SHAPES, LG_SHAPE_STAR, (int16_t)(x + 16 + i * 13), (int16_t)(y + height / 2), i < level ? C_GOLD : C_BORDER);
    lg_text(bottom, &LG_FONT_BOLD, feat_title(feat), (int16_t)(x + 60), (int16_t)(y + height / 2 + 4), level ? C_BRIGHT : C_CLEAR);
  }
}

/* Settings */

/* A holiday adds its boards and its pieces to the player's own, for as long as it lasts. */
static uint8_t setting_options(uint8_t setting) {
  if (setting == SET_BOARD) return (uint8_t)(BOARDS + holiday_offers());
  if (setting == SET_COLORS) return (uint8_t)(PALETTES + holiday_offers());
  return setting == SET_LANGUAGE ? LG_LANGUAGES : setting == SET_VISIBILITY ? 3 : setting == SET_SOUND_SET ? LG_SOUND_SETS : 2;
}

/*
 * What a console at twice the speed makes of it: the stronger levels look at twice the positions between two frames,
 * and so play the same move in half the time, or look at twice the positions for a move in the time it took.
 */
static void apply_speed(void) {
  if (!fast_console) return;
  ui.think_nodes = (uint16_t)(think_nodes * 2);
  lg_play_thinking(4, plain_thinking[0] << (ui.speed == THINK_FURTHER));
  lg_play_thinking(5, plain_thinking[1] << (ui.speed == THINK_FURTHER));
}

/* What a setting is on. The board and the colors of the pieces count a holiday's after the player's own. */
static uint8_t setting_get(uint8_t setting) {
  static uint8_t *const places[SETTINGS] = {&ui.language, &ui.confirm, &ui.visibility, &ui.speed, &ui.style, &ui.shape, 0, 0, &ui.coordinates, &ui.theme, &ui.notation, &ui.zen, &ui.names, &ui.sound, &ui.sound_set};
  if (setting == SET_BOARD) return board_shown();
  if (setting == SET_COLORS) return pieces_shown() >= SHAPES * PALETTES ? (uint8_t)(pieces_shown() - (SHAPES - 1) * PALETTES) : (uint8_t)(pieces_shown() % PALETTES);
  return *places[setting];
}

static void setting_set(uint8_t setting, uint8_t option) {
  static uint8_t *const places[SETTINGS] = {&ui.language, &ui.confirm, &ui.visibility, &ui.speed, &ui.style, &ui.shape, 0, 0, &ui.coordinates, &ui.theme, &ui.notation, &ui.zen, &ui.names, &ui.sound, &ui.sound_set};
  if (setting == SET_BOARD) {
    ui.holiday_board = option < BOARDS ? 0 : (uint8_t)(option - BOARDS + 1);
    if (option < BOARDS) ui.board = option;
  } else if (setting == SET_COLORS) {
    ui.holiday_pieces = option < PALETTES ? 0 : (uint8_t)(option - PALETTES + 1);
    if (option < PALETTES) *(ui.shape == SHAPE_KOMA ? &ui.koma_palette : &ui.disc_palette) = option;
  } else {
    *places[setting] = option;
    if (setting == SET_SPEED) apply_speed();
  }
}

/* The colors of the pieces a choice of them stands for, in the shape the pieces have. */
static const piece_look *palette_look(uint8_t option) {
  if (option >= PALETTES) return &PIECE_LOOKS[(SHAPES - 1) * PALETTES + option];
  return &PIECE_LOOKS[(ui.shape == SHAPE_KOMA ? PALETTES : 0) + option];
}

/* The site's names for its boards of a holiday and for the colors of its pieces, by their keys among its texts. */
static const char *board_name(void) {
  static const char *const keys[HOLIDAY_LOOKS] = {"holiday.boards.snow", "holiday.boards.fir", "holiday.boards.starry", "holiday.boards.dawn"};
  return board_shown() < BOARDS ? t((uint16_t)(T_BOARD_NAME + board_shown())) : site_text(keys[board_shown() - BOARDS]);
}

static const char *pieces_name(void) {
  static const char *const keys[SHAPES * PALETTES + HOLIDAY_LOOKS] = {"settings.paletteIvory",   "settings.paletteLacquer",   "settings.paletteIndigo",       "settings.paletteJade",
                                                                      "settings.paletteWood",    "settings.paletteCherry",    "settings.paletteBamboo",       "settings.paletteLacquer",
                                                                      "holiday.pieceSets.frost", "holiday.pieceSets.festive", "holiday.pieceSets.gingerbread", "holiday.pieceSets.gilded"};
  return site_text(keys[pieces_shown()]);
}

/* What a setting is called beside its choices: the port's own word for it, or the site's. */
static const char *setting_label(uint8_t setting) {
  static const uint16_t labels[SETTINGS] = {T_COUNT, T_CONFIRM, T_VISIBILITY, T_SPEED, T_PIECES, T_COUNT, T_COUNT, T_BOARD, T_COORDINATES, T_COUNT, T_NOTATION, T_ZEN, T_PIECE_NAMES, T_SOUND, T_SOUND_SET};
  if (setting == SET_SHAPE) return site_text("settings.pieceShape");
  if (setting == SET_COLORS) return site_text("settings.pieceColors");
  if (setting == SET_THEME) return site_text("settings.theme");
  return labels[setting] == T_COUNT ? "" : t(labels[setting]);
}

/* What a choice of a setting is called. Those that are on or off start off, unlike the sound, which starts on. */
static const char *setting_name(uint8_t setting, uint8_t option) {
  switch (setting) {
    case SET_LANGUAGE:
      return LG_LANGUAGE_NAMES[option];
    case SET_CONFIRM:
    case SET_ZEN:
      return t(option ? T_ON : T_OFF);
    case SET_VISIBILITY:
      return t((uint16_t)(T_VISIBLE + option));
    case SET_SPEED:
      return t(option ? T_FURTHER : T_FASTER);
    case SET_PIECES:
      return t((uint16_t)(T_ILLUSTRATED + option));
    case SET_SHAPE:
      return option ? t(T_KOMA) : site_text("settings.shapeDisc");
    case SET_THEME:
      return site_text(option ? "settings.light" : "settings.dark");
    case SET_COORDINATES:
      return t((uint16_t)(T_SHOW + option));
    case SET_NOTATION:
      return t(option ? T_WITH_NAMES : T_KANJI);
    case SET_NAMES:
      return option ? t(T_JAPANESE) : LG_LANGUAGE_NAMES[ui.language];
    case SET_SOUND:
      return t((uint16_t)(T_ON + option));
    default:
      return t((uint16_t)(T_SOUND_SET_NAME + option));
  }
}

static void page_box(uint8_t page, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = (int16_t)(3 + page * 63);
  *y = 25;
  *width = 61;
  *height = 20;
}

/*
 * Where an option of a setting of the open page is on the lower screen: the languages across it, the others beside
 * the name of their setting, with the boards as small pieces of wood and the sound sets in two rows.
 */
static void setting_box(uint8_t setting, uint8_t option, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  /* A page of five settings has them closer together, and a row of more than four choices has them narrower. */
  bool close = page_end(ui.page) - PAGE_FIRST[ui.page] > 4;
  *y = (int16_t)(52 + (setting - PAGE_FIRST[ui.page]) * (close ? 28 : 34));
  *height = close ? 25 : 28;
  if (setting == SET_LANGUAGE) {
    *x = (int16_t)(3 + option * 84);
    *width = 82;
    return;
  }
  if (setting == SET_BOARD || setting == SET_COLORS) *width = setting_options(setting) > 4 ? 17 : 37;
  else *width = setting == SET_VISIBILITY ? 50 : 77;
  *x = (int16_t)(96 + (setting == SET_SOUND_SET ? option % 2 : option) * (*width + 3));
  if (setting == SET_SOUND_SET) *y = (int16_t)(*y + (option / 2) * 31);
}

/* A corner of a game as the settings leave it: pieces and towers of both sides, and the marks of a move. */
static void draw_sample(const lg_canvas *canvas) {
  enum { COLUMNS = 7, ROWS = 3 };
  static const struct {
    uint8_t column;
    uint8_t row;
    uint8_t height;
    uint8_t pieces[2];
  } towers[] = {
      {1, 0, 1, {LG_PIECE(LG_MARSHAL, LG_BLACK), 0}},
      {3, 0, 1, {LG_PIECE(LG_SAMURAI, LG_BLACK), 0}},
      {5, 0, 2, {LG_PIECE(LG_SOLDIER, LG_BLACK), LG_PIECE(LG_ARCHER, LG_BLACK)}},
      {2, 1, 1, {LG_PIECE(LG_SOLDIER, LG_WHITE), 0}},
      {1, 2, 1, {LG_PIECE(LG_MARSHAL, LG_WHITE), 0}},
      {4, 2, 1, {LG_PIECE(LG_RIDER, LG_WHITE), 0}},
      {6, 2, 2, {LG_PIECE(LG_SOLDIER, LG_WHITE), LG_PIECE(LG_FORTRESS, LG_WHITE)}},
  };
  const board_look *look = board_now();
  char number[2] = {0, 0};
  int16_t x = (int16_t)((LG_SCREEN_WIDTH - COLUMNS * CELL) / 2);
  int16_t y = 42;
  uint8_t i;

  for (i = 0; ui.coordinates == SHOWN && i < COLUMNS; i++) {
    number[0] = (char)('0' + COLUMNS - i);
    lg_text_centered(canvas, &LG_FONT_TEXT, number, (int16_t)(x + i * CELL + CELL / 2), (int16_t)(y - 2), C_DIM);
    if (i >= ROWS) continue;
    number[0] = (char)('1' + i);
    lg_text_centered(canvas, &LG_FONT_TEXT, number, (int16_t)(x + COLUMNS * CELL + 6), (int16_t)(y + i * CELL + 15), C_DIM);
  }
  draw_wood(canvas, x, y, COLUMNS, ROWS);
  /* The Soldier has just moved, and the Knight is picked: it has a square to go to and a tower to take. */
  lg_tint(canvas, (int16_t)(x + 2 * CELL), (int16_t)(y + CELL), CELL, (int16_t)(2 * CELL), look->last, look->last_cover);
  lg_tint(canvas, (int16_t)(x + 4 * CELL), (int16_t)(y + 2 * CELL), CELL, CELL, look->pick, 8);
  draw_lines(canvas, x, y, COLUMNS, ROWS);
  for (i = 0; i < sizeof towers / sizeof towers[0]; i++) draw_tower(canvas, (int16_t)(x + towers[i].column * CELL), (int16_t)(y + towers[i].row * CELL), towers[i].pieces, towers[i].height, ui.visibility == COLOR_ONLY);
  draw_mark(canvas, (int16_t)(x + 3 * CELL), (int16_t)(y + CELL), false, false);
  draw_mark(canvas, (int16_t)(x + 5 * CELL), y, true, true);
}

static void draw_settings(const lg_canvas *top, const lg_canvas *bottom) {
  static const uint16_t hints[PAGES] = {T_TAGLINE, T_COUNT, T_SCREEN_HINT, T_SOUND_HINT};
  const board_look *look;
  const piece_look *pieces;
  const char *label;
  uint8_t page;
  uint8_t side;
  uint8_t setting;
  uint8_t option;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool chosen;

  draw_page(top, bottom);
  draw_bar(top, t(T_SETTINGS));
  draw_sample(top);
  /* Under the corner of a game, what the open page has chosen and a word about it. */
  draw_edged(top, 8, 122, 240, 62, 6, C_BORDER, C_BOX, C_BOX);
  /* The page of the look names the board and, under it, the colors of the pieces. */
  if (ui.page == PAGE_LOOK) label = board_name();
  else label = ui.page == PAGE_GAME ? LG_LANGUAGE_NAMES[ui.language] : t((uint16_t)(ui.page == PAGE_SCREEN ? T_PAGE_NAME + PAGE_SCREEN : T_SOUND_SET_NAME + ui.sound_set));
  lg_text(top, &LG_FONT_HEAD, label, 18, 144, C_BRIGHT);
  draw_wrapped(top, &LG_FONT_TEXT, ui.page == PAGE_LOOK ? pieces_name() : t(hints[ui.page]), 18, 162, 220, C_FONT);

  draw_back_bar(bottom, t(T_SETTINGS), ui.keys && ui.focus == ON_BACK);
  for (page = 0; page < PAGES; page++) {
    page_box(page, &x, &y, &width, &height);
    draw_card(bottom, x, y, width, height, page == ui.page, ui.keys && ui.focus == ON_PAGES && page == ui.page);
    lg_text_centered(bottom, &LG_FONT_BOLD, t((uint16_t)(T_PAGE_NAME + page)), (int16_t)(x + width / 2), (int16_t)(y + 14), page == ui.page ? C_BRIGHT : C_CLEAR);
  }
  for (setting = PAGE_FIRST[ui.page]; setting < page_end(ui.page); setting++) {
    for (option = 0; option < setting_options(setting); option++) {
      setting_box(setting, option, &x, &y, &width, &height);
      if (!option && setting != SET_LANGUAGE) {
        /* A name too long for its place goes on two lines. */
        label = setting_label(setting);
        draw_wrapped(bottom, &LG_FONT_TEXT, label, 6, (int16_t)(y + height / 2 + (lg_text_width(&LG_FONT_TEXT, label) > 86 ? -2 : 4)), 86, C_FONT);
      }
      chosen = setting_get(setting) == option;
      draw_card(bottom, x, y, width, height, chosen, ui.keys && ui.focus == ON_SETTING + setting - PAGE_FIRST[ui.page] && chosen);
      if (setting == SET_BOARD) {
        /* A board shows as a piece of its wood with its lines. */
        look = &LOOKS[option];
        lg_box(bottom, (int16_t)(x + 5), (int16_t)(y + 5), (int16_t)(width - 10), (int16_t)(height - 10), 2, look->board, look->board);
        lg_fill(bottom, (int16_t)(x + width / 2), (int16_t)(y + 5), 1, (int16_t)(height - 10), look->line);
        lg_fill(bottom, (int16_t)(x + 5), (int16_t)(y + height / 2), (int16_t)(width - 10), 1, look->line);
        continue;
      }
      if (setting == SET_COLORS) {
        /* The colors of the pieces show as the two sides, beside each other or, where there is no room, one over the other. */
        pieces = palette_look(option);
        for (side = 0; side < 2; side++) {
          lg_glyph_draw(bottom, &LG_FONT_SHAPES, LG_SHAPE_DISC_TURN, (int16_t)(x + width / 2 + (width > 20 ? side * 14 - 7 : 0)), (int16_t)(y + height / 2 + (width > 20 ? 0 : side * 12 - 6)), pieces->face[side]);
          lg_glyph_draw(bottom, &LG_FONT_SHAPES, LG_SHAPE_RIM_TURN, (int16_t)(x + width / 2 + (width > 20 ? side * 14 - 7 : 0)), (int16_t)(y + height / 2 + (width > 20 ? 0 : side * 12 - 6)), pieces->rim[side]);
        }
        continue;
      }
      label = setting_name(setting, option);
      lg_text_centered(bottom, &LG_FONT_BOLD, label, (int16_t)(x + width / 2), (int16_t)(y + height / 2 + 4), chosen ? C_BRIGHT : C_CLEAR);
    }
  }
}

/* The casual rule options */

static const uint8_t RULE_OPTIONS[RULE_GROUPS] = {3, 2, 4, 2, 2};

static uint8_t rule_options(uint8_t group) { return group < RULE_GROUPS ? RULE_OPTIONS[group] : 1; }

/* The options about the draft are for the modes that have one, and the betrayal's for the one with the Tactician's whole power. */
static bool rule_shown(uint8_t group) {
  if (group <= RULE_AFTER) return ui.mode >= LG_INTERMEDIATE;
  return group != RULE_BETRAYAL || ui.mode == LG_ADVANCED;
}

/* With every piece placed nobody declares done, so how it is declared is not asked. */
static bool rule_open(uint8_t group) { return group != RULE_DONE || ui.rules[RULE_DRAFT] != DRAFT_FULL; }

static uint8_t rules_on(void) {
  uint8_t on = 0;
  uint8_t group;
  for (group = 0; group < RULE_GROUPS; group++) on = (uint8_t)(on + (rule_shown(group) && rule_open(group) && ui.rules[group] ? 1 : 0));
  return on;
}

static void rule_box(uint8_t group, uint8_t option, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  static const int16_t tops[RULE_GROUPS + 1] = {25, 48, 71, 117, 140, 166};
  if (group == RULE_BACK) {
    back_box(x, y, width, height);
    return;
  }
  *x = group == RULE_DRAFT ? (int16_t)(3 + option * 84) : (int16_t)(3 + (option % 2) * 126);
  /* The three ways of the draft are in one row; who moves first after it has four choices, in two rows of two. */
  *y = (int16_t)(tops[group] + (group == RULE_AFTER ? (option / 2) * 23 : 0));
  *width = group == RULE_DRAFT ? 82 : group == RULE_RESET ? 250 : 124;
  *height = 20;
}

static const char *rule_name(uint8_t group, uint8_t option) {
  static const char *const names[RULE_GROUPS][3] = {
      {"create.rules.draftBook", "create.rules.draftFree", "create.rules.draftFull"},
      {"create.rules.doneTurn", "create.rules.doneLast", 0},
      {0, 0, 0},
      {"create.rules.betrayalAll", "create.rules.betrayalPartial", 0},
      {"create.rules.firstWhite", "create.rules.firstDrawn", 0},
  };
  return group == RULE_AFTER ? t((uint16_t)(T_AFTER_SHORT + option)) : site_text(names[group][option]);
}

static const char *rule_help(uint8_t group, uint8_t option) {
  static const char *const helps[RULE_GROUPS][4] = {
      {"create.rules.draftBookHelp", "freeDraftHint", "create.rules.draftFullHelp", 0},
      {"create.rules.doneTurnHelp", "create.rules.doneLastHelp", 0, 0},
      {"create.rules.afterHelp.first", "create.rules.afterHelp.second", "create.rules.afterHelp.finishedFirst", "create.rules.afterHelp.finishedLast"},
      {"create.rules.betrayalAllHelp", "create.rules.betrayalPartialHelp", 0, 0},
      {"create.rules.firstWhiteHelp", "create.rules.firstDrawnHelp", 0, 0},
  };
  return site_text(helps[group][option]);
}

static void draw_rules(const lg_canvas *top, const lg_canvas *bottom) {
  static const char *const titles[RULE_GROUPS] = {"create.rules.draft", "create.rules.done", "create.rules.after", "create.rules.betrayal", "create.rules.first"};
  char line[64];
  uint8_t group;
  uint8_t option;
  uint8_t shown = ui.focus < RULE_GROUPS && rule_shown(ui.focus) ? ui.focus : RULE_FIRST;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool chosen;
  draw_page(top, bottom);
  draw_bar(top, t((uint16_t)(T_MODE_NAME + ui.mode)));
  lg_text(top, &LG_FONT_HEAD, site_text("create.rules.title"), 10, 42, C_BRIGHT);
  draw_wrapped(top, &LG_FONT_TEXT, site_text("create.rules.intro"), 10, 58, 238, C_FONT);
  /* What the option the buttons are on, or the last one touched, does: its name, the choice made and what that means. */
  draw_edged(top, 6, 110, 244, 78, 6, C_BORDER, C_BOX, C_BOX);
  x = lg_text(top, &LG_FONT_BOLD, site_text(titles[shown]), 14, 126, C_FONT);
  write_text(write_text(line, ": "), rule_name(shown, ui.rules[shown]));
  lg_text(top, &LG_FONT_BOLD, line, x, 126, ui.rules[shown] ? C_GOLD : C_BRIGHT);
  draw_wrapped(top, &LG_FONT_TEXT, rule_help(shown, ui.rules[shown]), 14, 142, 228, C_FONT);

  draw_back_bar(bottom, site_text("create.rules.title"), ui.keys && ui.focus == RULE_BACK);
  for (group = 0; group < RULE_GROUPS; group++) {
    if (!rule_shown(group)) continue;
    for (option = 0; option < rule_options(group); option++) {
      rule_box(group, option, &x, &y, &width, &height);
      chosen = ui.rules[group] == option && rule_open(group);
      draw_card(bottom, x, y, width, height, chosen, ui.keys && ui.focus == group && ui.rules[group] == option);
      lg_text_centered(bottom, &LG_FONT_TEXT, rule_name(group, option), (int16_t)(x + width / 2), (int16_t)(y + 14), !rule_open(group) ? C_DIM : chosen ? C_BRIGHT : C_CLEAR);
    }
  }
  rule_box(RULE_RESET, 0, &x, &y, &width, &height);
  draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, site_text("create.rules.reset"), rules_on() ? METAL : OFF, ui.keys && ui.focus == RULE_RESET);
}

static void open_rules(void) {
  ui.screen = LG_SCREEN_RULES;
  for (ui.focus = 0; !rule_shown(ui.focus); ui.focus++) {}
}

static void choose_rule(uint8_t group, uint8_t option) {
  ui.focus = group;
  if (group == RULE_BACK) {
    ui.screen = LG_SCREEN_SETUP;
    ui.focus = SETUP_RULES;
  } else if (group == RULE_RESET) {
    memset(ui.rules, 0, sizeof ui.rules);
  } else if (group < RULE_GROUPS && rule_open(group)) {
    ui.rules[group] = option;
  }
}

static void rules_key(uint8_t key) {
  uint8_t options = rule_options(ui.focus);
  if (key == LG_KEY_B || key == LG_KEY_START) {
    choose_rule(RULE_BACK, 0);
  } else if (key == LG_KEY_UP || key == LG_KEY_DOWN) {
    do {
      ui.focus = (uint8_t)((ui.focus + (key == LG_KEY_DOWN ? 1 : RULE_PLACES - 1)) % RULE_PLACES);
    } while (ui.focus < RULE_GROUPS && !rule_shown(ui.focus));
  } else if (ui.focus >= RULE_GROUPS) {
    if (key == LG_KEY_A) choose_rule(ui.focus, 0);
  } else if (key == LG_KEY_RIGHT || key == LG_KEY_A) {
    choose_rule(ui.focus, (uint8_t)((ui.rules[ui.focus] + 1) % options));
  } else if (key == LG_KEY_LEFT) {
    choose_rule(ui.focus, (uint8_t)((ui.rules[ui.focus] + options - 1) % options));
  }
}

/* Setup */

static uint8_t options_of(uint8_t group) { return group == SETUP_MODE ? 4 : group == SETUP_LEVEL ? LG_PLAY_LEVELS : group >= SETUP_PLAY ? 1 : 3; }

static uint8_t *chosen_of(uint8_t group) { return group == SETUP_MODE ? &ui.mode : group == SETUP_LEVEL ? &ui.level : &ui.side; }

/* Between two people there is no level and no side to choose. */
static bool group_shown(uint8_t group) {
  /* From a position the mode is the position's, and the casual rules are no choice. */
  if (ui.custom && (group == SETUP_MODE || group == SETUP_RULES)) return false;
  return !ui.two || (group != SETUP_LEVEL && group != SETUP_SIDE);
}

/* Where an option of the setup is on the lower screen. */
static void option_box(uint8_t group, uint8_t option, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  if (group == SETUP_MODE) {
    *x = (int16_t)(3 + (option % 2) * 126);
    *y = (int16_t)(25 + (option / 2) * 26);
    *width = 124;
    *height = 23;
  } else if (group == SETUP_LEVEL) {
    *x = (int16_t)(3 + option * 50);
    *y = 80;
    *width = 48;
    *height = 32;
  } else if (group == SETUP_SIDE) {
    *x = (int16_t)(3 + option * 84);
    *y = 117;
    *width = 82;
    *height = 24;
  } else if (group == SETUP_PLAY) {
    *x = 3;
    *y = 148;
    *width = 168;
    *height = 40;
  } else if (group == SETUP_RULES) {
    *x = 174;
    *y = 148;
    *width = 79;
    *height = 40;
  } else {
    back_box(x, y, width, height);
  }
}

static void draw_setup(const lg_canvas *top, const lg_canvas *bottom) {
  char text[48];
  char *end;
  uint8_t group;
  uint8_t option;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool chosen;
  bool focused;

  draw_page(top, bottom);
  draw_bar(top, "");
  draw_edged(top, 8, 30, 240, 70, 6, C_BORDER, C_BOX, C_BOX);
  lg_text(top, &LG_FONT_HEAD, t(ui.custom ? T_PLAY_FROM_HERE : (uint16_t)(T_MODE_NAME + ui.mode)), 18, 52, C_BRIGHT);
  draw_wrapped(top, &LG_FONT_TEXT, t(ui.custom ? T_FROM_POSITION : (uint16_t)(T_MODE_ABOUT + ui.mode)), 18, 70, 220, C_FONT);
  if (!ui.two) {
    draw_edged(top, 8, 108, 240, 56, 6, C_BORDER, C_BOX, C_BOX);
    end = text;
    memcpy(end, t(T_LEVEL), strlen(t(T_LEVEL)));
    end += strlen(t(T_LEVEL));
    *end++ = ' ';
    *end++ = (char)('1' + ui.level);
    *end++ = ':';
    *end++ = ' ';
    *end = 0;
    x = lg_text(top, &LG_FONT_HEAD, text, 18, 130, C_BRIGHT);
    lg_text(top, &LG_FONT_HEAD, t((uint16_t)(T_LEVEL_NAME + ui.level)), x, 130, C_BRIGHT);
    lg_text(top, &LG_FONT_TEXT, t((uint16_t)(T_LEVEL_HINT + ui.level)), 18, 148, C_FONT);
  }

  draw_back_bar(bottom, t(ui.two ? T_TWO_PLAYERS : T_AGAINST_COMPUTER), ui.keys && ui.focus == SETUP_BACK);
  for (group = SETUP_MODE; group <= SETUP_SIDE; group++) {
    if (!group_shown(group)) continue;
    for (option = 0; option < options_of(group); option++) {
      option_box(group, option, &x, &y, &width, &height);
      chosen = *chosen_of(group) == option;
      focused = ui.keys && ui.focus == group && chosen;
      draw_card(bottom, x, y, width, height, chosen, focused);
      if (group == SETUP_MODE) {
        lg_text_centered(bottom, &LG_FONT_BOLD, t((uint16_t)(T_MODE_NAME + option)), (int16_t)(x + width / 2), (int16_t)(y + 16), chosen ? C_BRIGHT : C_CLEAR);
      } else if (group == SETUP_LEVEL) {
        text[0] = (char)('1' + option);
        text[1] = 0;
        /* Five of them leave room for the number alone: the upper screen has the name of the chosen one and what it does. */
        lg_text_centered(bottom, &LG_FONT_HEAD, text, (int16_t)(x + width / 2), (int16_t)(y + 21), chosen ? C_BRIGHT : C_CLEAR);
      } else {
        /* The side with its color beside its name, and both colors for the one left to chance. */
        if (option != LG_BLACK) draw_turn_disc(bottom, (int16_t)(x + (option == SIDE_RANDOM ? 8 : 12)), (int16_t)(y + 12), LG_WHITE);
        if (option != LG_WHITE) draw_turn_disc(bottom, (int16_t)(x + (option == SIDE_RANDOM ? 14 : 12)), (int16_t)(y + 12), LG_BLACK);
        lg_text(bottom, &LG_FONT_BOLD, t((uint16_t)(T_WHITE + option)), (int16_t)(x + 22), (int16_t)(y + 16), chosen ? C_BRIGHT : C_CLEAR);
      }
    }
  }
  option_box(SETUP_PLAY, 0, &x, &y, &width, &height);
  draw_button(bottom, x, y, width, height, &LG_FONT_HEAD, t(T_PLAY), PRIMARY, ui.keys && ui.focus == SETUP_PLAY);
  if (!group_shown(SETUP_RULES)) return;
  option_box(SETUP_RULES, 0, &x, &y, &width, &height);
  draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, t(T_RULES), METAL, ui.keys && ui.focus == SETUP_RULES);
  /* A game that will not be by the rulebook says so before it starts. */
  if (rules_on()) {
    write_with(text, t(T_RULES_ON), rules_on(), 0);
    lg_text(top, &LG_FONT_BOLD, text, 18, 182, C_GOLD);
  }
}

/* Game */

/* The position a game from the analysis board starts from, and whether the game being played started from one. */
static lg_position custom_start;
static bool game_custom;

void clear_log(void) { ui.logged_count = 0; }

static void log_move(const lg_rulebook *parts, uint8_t color, uint16_t number) {
  if (ui.logged_count == LOG_LINES) {
    memmove(&ui.log[0], &ui.log[1], sizeof ui.log[0] * (LOG_LINES - 1));
    ui.logged_count--;
  }
  memcpy(&ui.log[ui.logged_count].parts, parts, sizeof *parts);
  ui.log[ui.logged_count].color = color;
  ui.log[ui.logged_count].number = number;
  ui.logged_count++;
}

static void log_last(void) {
  if (ui.play->moved) log_move(&ui.play->last_parts, ui.play->last_color, ui.play->recorded);
}

/*
 * What the person did to win the game that has just ended, as the site counts two of its achievements: a betrayal on
 * the way, and the mate given by the Ninja. The site counts them in rated games between two accounts; a console has
 * neither, so here they count against the computer, in a game from the usual start, which a position set up to win
 * at once is not.
 */
uint8_t lg_ui_feats_of(const lg_play *play) {
  const lg_game *game = &play->game;
  const lg_position *position = &game->position;
  uint8_t earned = 0;
  uint16_t i;
  if (game->outcome != LG_MATE && game->outcome != LG_CAPTURE) return 0;
  if (game->outcome == LG_MATE && play->moved) {
    if (play->last.kind == LG_DROP && play->last.from == LG_SPY) earned |= 1 << FEAT_SHADOW;
    if (play->last.kind == LG_MOVE && LG_ROLE_OF(position->board[play->last.to][position->height[play->last.to] - 1]) == LG_SPY) earned |= 1 << FEAT_SHADOW;
  }
  memcpy(&scratch, &play->start, sizeof scratch);
  for (i = 0; !play->record_lost && i < play->recorded; i++) {
    if (scratch.turn == game->winner && play->record[i].kind != LG_DONE && LG_BETRAYS_OF(&play->record[i])) earned |= 1 << FEAT_TRAITOR;
    lg_apply(&scratch, &play->record[i]);
  }
  return earned;
}

static void earn(void) {
  uint8_t earned;
  if (ui.play != &game_play || game_custom || two_players() || game_play.game.winner != ui.bottom) return;
  earned = lg_ui_feats_of(&game_play);
  ui.earned = (uint8_t)(earned & ~ui.feats);
  ui.feats |= earned;
}

/*
 * A move was played: it joins the last moves and is heard as the site has it, the end of the game before a check, and
 * a check before a capture or a plain move.
 */
static void moved(void) {
  const lg_game *game = &ui.play->game;
  if (ui.screen == LG_SCREEN_PUZZLE) {
    puzzle_moved();
    return;
  }
  if (learn_board()) {
    learn_moved();
    return;
  }
  log_last();
  if (game->outcome != LG_ONGOING) earn();
  if (game->outcome == LG_MATE || game->outcome == LG_CAPTURE) {
    play_sound(two_players() || game->winner == ui.bottom ? LG_SOUND_VICTORY : LG_SOUND_DEFEAT);
  } else if (game->outcome != LG_ONGOING) {
    play_sound(LG_SOUND_DRAW);
  } else if (game->position.phase == LG_PLAY && lg_marshal_attacked(&game->position, game->position.turn)) {
    play_sound(LG_SOUND_CHECK);
  } else {
    play_sound(ui.play->last.kind == LG_MOVE && LG_ACTION_OF(&ui.play->last) == LG_ACT_CAPTURE ? LG_SOUND_CAPTURE : LG_SOUND_MOVE);
  }
  learn_played();
  analysis_played();
}

/* After taking back, the last moves are read again from the record: they were legal, so they are only applied. */
void log_again(void) {
  lg_rulebook parts;
  uint16_t i;
  uint8_t color;
  clear_log();
  memcpy(&scratch, &ui.play->start, sizeof scratch);
  for (i = 0; i < ui.play->recorded; i++) {
    color = scratch.turn;
    if (i + LOG_LINES >= ui.play->recorded) {
      lg_rulebook_parts(&scratch, &ui.play->record[i], &parts);
      log_move(&parts, color, (uint16_t)(i + 1));
    }
    lg_apply(&scratch, &ui.play->record[i]);
  }
}

/* Going through the game's moves */

/* Whether the game on the screen has moves to go through: one of its own, past its draft, with all of them recorded. */
static bool can_review(void) {
  return ui.screen == LG_SCREEN_GAME && ui.play == &game_play && game_play.recorded && !game_play.record_lost && game_play.game.position.phase == LG_PLAY;
}

/*
 * The board as it was after so many moves of the game, with the move that led there shown as the last one, and the
 * moves around it listed. The game itself stays as it is: the board shows a position of its own.
 */
static void review_show(uint16_t ply) {
  lg_rulebook parts;
  uint16_t first = (uint16_t)(ply > 3 ? ply - 3 : 0);
  uint16_t i;
  uint8_t color;
  if (first + LOG_LINES > game_play.recorded) first = (uint16_t)(game_play.recorded > LOG_LINES ? game_play.recorded - LOG_LINES : 0);
  ui.review = true;
  ui.review_ply = ply;
  ui.play = &puzzle_play;
  clear_log();
  memcpy(&scratch, &game_play.start, sizeof scratch);
  if (!ply) lg_play_study(ui.play, &scratch);
  for (i = 0; i < game_play.recorded && (i < ply || i < first + LOG_LINES); i++) {
    color = scratch.turn;
    if (i + 1 == ply) lg_play_study(ui.play, &scratch);
    if (i >= first && i < first + LOG_LINES) {
      lg_rulebook_parts(&scratch, &game_play.record[i], &parts);
      log_move(&parts, color, (uint16_t)(i + 1));
    }
    lg_apply(&scratch, &game_play.record[i]);
  }
  if (ply) lg_play_move(ui.play, &game_play.record[ply - 1]);
}

static void leave_review(void) {
  if (!ui.review) return;
  ui.review = false;
  ui.play = &game_play;
  log_again();
}

/* The ways to go through the moves: one back, one on, the start and the end. */
enum { REVIEW_BACK, REVIEW_ON, REVIEW_START, REVIEW_END };

static void review_step(uint8_t way) {
  uint16_t ply = ui.review_ply;
  if (way == REVIEW_BACK && ply) ply--;
  else if (way == REVIEW_ON && ply < game_play.recorded) ply++;
  else if (way == REVIEW_START) ply = 0;
  else if (way == REVIEW_END) ply = game_play.recorded;
  if (ply != ui.review_ply) review_show(ply);
}

void setup_from(const lg_position *position) {
  memcpy(&custom_start, position, sizeof custom_start);
  ui.custom = true;
  ui.two = false;
  ui.screen = LG_SCREEN_SETUP;
  ui.focus = SETUP_PLAY;
}

static void start_game(void) {
  uint8_t level = (uint8_t)(ui.level + 1);
  uint8_t person = ui.side == SIDE_RANDOM ? (uint8_t)((ui.frames >> 1) & 1) : ui.side;
  uint8_t options = 0;
  /* Never 0, which the computer's chance does not take as a seed. */
  lg_ai_seed((uint16_t)((ui.seed + ui.frames * 31) | 1));
  /* White moves first, as on the site, unless who starts is drawn; the other casual options are the setup's. */
  if (rule_shown(RULE_DRAFT) && ui.rules[RULE_DRAFT] == DRAFT_FREE) options |= LG_FREE_DRAFT;
  if (rule_shown(RULE_DRAFT) && ui.rules[RULE_DRAFT] == DRAFT_FULL) options |= LG_FULL_DRAFT;
  if (rule_shown(RULE_DONE) && rule_open(RULE_DONE) && ui.rules[RULE_DONE]) options |= LG_DONE_WITH_LAST;
  if (rule_shown(RULE_BETRAYAL) && ui.rules[RULE_BETRAYAL]) options |= LG_PARTIAL_BETRAYAL;
  lg_setup(&scratch, ui.mode, ui.rules[RULE_FIRST] ? (uint8_t)((ui.frames >> 2) & 1) : LG_WHITE, options, rule_shown(RULE_AFTER) ? ui.rules[RULE_AFTER] : LG_AFTER_FIRST);
  if (ui.custom) memcpy(&scratch, &custom_start, sizeof scratch);
  game_custom = ui.custom;
  ui.earned = 0;
  ui.play = &game_play;
  ui.review = false;
  ui.pending = false;
  lg_play_start(ui.play, &scratch, ui.two || person == LG_WHITE ? 0 : level, ui.two || person == LG_BLACK ? 0 : level);
  ui.bottom = ui.two ? LG_WHITE : person;
  ui.cursor = LG_SQUARE(4, ui.bottom == LG_WHITE ? 2 : 6);
  ui.started = true;
  ui.screen = LG_SCREEN_GAME;
  ui.overlay = OVER_NONE;
  ui.thinking = false;
  clear_log();
}

/* Back into the game that was not over, with the setup on what it is, so that playing again plays the same. */
static void continue_game(void) {
  if (!unfinished()) return;
  ui.play = &game_play;
  ui.review = false;
  ui.pending = false;
  ui.earned = 0;
  ui.custom = game_custom;
  ui.two = two_players();
  ui.bottom = ui.play->computer[LG_WHITE] ? LG_BLACK : LG_WHITE;
  ui.mode = ui.play->game.position.mode;
  if (!ui.two) {
    ui.level = (uint8_t)(ui.play->computer[LG_WHITE] + ui.play->computer[LG_BLACK] - 1);
    ui.side = ui.bottom;
  }
  ui.screen = LG_SCREEN_GAME;
  ui.overlay = OVER_NONE;
  ui.thinking = false;
  lg_play_unpick(ui.play);
  log_again();
}

void square_place(uint8_t square, int16_t *x, int16_t *y) {
  uint8_t file = lg_file_of[square];
  uint8_t rank = lg_rank_of[square];
  bool turned = ui.bottom == LG_BLACK;
  *x = (int16_t)(BOARD_X + (turned ? LG_BOARD_SIZE - 1 - file : file) * CELL);
  *y = (int16_t)(BOARD_Y + (turned ? rank : LG_BOARD_SIZE - 1 - rank) * CELL);
}

uint8_t square_at(int16_t x, int16_t y) {
  uint8_t column;
  uint8_t row;
  bool turned = ui.bottom == LG_BLACK;
  if (x < BOARD_X || y < BOARD_Y || x >= BOARD_X + BOARD_SIZE || y >= BOARD_Y + BOARD_SIZE) return LG_NO_SQUARE;
  column = (uint8_t)((x - BOARD_X) / CELL);
  row = (uint8_t)((y - BOARD_Y) / CELL);
  return LG_SQUARE(turned ? LG_BOARD_SIZE - 1 - column : column, turned ? row : LG_BOARD_SIZE - 1 - row);
}

/* The roles a hand has fill its places in their order, so a place is told by how many come before. */
static void hand_place(uint8_t place, int16_t *x, int16_t *y) {
  *x = (int16_t)(HAND_X + (place % 2) * HAND_CELL_WIDTH);
  *y = (int16_t)(HAND_Y + (place / 2) * HAND_CELL_HEIGHT);
}

static uint8_t place_of(const uint8_t *hand, uint8_t role) {
  uint8_t place = 0;
  uint8_t before;
  for (before = 0; before < role; before++) place = (uint8_t)(place + (hand[before] ? 1 : 0));
  return place;
}

static uint8_t role_at(const uint8_t *hand, uint8_t place) {
  uint8_t role;
  for (role = 0; role < LG_ROLES; role++) {
    if (!hand[role]) continue;
    if (!place) return role;
    place--;
  }
  return LG_ROLES;
}

/* Done has its button in a draft, unless nobody declares it or it is declared with a piece, which is a choice of the move. */
static bool done_offered(void) {
  const lg_position *position = &ui.play->game.position;
  return ui.play->game.outcome == LG_ONGOING && position->phase == LG_DRAFT && !(position->options & (LG_FULL_DRAFT | LG_DONE_WITH_LAST));
}

static bool done_allowed(void) { return lg_play_person_to_move(ui.play) && lg_can_declare_done(&ui.play->game.position); }

void draw_board(const lg_canvas *canvas) {
  const lg_position *position = &ui.play->game.position;
  uint8_t unseen = hidden();
  const board_look *look = board_now();
  char number[2] = {0, 0};
  uint8_t square;
  uint8_t i;
  uint8_t marks;
  int16_t x;
  int16_t y;
  bool turned = ui.bottom == LG_BLACK;

  for (i = 0; ui.coordinates == SHOWN && i < LG_BOARD_SIZE; i++) {
    number[0] = (char)('0' + (turned ? i + 1 : LG_BOARD_SIZE - i));
    lg_text_centered(canvas, &LG_FONT_TEXT, number, (int16_t)(BOARD_X + i * CELL + CELL / 2), 10, C_DIM);
    number[0] = (char)('0' + (turned ? LG_BOARD_SIZE - i : i + 1));
    lg_text_centered(canvas, &LG_FONT_TEXT, number, (int16_t)(BOARD_X + BOARD_SIZE + 6), (int16_t)(BOARD_Y + i * CELL + 15), C_DIM);
  }
  draw_wood(canvas, BOARD_X, BOARD_Y, LG_BOARD_SIZE, LG_BOARD_SIZE);

  if (ui.play->moved && ui.play->last.kind != LG_DONE) {
    square_place(ui.play->last.to, &x, &y);
    lg_tint(canvas, x, y, CELL, CELL, look->last, look->last_cover);
    if (ui.play->last.kind == LG_MOVE) {
      square_place(ui.play->last.from, &x, &y);
      lg_tint(canvas, x, y, CELL, CELL, look->last, look->last_cover);
    }
  }
  /* With nothing of the pieces shown, a check is said on the upper screen and not marked here. */
  if (unseen != INVISIBLE && position->phase == LG_PLAY && position->marshal[position->turn] != LG_NO_SQUARE && lg_marshal_attacked(position, position->turn)) {
    square_place(position->marshal[position->turn], &x, &y);
    lg_tint(canvas, x, y, CELL, CELL, C_RED, 10);
  }
  if (ui.play->pick == LG_PICK_SQUARE) {
    square_place(ui.play->picked, &x, &y);
    lg_tint(canvas, x, y, CELL, CELL, look->pick, 8);
  }
  draw_lines(canvas, BOARD_X, BOARD_Y, LG_BOARD_SIZE, LG_BOARD_SIZE);

  for (square = 0; square < LG_SQUARES; square++) {
    square_place(square, &x, &y);
    if (unseen != INVISIBLE) draw_tower(canvas, x, y, position->board[square], position->height[square], unseen == COLOR_ONLY);
    marks = ui.play->marks[square];
    /* Unseen, every square the pick can go to looks like an empty one. */
    if (marks) draw_mark(canvas, x, y, unseen != INVISIBLE && position->height[square] != 0, unseen != INVISIBLE && (marks & LG_MARK_CAPTURE) != 0);
  }
  learn_marks(canvas);
  analysis_marks(canvas);
  if (ui.keys) {
    square_place(ui.cursor, &x, &y);
    lg_frame(canvas, x, y, CELL + 1, CELL + 1, C_PRIMARY);
    lg_frame(canvas, (int16_t)(x + 1), (int16_t)(y + 1), CELL - 1, CELL - 1, C_PRIMARY);
  }
}

void draw_hand(const lg_canvas *canvas) {
  const uint8_t *hand = ui.play->game.position.hands[near_color()];
  char count[4];
  uint8_t role;
  uint8_t kind;
  int16_t x;
  int16_t y;
  lg_fill(canvas, HAND_X, 0, LG_SCREEN_WIDTH - HAND_X, LG_SCREEN_HEIGHT, C_BOX);
  for (role = 0; role < LG_ROLES; role++) {
    if (!hand[role]) continue;
    hand_place(place_of(hand, role), &x, &y);
    if (ui.play->pick == LG_PICK_HAND && ui.play->picked == role) draw_edged(canvas, x, y, HAND_CELL_WIDTH, HAND_CELL_HEIGHT, 4, C_PRIMARY, C_CHOSEN, C_CHOSEN);
    draw_piece(canvas, (int16_t)(x + 11), (int16_t)(y + 11), LG_PIECE(role, near_color()), IN_HAND, false);
    write_number(count, hand[role]);
    lg_text(canvas, &LG_FONT_BOLD, count, (int16_t)(x + 23), (int16_t)(y + 15), C_BRIGHT);
  }
  if (ui.pending) {
    draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_TEXT, t(T_CONFIRM_MOVE), PRIMARY, false);
  } else if (ui.screen == LG_SCREEN_PUZZLE) {
    /* Where a game has "done", a puzzle has what can be done with it now. */
    if (puzzle_action() != T_COUNT) draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(puzzle_action()), puzzle_action() == T_SOLUTION || puzzle_action() == T_SKIP ? METAL : PRIMARY, false);
  } else if (learn_action(&kind) != T_COUNT) {
    draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(learn_action(&kind)), kind, false);
  } else if (analysis_action(&kind) != T_COUNT) {
    draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(analysis_action(&kind)), kind, false);
  } else if (ui.review) {
    draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(T_BACK_TO_GAME), PRIMARY, false);
  } else if (done_offered() && !learn_board()) {
    draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(T_DONE), done_allowed() ? PRIMARY : OFF, false);
  } else if (can_review()) {
    /* Past the draft the same place leads to the game's moves, one by one. */
    draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(T_MOVES), METAL, false);
  }
  draw_button(canvas, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(ui.pending ? T_CANCEL : T_MENU), METAL, false);
}

static uint16_t choice_text(const lg_move *move) {
  if (move->kind == LG_DROP) return LG_BETRAYS_OF(move) ? T_PLACE_BETRAY : T_PLACE;
  if (LG_ACTION_OF(move) == LG_ACT_CAPTURE) return T_CAPTURE;
  if (LG_ACTION_OF(move) == LG_ACT_STACK) return LG_BETRAYS_OF(move) ? T_STACK_BETRAY : T_STACK;
  return T_MOVE;
}

static uint8_t overlay_items(void) { return ui.overlay == OVER_MENU ? MENU_ITEMS : ui.overlay == OVER_PUZZLE || ui.overlay == OVER_LEARN ? ui.menu_count : (uint8_t)(ui.play->choice_count + 1); }

/* The item that closes what is open and changes nothing: the first of a menu, the last of a choice. */
static uint8_t overlay_way_out(void) { return ui.overlay == OVER_CHOICE ? ui.play->choice_count : 0; }

static int16_t overlay_top(void) { return (int16_t)((LG_SCREEN_HEIGHT - overlay_items() * MENU_ROW - 10) / 2); }

static bool item_enabled(uint8_t item) {
  return ui.overlay != OVER_MENU || item != MENU_TAKE_BACK || lg_play_can_take_back(ui.play);
}

static const char *item_text(uint8_t item) {
  static const uint16_t menu[MENU_ITEMS] = {T_RESUME, T_TAKE_BACK, T_ANALYZE, T_PLAY_AGAIN, T_NEW_GAME};
  static const uint16_t of_puzzle[PM_ITEMS] = {T_BACK_TO_PUZZLE, T_START_OVER, T_SEE_SOLUTION, T_LEAVE};
  static char label[64];
  const lg_move *move;
  char *end;
  uint8_t level;
  bool first = true;
  if (ui.overlay == OVER_MENU) return t(menu[item]);
  if (ui.overlay == OVER_PUZZLE) return t(of_puzzle[ui.menu[item]]);
  if (ui.overlay == OVER_LEARN) return analysis_item(ui.menu[item]) ? analysis_item(ui.menu[item]) : t(ui.menu[item]);
  if (item >= ui.play->choice_count) return t(T_CANCEL);
  /* A placement that declares done with it says so, and a betrayal of some pieces only names their levels. */
  move = &ui.play->choices[item];
  end = write_text(label, t(choice_text(move)));
  if (ui.play->game.position.options & LG_PARTIAL_BETRAYAL) {
    for (level = 0; level < LG_MAX_HEIGHT; level++) {
      if (!(LG_BETRAYS_OF(move) & (1 << level))) continue;
      *end++ = first ? ' ' : '+';
      *end++ = (char)('1' + level);
      first = false;
    }
    *end = 0;
  }
  if (LG_WITH_DONE(move)) {
    end = write_text(end, " + ");
    write_text(end, t(T_DONE));
  }
  return label;
}

void draw_overlay(const lg_canvas *canvas) {
  int16_t top = overlay_top();
  uint8_t item;
  uint8_t kind;
  lg_tint(canvas, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_PAGE, 10);
  draw_edged(canvas, MENU_X, top, MENU_WIDTH, (int16_t)(overlay_items() * MENU_ROW + 10), 7, C_BORDER, C_BOX, C_BOX);
  for (item = 0; item < overlay_items(); item++) {
    /* The way back to the game is the button that goes on; the last of a choice gives it up. */
    kind = !item_enabled(item) ? OFF : ui.overlay != OVER_CHOICE && item == MENU_RESUME ? PRIMARY : METAL;
    draw_button(canvas, MENU_X + 8, (int16_t)(top + 7 + item * MENU_ROW), MENU_WIDTH - 16, MENU_ROW - 4, &LG_FONT_BOLD, item_text(item), kind, ui.keys && ui.item == item);
  }
}

#define NOTATION_WIDTH 100

/* A text cut to a width, its end told by three dots, where what is written has as many bytes and three more. */
static void cut_to(const lg_font *font, char *text, int16_t width) {
  size_t length = strlen(text);
  while (length && lg_text_width(font, text) > width) {
    do length--;
    while (length && ((uint8_t)text[length] & 0xC0) == 0x80);
    memcpy(text + length, "\xE2\x80\xA6", 4);
  }
}

/*
 * A move with the piece by its name, as the site's move list writes it: the marks come before the name ("+" from the
 * hand, a cross for a capture, two arrows for a betrayal), so they stay when the end is cut.
 */
static void named_move(char *out, const lg_rulebook *parts) {
  char key[40];
  char name[40];
  char *end = out;
  if (!parts->level) {
    write_text(out, t(T_DONE));
    return;
  }
  *end++ = (char)('0' + parts->column);
  *end++ = '-';
  *end++ = (char)('0' + parts->row);
  *end++ = '-';
  *end++ = (char)('0' + parts->level);
  *end++ = ' ';
  if (parts->drop) *end++ = '+';
  if (parts->capture) end = write_text(end, "\xC3\x97");
  if (parts->betray) end = write_text(end, "\xE2\x87\x84");
  if (ui.names) {
    end = write_text(end, JAPANESE_NAMES[parts->role]);
  } else {
    write_text(write_text(key, "pieces.short."), LG_ROLE_KEYS[parts->role]);
    lg_learn_text(key, ui.language, name, sizeof name);
    end = write_text(end, name);
  }
  if (parts->with_done) write_text(write_text(end, " \xC2\xB7 "), t(T_DONE));
}

/* A move as the rulebook writes it: the square and the level, the kanji of the piece and the marks. */
void draw_notation(const lg_canvas *canvas, const lg_rulebook *parts, int16_t x, int16_t y, lg_color color) {
  char text[96];
  if (ui.notation) {
    named_move(text, parts);
    cut_to(&LG_FONT_TEXT, text, NOTATION_WIDTH);
    lg_text(canvas, &LG_FONT_TEXT, text, x, y, color);
    return;
  }
  if (!parts->level) {
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_DONE_1, (int16_t)(x + 6), (int16_t)(y - 4), color);
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_DONE_2, (int16_t)(x + 18), (int16_t)(y - 4), color);
    return;
  }
  text[0] = (char)('0' + parts->column);
  text[1] = '-';
  text[2] = (char)('0' + parts->row);
  text[3] = '-';
  text[4] = (char)('0' + parts->level);
  text[5] = 0;
  x = (int16_t)(lg_text(canvas, &LG_FONT_TEXT, text, x, y, color) + 10);
  lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI[parts->role], x, (int16_t)(y - 4), color);
  x = (int16_t)(x + 12);
  if (parts->drop) {
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_PLACED, x, (int16_t)(y - 4), color);
    x = (int16_t)(x + 12);
  }
  if (parts->capture) {
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_TAKES, x, (int16_t)(y - 4), color);
    x = (int16_t)(x + 12);
  }
  if (parts->betray) {
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_BETRAYS, x, (int16_t)(y - 4), color);
    x = (int16_t)(x + 12);
  }
  if (parts->with_done) {
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_DONE_1, (int16_t)(x + 4), (int16_t)(y - 4), color);
    lg_glyph_draw(canvas, &LG_FONT_KANJI_SMALL, KANJI_DONE_2, (int16_t)(x + 16), (int16_t)(y - 4), color);
  }
}

static void draw_status(const lg_canvas *canvas) {
  const lg_game *game = &ui.play->game;
  const lg_position *position = &game->position;
  uint16_t first;
  uint16_t second = T_COUNT;
  lg_color second_color = C_DIM;
  int16_t x;
  bool check = position->phase == LG_PLAY && lg_marshal_attacked(position, position->turn);

  if (learn_status(canvas)) return;
  if (ui.review) {
    /* Whose move the board shows, and which one it is among the game's. */
    char line[48];
    if (ui.review_ply) draw_turn_disc(canvas, 12, 32, ui.play->last_color);
    write_with(line, t(T_MOVE_OF), ui.review_ply, game_play.recorded);
    lg_text(canvas, &LG_FONT_BOLD, line, 24, 36, C_BRIGHT);
    if (check) lg_text(canvas, &LG_FONT_BOLD, t(T_CHECK), (int16_t)(34 + lg_text_width(&LG_FONT_BOLD, line)), 36, C_RED);
    return;
  }
  if (game->outcome == LG_ONGOING) {
    if (lg_play_computer_to_move(ui.play)) first = T_THINKING;
    else first = two_players() ? (position->turn == LG_WHITE ? T_WHITE_TO_MOVE : T_BLACK_TO_MOVE) : T_YOUR_TURN;
    if (position->phase == LG_DRAFT) second = lg_play_person_to_move(ui.play) && position->hands[position->turn][LG_MARSHAL] ? T_MARSHAL_FIRST : T_DRAFT;
    else if (ui.play->record_lost) second = T_LONG_GAME;
    else if (ui.play->recorded < 2 && ui.play->pick == LG_PICK_NONE) second = T_HINT_PICK;
  } else {
    second_color = C_GOOD;
    if (game->outcome == LG_MATE) {
      first = check ? T_MATE : T_NO_MOVE;
      second = game->winner == LG_WHITE ? T_WHITE_WINS : T_BLACK_WINS;
    } else if (game->outcome == LG_CAPTURE) {
      first = T_CAPTURED;
      second = game->winner == LG_WHITE ? T_WHITE_WINS : T_BLACK_WINS;
    } else {
      first = game->outcome == LG_REPETITION ? T_REPETITION : T_INSUFFICIENT;
      second = T_DRAW;
    }
  }
  draw_turn_disc(canvas, 12, 32, position->turn);
  x = lg_text(canvas, &LG_FONT_BOLD, t(first), 24, 36, C_BRIGHT);
  if (check && game->outcome == LG_ONGOING) lg_text(canvas, &LG_FONT_BOLD, t(T_CHECK), (int16_t)(x + 10), 36, C_RED);
  if (second != T_COUNT) lg_text(canvas, &LG_FONT_TEXT, t(second), 24, 50, second_color);
  /* An achievement the game has just earned, by the site's name for it, at the end of the line. */
  if (ui.earned && ui.play == &game_play) {
    const char *name = feat_title(ui.earned & (1 << FEAT_SHADOW) ? FEAT_SHADOW : FEAT_TRAITOR);
    lg_text(canvas, &LG_FONT_BOLD, name, (int16_t)(246 - lg_text_width(&LG_FONT_BOLD, name)), 36, C_GOLD);
    lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_STAR, (int16_t)(238 - lg_text_width(&LG_FONT_BOLD, name)), 32, C_GOLD);
  }
}

/* The hand of the side that is not on the lower screen: the roles it still has, in two rows. */
static void draw_far_hand(const lg_canvas *canvas) {
  uint8_t color = near_color() == LG_WHITE ? LG_BLACK : LG_WHITE;
  const uint8_t *hand = ui.play->game.position.hands[color];
  char count[4];
  uint8_t role;
  uint8_t shown = 0;
  int16_t x;
  int16_t y;
  for (role = 0; role < LG_ROLES; role++) {
    if (!hand[role]) continue;
    x = (int16_t)(14 + (shown % 8) * 31);
    y = (int16_t)(66 + (shown / 8) * 21);
    draw_piece(canvas, x, y, LG_PIECE(role, color), IN_HAND, false);
    write_number(count, hand[role]);
    lg_text(canvas, &LG_FONT_TEXT, count, (int16_t)(x + 12), (int16_t)(y + 4), C_FONT);
    shown++;
  }
}

/* Where a piece goes from the middle of an empty board, from a tower as tall as its own: how it moves, drawn small. */
void draw_reach_at(const lg_canvas *canvas, uint8_t piece, uint8_t height, uint8_t mode, int16_t left, int16_t top, int16_t cell) {
  uint8_t middle = LG_SQUARE(4, 4);
  uint8_t color = LG_COLOR_OF(piece);
  uint16_t count;
  uint16_t i;
  uint8_t level;
  uint8_t column;
  uint8_t row;
  bool turned = ui.bottom == LG_BLACK;

  memset(&scratch, 0, sizeof scratch);
  scratch.mode = mode;
  scratch.phase = LG_PLAY;
  scratch.turn = color;
  scratch.done = 3;
  for (level = 0; level + 1 < height; level++) scratch.board[middle][level] = LG_PIECE(LG_SOLDIER, color);
  scratch.board[middle][height - 1] = piece;
  scratch.height[middle] = height;
  lg_find_marshals(&scratch);
  count = lg_moves_from(&scratch, middle, reach, sizeof reach / sizeof reach[0]);
  if (count > sizeof reach / sizeof reach[0]) count = sizeof reach / sizeof reach[0];

  lg_fill(canvas, left, top, (int16_t)(cell * LG_BOARD_SIZE), (int16_t)(cell * LG_BOARD_SIZE), board_now()->board);
  for (i = 0; i < count; i++) {
    column = turned ? (uint8_t)(LG_BOARD_SIZE - 1 - lg_file_of[reach[i].to]) : lg_file_of[reach[i].to];
    row = turned ? lg_rank_of[reach[i].to] : (uint8_t)(LG_BOARD_SIZE - 1 - lg_rank_of[reach[i].to]);
    lg_fill(canvas, (int16_t)(left + column * cell), (int16_t)(top + row * cell), cell, cell, board_now()->go);
  }
  for (i = 0; i <= LG_BOARD_SIZE; i++) {
    lg_fill(canvas, (int16_t)(left + i * cell - (i == LG_BOARD_SIZE)), top, 1, (int16_t)(cell * LG_BOARD_SIZE), board_now()->line);
    lg_fill(canvas, left, (int16_t)(top + i * cell - (i == LG_BOARD_SIZE)), (int16_t)(cell * LG_BOARD_SIZE), 1, board_now()->line);
  }
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_DOT, (int16_t)(left + 4 * cell + cell / 2), (int16_t)(top + 4 * cell + cell / 2), pieces_now()->face[color]);
}

/* In the box on the right of the upper screen, for the tower that is picked. */
static void draw_reach(const lg_canvas *canvas, uint8_t piece, uint8_t height) { draw_reach_at(canvas, piece, height, ui.play->game.position.mode, 168, 105, 9); }

static void draw_picked(const lg_canvas *canvas) {
  const lg_position *position = &ui.play->game.position;
  char text[24];
  char *end;
  uint8_t height;
  uint8_t level;
  uint8_t piece;
  int16_t y;

  if (ui.play->pick == LG_PICK_HAND) {
    piece = LG_PIECE(ui.play->picked, position->turn);
    lg_text(canvas, &LG_FONT_BOLD, t(T_HAND), 10, 116, C_FONT);
    draw_piece(canvas, 30, 150, piece, LARGE, false);
    draw_wrapped(canvas, &LG_FONT_BOLD, piece_name(ui.play->picked), 56, 148, 100, C_BRIGHT);
    draw_reach(canvas, piece, 1);
    return;
  }
  height = position->height[ui.play->picked];
  end = text;
  memcpy(end, t(T_TOWER), strlen(t(T_TOWER)));
  end += strlen(t(T_TOWER));
  *end++ = ' ';
  *end++ = (char)('0' + LG_BOARD_SIZE - lg_file_of[ui.play->picked]);
  *end++ = '-';
  *end++ = (char)('0' + LG_BOARD_SIZE - lg_rank_of[ui.play->picked]);
  *end = 0;
  lg_text(canvas, &LG_FONT_BOLD, text, 10, 116, C_FONT);
  /* What a hidden tower is made of is not told here either. */
  if (hidden()) return;
  /* The top of the tower first, as it is seen from above. */
  for (level = height; level; level--) {
    piece = position->board[ui.play->picked][level - 1];
    y = (int16_t)(132 + (height - level) * 22);
    text[0] = (char)('0' + level);
    text[1] = 0;
    lg_text(canvas, &LG_FONT_TEXT, text, 10, (int16_t)(y + 4), C_DIM);
    draw_piece(canvas, 30, y, piece, IN_HAND, false);
    lg_text(canvas, &LG_FONT_TEXT, piece_name(LG_ROLE_OF(piece)), 44, (int16_t)(y + 4), level == height ? C_BRIGHT : C_FONT);
  }
  if (height) draw_reach(canvas, position->board[ui.play->picked][height - 1], height);
}

void draw_moves(const lg_canvas *canvas) {
  char number[8];
  char *end;
  uint8_t i;
  int16_t y;
  lg_text(canvas, &LG_FONT_BOLD, t(ui.review ? T_MOVES : T_LAST_MOVES), 10, 116, C_FONT);
  for (i = 0; i < ui.logged_count; i++) {
    y = (int16_t)(132 + i * 13);
    end = write_number(number, ui.log[i].number);
    *end++ = '.';
    *end = 0;
    lg_text(canvas, &LG_FONT_TEXT, number, (int16_t)(36 - lg_text_width(&LG_FONT_TEXT, number)), y, C_DIM);
    draw_turn_disc(canvas, 45, (int16_t)(y - 4), ui.log[i].color);
    draw_notation(canvas, &ui.log[i].parts, 56, y, (ui.review ? ui.log[i].number == ui.review_ply : i + 1 == ui.logged_count) ? C_BRIGHT : C_FONT);
  }
}

static void draw_log(const lg_canvas *canvas) {
  if (analysis_log(canvas)) return;
  draw_moves(canvas);
  draw_wrapped(canvas, &LG_FONT_TEXT, t(ui.review ? T_REVIEW_HINT : T_HINT_BUTTONS), 172, 120, 74, C_DIM);
}

static void draw_game(const lg_canvas *top, const lg_canvas *bottom) {
  draw_page(top, bottom);
  draw_bar(top, t((uint16_t)(T_MODE_NAME + ui.play->game.position.mode)));
  draw_status(top);
  draw_far_hand(top);
  /* In zen the upper screen stops there, but for the moves of a game being gone through or analysed, which are what is looked at. */
  if (!ui.zen || ui.review || analysis_on()) {
    draw_edged(top, 3, 101, 158, 89, 6, C_BORDER, C_BOX, C_BOX);
    draw_edged(top, 164, 101, 89, 89, 6, C_BORDER, C_BOX, C_BOX);
    if (ui.play->pick != LG_PICK_NONE) draw_picked(top);
    else draw_log(top);
  }

  draw_board(bottom);
  draw_hand(bottom);
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

/* Puzzles */

static lg_puzzle puzzle;

/* A frame of the screen in millionths of a second, for the clock of a Storm. */
#define FRAME_US 16715u

static bool in_run(void) { return ui.tr.mode >= TRAIN_STREAK; }

static uint16_t daily_index(void) { return lg_training_daily(ui.year, ui.month, ui.day); }

/* `fresh` is a puzzle the player comes to, and not the same one started over. */
static void open_puzzle(uint16_t index, bool fresh) {
  ui.play = &puzzle_play;
  ui.tr.index = index;
  if (!lg_training_open(index, &puzzle)) memset(&puzzle, 0, sizeof puzzle);
  lg_play_start(ui.play, &puzzle.start, 0, 0);
  ui.bottom = puzzle.start.turn;
  ui.cursor = LG_SQUARE(4, ui.bottom == LG_WHITE ? 2 : 6);
  ui.tr.phase = SOLVING;
  ui.tr.wait = 0;
  ui.tr.message = T_COUNT;
  if (fresh) {
    ui.tr.failed = false;
    ui.tr.peeked = false;
    ui.tr.rated = false;
  }
  ui.overlay = OVER_NONE;
  ui.screen = LG_SCREEN_PUZZLE;
}

/* Only a Streak is taken up again, and a Storm played meanwhile leaves it as it is. */
static void keep_streak(void) {
  lg_streak streak;
  if (ui.tr.mode != TRAIN_STREAK) return;
  streak.on = ui.tr.phase != RUN_OVER;
  streak.seed = ui.tr.seed;
  streak.at = ui.tr.run_at;
  streak.score = ui.tr.score;
  streak.skipped = ui.tr.skipped;
  lg_training_streak_keep(&streak);
}

static void start_rated(void) {
  uint16_t index;
  ui.tr.all_solved = !lg_training_next(&index);
  if (ui.tr.all_solved) {
    ui.play = &game_play;
    ui.screen = LG_SCREEN_PUZZLES;
    ui.focus = HUB_TRAIN;
    return;
  }
  ui.tr.mode = TRAIN_RATED;
  open_puzzle(index, true);
}

static void start_daily(void) {
  ui.tr.mode = TRAIN_DAILY;
  open_puzzle(daily_index(), true);
}

/* A Streak left in its middle is taken up where it was; any other run is made anew. */
static void start_run(uint8_t mode) {
  lg_streak kept;
  ui.tr.mode = mode;
  ui.tr.run_at = 0;
  ui.tr.score = 0;
  ui.tr.skipped = false;
  ui.tr.lost = false;
  ui.tr.clock = false;
  ui.tr.left = LG_STORM_MS * 1000u;
  ui.tr.combo = 0;
  ui.tr.best_combo = 0;
  ui.tr.right = 0;
  ui.tr.wrong = 0;
  ui.tr.flash_frames = 0;
  ui.tr.praise = T_COUNT;
  ui.tr.seed = lg_training_chance() | 1;
  lg_training_streak_kept(&kept);
  if (mode == TRAIN_STREAK && kept.on) {
    ui.tr.seed = kept.seed;
    ui.tr.run_at = kept.at;
    ui.tr.score = kept.score;
    ui.tr.skipped = kept.skipped;
  }
  ui.tr.run_count = lg_training_run(mode == TRAIN_STREAK ? LG_RUN_STREAK : LG_RUN_STORM, ui.tr.seed, &ui.tr.run);
  if (ui.tr.run_at >= ui.tr.run_count) ui.tr.run_at = 0;
  if (!ui.tr.run_count) return;
  open_puzzle(ui.tr.run[ui.tr.run_at], true);
  keep_streak();
}

/* The run is over: it is told against the records as they were, and then joins them. */
static void end_run(uint16_t text, bool lost) {
  uint8_t kind = ui.tr.mode == TRAIN_STREAK ? LG_RUN_STREAK : LG_RUN_STORM;
  uint16_t of_today;
  uint16_t of_week;
  uint16_t ever;
  lg_training_records(kind, ui.today, &of_today, &of_week, &ever);
  ui.tr.praise = !ui.tr.score ? T_COUNT : ui.tr.score > ever ? T_NEW_RECORD : ui.tr.score > of_today ? T_BEST_TODAY : T_COUNT;
  lg_training_record(kind, ui.tr.score, ui.today);
  ui.tr.over = text;
  ui.tr.lost = lost;
  ui.tr.phase = RUN_OVER;
  ui.tr.wait = 0;
  ui.tr.clock = false;
  ui.tr.message = T_COUNT;
  lg_play_unpick(ui.play);
  ui.overlay = OVER_NONE;
  keep_streak();
  play_sound(LG_SOUND_NOTIFY);
}

/* A try at the puzzle of a day or of training, which counts for the rating when it is the first. */
static void try_puzzle(bool won) {
  lg_try result;
  lg_training_try(ui.tr.index, won, &result);
  if (!result.counted) return;
  ui.tr.result = result;
  ui.tr.rated = true;
}

/* The move of the last one played, heard as in a game: a check before a capture or a plain move. */
void move_sound(void) {
  const lg_position *position = &ui.play->game.position;
  if (position->phase == LG_PLAY && ui.play->game.outcome == LG_ONGOING && lg_marshal_attacked(position, position->turn)) play_sound(LG_SOUND_CHECK);
  else play_sound(ui.play->last.kind == LG_MOVE && LG_ACTION_OF(&ui.play->last) == LG_ACT_CAPTURE ? LG_SOUND_CAPTURE : LG_SOUND_MOVE);
}

/* The solver played a move: it is judged as the site judges it, and each way of playing goes on as the site's does. */
static void puzzle_moved(void) {
  bool storm = ui.tr.mode == TRAIN_STORM;
  uint8_t verdict = lg_puzzle_answer(&puzzle, &ui.play->last, &ui.tr.reply);
  uint8_t bonus;
  if (storm) ui.tr.clock = true;
  if (verdict == LG_ANSWER_WRONG) {
    play_sound(LG_SOUND_NOTIFY);
    ui.tr.message = puzzle.kind == LG_PUZZLE_MATE ? T_WRONG_MATE : puzzle.kind == LG_PUZZLE_DEFENSE ? T_WRONG_DEFENSE : T_WRONG;
    ui.tr.message_good = false;
    if (storm) {
      ui.tr.combo = 0;
      ui.tr.wrong++;
      ui.tr.left = ui.tr.left > LG_STORM_PENALTY_MS * 1000u ? ui.tr.left - LG_STORM_PENALTY_MS * 1000u : 0;
      ui.tr.flash = -(int8_t)(LG_STORM_PENALTY_MS / 1000);
      ui.tr.flash_frames = FRAMES(900);
      ui.tr.phase = WAIT_NEXT;
      ui.tr.wait = FRAMES(500);
    } else if (in_run()) {
      end_run(T_STREAK_OVER, true);
    } else {
      /* A puzzle is missed at its first wrong move. The move stays a while, is taken back, and the solver tries on. */
      if (!ui.tr.failed && !ui.tr.peeked) try_puzzle(false);
      ui.tr.failed = true;
      ui.tr.phase = WAIT_WRONG;
      ui.tr.wait = FRAMES(900);
    }
    return;
  }
  if (storm) {
    ui.tr.right++;
    ui.tr.combo++;
    if (ui.tr.combo > ui.tr.best_combo) ui.tr.best_combo = ui.tr.combo;
    bonus = lg_storm_bonus(ui.tr.combo);
    if (bonus) {
      ui.tr.left += bonus * 1000000u;
      ui.tr.flash = (int8_t)bonus;
      ui.tr.flash_frames = FRAMES(900);
    }
  }
  ui.tr.message_good = true;
  if (verdict == LG_ANSWER_RIGHT) {
    move_sound();
    ui.tr.message = T_RIGHT;
    ui.tr.phase = WAIT_REPLY;
    ui.tr.wait = in_run() ? FRAMES(250) : FRAMES(450);
    return;
  }
  if (in_run()) {
    move_sound();
    ui.tr.score++;
    ui.tr.message = T_SOLVED;
    ui.tr.phase = WAIT_NEXT;
    ui.tr.wait = storm ? FRAMES(250) : FRAMES(700);
    return;
  }
  play_sound(LG_SOUND_VICTORY);
  /* Solved after its solution was shown, a puzzle is not told as solved, nor does it make the day's. */
  if (!ui.tr.peeked) {
    try_puzzle(true);
    if (ui.tr.index == daily_index()) lg_training_daily_solved(ui.today);
  }
  ui.tr.message = ui.tr.failed ? T_SOLVED_AFTER : T_SOLVED;
  ui.tr.phase = OVER;
}

/* The solution is played from the start, move by move. Asking for it is a miss. */
static void show_solution(void) {
  if (!in_run()) {
    if (!ui.tr.failed && !ui.tr.peeked) try_puzzle(false);
    ui.tr.failed = true;
    ui.tr.peeked = true;
  }
  if (!lg_training_open(ui.tr.index, &puzzle)) return;
  lg_play_start(ui.play, &puzzle.start, 0, 0);
  ui.tr.phase = SHOWING;
  ui.tr.wait = FRAMES(500);
  ui.tr.reply_waits = false;
  ui.tr.message = T_REVEALED;
  ui.tr.message_good = true;
  ui.overlay = OVER_NONE;
}

static void next_of_run(void) {
  ui.tr.run_at++;
  if (ui.tr.run_at >= ui.tr.run_count) {
    end_run(T_ALL_SOLVED, false);
    return;
  }
  open_puzzle(ui.tr.run[ui.tr.run_at], true);
  keep_streak();
}

/* What the button beside the board does now, as the text on it, or T_COUNT for none. */
static uint16_t puzzle_action(void) {
  if (ui.tr.phase == RUN_OVER) return T_AGAIN;
  if (!in_run()) return ui.tr.phase == OVER ? T_NEXT : ui.tr.phase == SHOWING ? T_COUNT : T_SOLUTION;
  return ui.tr.mode == TRAIN_STREAK && !ui.tr.skipped && ui.tr.phase == SOLVING ? T_SKIP : T_COUNT;
}

static void do_puzzle_action(void) {
  uint16_t action = puzzle_action();
  if (action == T_NEXT) {
    start_rated();
  } else if (action == T_SOLUTION) {
    show_solution();
  } else if (action == T_AGAIN) {
    start_run(ui.tr.mode);
  } else if (action == T_SKIP) {
    /* One puzzle of a Streak can be left for the next one, and scores nothing. */
    ui.tr.skipped = true;
    next_of_run();
  }
}

static void leave_puzzle(void) {
  ui.play = &game_play;
  ui.overlay = OVER_NONE;
  ui.screen = LG_SCREEN_PUZZLES;
  ui.focus = ui.tr.mode == TRAIN_DAILY ? HUB_DAILY : ui.tr.mode == TRAIN_RATED ? HUB_TRAIN : ui.tr.mode == TRAIN_STREAK ? HUB_STREAK : HUB_STORM;
}

static void open_puzzle_menu(void) {
  ui.menu_count = 0;
  ui.menu[ui.menu_count++] = PM_BACK;
  if (!in_run() && ui.tr.phase != SHOWING) ui.menu[ui.menu_count++] = PM_START_OVER;
  if (ui.tr.mode == TRAIN_STREAK && ui.tr.phase == RUN_OVER && ui.tr.lost) ui.menu[ui.menu_count++] = PM_SEE_SOLUTION;
  ui.menu[ui.menu_count++] = PM_LEAVE;
  ui.overlay = OVER_PUZZLE;
  ui.item = 0;
}

static void choose_puzzle_item(uint8_t item) {
  ui.overlay = OVER_NONE;
  if (item >= ui.menu_count) return;
  if (ui.menu[item] == PM_START_OVER) open_puzzle(ui.tr.index, false);
  else if (ui.menu[item] == PM_SEE_SOLUTION) show_solution();
  else if (ui.menu[item] == PM_LEAVE) leave_puzzle();
}

/* The clock of a Storm as the site writes it: minutes and seconds, and tenths of a second under ten seconds. */
static void write_clock(char *out) {
  uint32_t tenths = ui.tr.left / 100000u;
  if (tenths < 100) {
    out = write_number(out, (uint16_t)(tenths / 10));
    *out++ = '.';
    write_number(out, (uint16_t)(tenths % 10));
    return;
  }
  out = write_number(out, (uint16_t)(tenths / 600));
  *out++ = ':';
  *out++ = (char)('0' + tenths / 10 % 60 / 10);
  *out++ = (char)('0' + tenths / 10 % 60 % 10);
  *out = 0;
}

/* One frame of a puzzle: the clock of a Storm, and what was waiting for its time. */
static bool puzzle_frame(void) {
  lg_move move;
  uint32_t shown = ui.tr.left / (ui.tr.left < 10000000u ? 100000u : 1000000u);
  uint8_t verdict;
  bool dirty = false;
  if (ui.tr.flash_frames && !--ui.tr.flash_frames) dirty = true;
  if (ui.tr.clock && ui.tr.phase != RUN_OVER) {
    ui.tr.left = ui.tr.left > FRAME_US ? ui.tr.left - FRAME_US : 0;
    if (!ui.tr.left) {
      end_run(T_STORM_OVER, false);
      return true;
    }
    if (ui.tr.left / (ui.tr.left < 10000000u ? 100000u : 1000000u) != shown) dirty = true;
  }
  if (!ui.tr.wait || --ui.tr.wait) return dirty;
  if (ui.tr.phase == WAIT_REPLY) {
    if (lg_play_move(ui.play, &ui.tr.reply)) move_sound();
    ui.tr.phase = SOLVING;
  } else if (ui.tr.phase == WAIT_WRONG) {
    lg_play_take_back(ui.play);
    ui.tr.phase = SOLVING;
  } else if (ui.tr.phase == WAIT_NEXT) {
    next_of_run();
  } else if (ui.tr.phase == SHOWING) {
    if (ui.tr.reply_waits) {
      lg_play_move(ui.play, &ui.tr.reply);
      ui.tr.reply_waits = false;
      ui.tr.wait = FRAMES(700);
    } else if (lg_puzzle_solution(&puzzle, &move)) {
      verdict = lg_puzzle_answer(&puzzle, &move, &ui.tr.reply);
      if (lg_play_move(ui.play, &move)) move_sound();
      ui.tr.reply_waits = verdict == LG_ANSWER_RIGHT;
      if (ui.tr.reply_waits) ui.tr.wait = FRAMES(700);
      else ui.tr.phase = in_run() ? RUN_OVER : OVER;
    } else {
      ui.tr.phase = in_run() ? RUN_OVER : OVER;
    }
  }
  return true;
}

/* What a puzzle asks: who is to play and what for, with how many moves a mate takes. */
static void write_task(char *out, const lg_puzzle *asked) {
  uint16_t base = asked->kind == LG_PUZZLE_MATE ? T_TASK_MATE : asked->kind == LG_PUZZLE_MATERIAL ? T_TASK_MATERIAL : T_TASK_DEFENSE;
  out = write_text(out, t((uint16_t)(base + asked->start.turn)));
  if (asked->kind != LG_PUZZLE_MATE) return;
  *out++ = ' ';
  write_number(out, asked->moves);
}

/* A hand in the box on the right of the upper screen: the roles it has, three to a row. */
static void draw_hand_box(const lg_canvas *canvas, uint8_t color) {
  const uint8_t *hand = ui.play->game.position.hands[color];
  char count[4];
  uint8_t role;
  uint8_t shown = 0;
  for (role = 0; role < LG_ROLES; role++) {
    if (!hand[role]) continue;
    draw_piece(canvas, (int16_t)(178 + (shown % 3) * 27), (int16_t)(112 + (shown / 3) * 17), LG_PIECE(role, color), ON_BOARD, false);
    write_number(count, hand[role]);
    lg_text(canvas, &LG_FONT_TEXT, count, (int16_t)(188 + (shown % 3) * 27), (int16_t)(116 + (shown / 3) * 17), C_FONT);
    shown++;
  }
}

/* A label and a number beside it. */
static int16_t draw_count(const lg_canvas *canvas, uint16_t label, uint16_t value, int16_t x, int16_t y, lg_color color) {
  char text[8];
  x = (int16_t)(lg_text(canvas, &LG_FONT_TEXT, t(label), x, y, C_FONT) + 5);
  write_number(text, value);
  return lg_text(canvas, &LG_FONT_BOLD, text, x, y, color);
}

static void draw_records(const lg_canvas *canvas, uint8_t kind, int16_t x, int16_t y) {
  uint16_t of_today;
  uint16_t of_week;
  uint16_t ever;
  lg_training_records(kind, ui.today, &of_today, &of_week, &ever);
  lg_text(canvas, &LG_FONT_BOLD, t(T_RECORDS), x, y, C_FONT);
  draw_count(canvas, T_TODAY, of_today, x, (int16_t)(y + 17), C_BRIGHT);
  draw_count(canvas, T_WEEK, of_week, x, (int16_t)(y + 32), C_BRIGHT);
  draw_count(canvas, T_EVER, ever, x, (int16_t)(y + 47), C_BRIGHT);
}

/* The box on the left of the upper screen, when no tower is picked: what the run or the puzzle has come to. */
static void draw_puzzle_info(const lg_canvas *canvas) {
  char text[64];
  char *end;
  int16_t y = 116;
  if (ui.tr.phase == RUN_OVER) {
    /* A Streak has room for the praise under how it ended. A Storm has its moves to tell, so the praise takes that line. */
    if (ui.tr.mode == TRAIN_STORM && ui.tr.praise == T_NEW_RECORD) lg_text(canvas, &LG_FONT_BOLD, t(T_NEW_RECORD), 10, y, C_GOOD);
    else lg_text(canvas, &LG_FONT_BOLD, t(ui.tr.over), 10, y, C_BRIGHT);
    y = (int16_t)(y + 15);
    if (ui.tr.mode != TRAIN_STORM) {
      if (ui.tr.praise != T_COUNT) y = draw_wrapped(canvas, &LG_FONT_TEXT, t(ui.tr.praise), 10, y, 146, C_GOOD);
      draw_count(canvas, T_SOLVED_MANY, ui.tr.score, 10, (int16_t)(y + 2), C_BRIGHT);
      return;
    }
    draw_count(canvas, T_SOLVED_MANY, ui.tr.score, 10, y, ui.tr.praise != T_COUNT ? C_GOOD : C_BRIGHT);
    draw_count(canvas, T_MOVES, (uint16_t)(ui.tr.right + ui.tr.wrong), 10, (int16_t)(y + 15), C_BRIGHT);
    end = write_number(text, (uint16_t)(ui.tr.right + ui.tr.wrong ? (ui.tr.right * 100u + (ui.tr.right + ui.tr.wrong) / 2) / (ui.tr.right + ui.tr.wrong) : 0));
    *end++ = '%';
    *end = 0;
    lg_text(canvas, &LG_FONT_BOLD, text, (int16_t)(lg_text(canvas, &LG_FONT_TEXT, t(T_ACCURACY), 10, (int16_t)(y + 30), C_FONT) + 5), (int16_t)(y + 30), C_BRIGHT);
    draw_count(canvas, T_BEST_COMBO, ui.tr.best_combo, 10, (int16_t)(y + 45), C_BRIGHT);
    return;
  }
  if (in_run()) {
    draw_count(canvas, T_SOLVED_MANY, ui.tr.score, 10, y, C_BRIGHT);
    if (ui.tr.mode == TRAIN_STORM) draw_count(canvas, T_COMBO, ui.tr.combo, 10, (int16_t)(y + 16), C_BRIGHT);
    return;
  }
  if (ui.tr.phase != OVER) {
    draw_wrapped(canvas, &LG_FONT_TEXT, t(T_HINT_PICK), 10, y, 146, C_DIM);
    return;
  }
  /* Only once the puzzle is over: what it is about and how hard it is would be hints before that. */
  end = write_text(text, t(puzzle.kind == LG_PUZZLE_MATE ? T_MATE_IN : puzzle.kind == LG_PUZZLE_MATERIAL ? T_WIN_MATERIAL : T_DEFENSE));
  if (puzzle.kind == LG_PUZZLE_MATE) {
    *end++ = ' ';
    end = write_number(end, puzzle.moves);
  }
  end = write_text(end, " \xC2\xB7 ");
  end = write_text(end, t(T_RATING_WORD));
  *end++ = ' ';
  write_number(end, puzzle.rating);
  lg_text(canvas, &LG_FONT_BOLD, text, 10, y, C_BRIGHT);
  y = (int16_t)(y + 16);
  if (ui.tr.rated && !ui.tr.result.easy) {
    end = write_text(text, t(T_RATING_CHANGE));
    *end++ = ' ';
    end = write_number(end, (uint16_t)(ui.tr.result.rating < 0 ? 0 : ui.tr.result.rating));
    end = write_text(end, ui.tr.result.change < 0 ? " (-" : " (+");
    end = write_number(end, (uint16_t)(ui.tr.result.change < 0 ? -ui.tr.result.change : ui.tr.result.change));
    write_text(end, ")");
    y = draw_wrapped(canvas, &LG_FONT_TEXT, text, 10, y, 146, ui.tr.result.change < 0 ? C_RED : C_GOOD);
  } else {
    y = draw_wrapped(canvas, &LG_FONT_TEXT, t(ui.tr.rated ? T_EASY : T_ALREADY_TRIED), 10, y, 146, C_DIM);
  }
  /* The game it comes from goes on with the solution, so it is named only now. */
  if (puzzle.source_length && puzzle.source_length < 24 && y <= 172) {
    lg_text(canvas, &LG_FONT_TEXT, t(T_FROM_GAME), 10, (int16_t)(y + 2), C_DIM);
    memcpy(text, puzzle.source, puzzle.source_length);
    text[puzzle.source_length] = 0;
    lg_text(canvas, &LG_FONT_TEXT, text, 10, (int16_t)(y + 16), C_FONT);
  }
}

static void draw_puzzle(const lg_canvas *top, const lg_canvas *bottom) {
  static const uint16_t titles[] = {T_DAILY, T_PUZZLES, T_STREAK, T_STORM};
  char text[96];
  char *end;
  draw_page(top, bottom);
  /* A Storm has its clock where the eye is, and what it gave or took beside it for a moment. */
  if (ui.tr.mode == TRAIN_STORM) {
    end = text;
    if (ui.tr.flash_frames) {
      *end++ = ui.tr.flash < 0 ? '-' : '+';
      end = write_number(end, (uint16_t)(ui.tr.flash < 0 ? -ui.tr.flash : ui.tr.flash));
      end = write_text(end, " s   ");
    }
    write_clock(end);
    draw_bar(top, "");
    lg_text(top, &LG_FONT_HEAD, text, (int16_t)(LG_SCREEN_WIDTH - 6 - lg_text_width(&LG_FONT_HEAD, text)), 15, ui.tr.left < 20000000u ? C_RED : C_BRIGHT);
  } else {
    draw_bar(top, t(titles[ui.tr.mode]));
  }
  draw_turn_disc(top, 12, 32, puzzle.start.turn);
  write_task(text, &puzzle);
  lg_text(top, &LG_FONT_BOLD, text, 24, 36, C_BRIGHT);
  if (ui.tr.message != T_COUNT) {
    draw_wrapped(top, &LG_FONT_TEXT, t(ui.tr.message), 10, 52, 238, ui.tr.message_good ? C_GOOD : C_RED);
  } else if (in_run() && ui.tr.phase == SOLVING && !ui.tr.run_at && !ui.play->recorded && !ui.tr.score) {
    /* Before the first move of a run, what the run is. */
    draw_wrapped(top, &LG_FONT_TEXT, t(ui.tr.mode == TRAIN_STREAK ? T_STREAK_INTRO : T_STORM_INTRO), 10, 52, 238, C_FONT);
  } else {
    /* The mode sets how tall a tower gets and whether the Marshal stacks, so it is part of what is asked. */
    end = write_text(text, t((uint16_t)(T_MODE_NAME + puzzle.start.mode)));
    end = write_text(end, " \xC2\xB7 ");
    end = write_text(end, t(T_PUZZLE_NUMBER));
    memcpy(end, puzzle.id ? puzzle.id : "", puzzle.id ? LG_PUZZLE_ID : 0);
    end[puzzle.id ? LG_PUZZLE_ID : 0] = 0;
    lg_text(top, &LG_FONT_TEXT, text, 10, 52, C_DIM);
  }
  draw_edged(top, 3, 101, 158, 89, 6, C_BORDER, C_BOX, C_BOX);
  draw_edged(top, 164, 101, 89, 89, 6, C_BORDER, C_BOX, C_BOX);
  if (ui.play->pick != LG_PICK_NONE) {
    draw_picked(top);
  } else {
    draw_puzzle_info(top);
    if (ui.tr.phase == RUN_OVER) draw_records(top, ui.tr.mode == TRAIN_STREAK ? LG_RUN_STREAK : LG_RUN_STORM, 172, 116);
    else draw_hand_box(top, ui.bottom == LG_WHITE ? LG_BLACK : LG_WHITE);
  }
  draw_board(bottom);
  draw_hand(bottom);
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

/* The ways to solve puzzles, on the lower screen, under the way back. */
static void hub_box(uint8_t item, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = 6;
  *y = (int16_t)(26 + item * 41);
  *width = 244;
  *height = 37;
}

static void draw_hub(const lg_canvas *top, const lg_canvas *bottom) {
  static const uint16_t titles[HUB_ITEMS] = {T_DAILY, T_TRAIN, T_STREAK, T_STORM};
  lg_puzzle daily;
  lg_streak streak;
  char text[96];
  char *end;
  uint32_t tries;
  uint16_t row;
  uint16_t best;
  uint16_t of_today;
  uint16_t of_week;
  uint16_t ever;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  uint8_t week;
  uint8_t item;
  uint8_t day;
  bool provisional;
  bool primary;

  draw_page(top, bottom);
  draw_bar(top, t(T_PUZZLES));
  /* The rating, and the days in a row with the puzzle of the day solved, with the last seven, today's at the right. */
  draw_edged(top, 8, 26, 240, 72, 6, C_BORDER, C_BOX, C_BOX);
  lg_text(top, &LG_FONT_TEXT, t(T_PUZZLE_RATING), 18, 44, C_FONT);
  end = write_number(text, (uint16_t)(lg_training_rating(&provisional, &tries) < 0 ? 0 : lg_training_rating(&provisional, &tries)));
  if (provisional) *end++ = '?';
  *end = 0;
  lg_text(top, &LG_FONT_TITLE, text, 18, 76, C_BRIGHT);
  end = write_number(text, lg_training_solved());
  *end++ = ' ';
  end = write_text(end, t(T_OF));
  *end++ = ' ';
  end = write_number(end, lg_training_count());
  *end++ = ' ';
  write_text(end, t(T_SOLVED_MANY));
  lg_text(top, &LG_FONT_TEXT, text, 18, 91, C_DIM);
  lg_training_days(ui.today, &row, &best, &week);
  if (row) {
    end = write_number(text, row);
    *end++ = ' ';
    write_text(end, t(row == 1 ? T_DAY_ROW : T_DAYS_ROW));
  } else {
    write_text(text, t(T_DAYS_NONE));
  }
  lg_text(top, &LG_FONT_TEXT, text, (int16_t)(238 - lg_text_width(&LG_FONT_TEXT, text)), 61, row ? C_BRIGHT : C_FONT);
  for (day = 0; day < 7; day++) {
    x = (int16_t)(238 - 14 - day * 17);
    if (week & (1 << day)) lg_box(top, x, 66, 14, 14, 3, C_PRIMARY, C_PRIMARY);
    else draw_edged(top, x, 66, 14, 14, 3, day ? C_BORDER : C_CLEAR, C_ZEBRA, C_ZEBRA);
  }
  end = write_text(text, t(T_BEST));
  *end++ = ' ';
  write_number(end, best);
  lg_text(top, &LG_FONT_TEXT, text, (int16_t)(238 - lg_text_width(&LG_FONT_TEXT, text)), 93, C_DIM);
  draw_edged(top, 8, 104, 240, 82, 6, C_BORDER, C_BOX, C_BOX);
  if (ui.tr.all_solved) {
    draw_wrapped(top, &LG_FONT_BOLD, t(T_ALL_SOLVED), 18, 124, 220, C_GOOD);
  } else {
    lg_text(top, &LG_FONT_BOLD, t(T_RECORDS), 18, 122, C_FONT);
    lg_text_centered(top, &LG_FONT_TEXT, t(T_TODAY), 128, 122, C_DIM);
    lg_text_centered(top, &LG_FONT_TEXT, t(T_WEEK), 176, 122, C_DIM);
    lg_text_centered(top, &LG_FONT_TEXT, t(T_EVER), 222, 122, C_DIM);
    for (item = 0; item < LG_RUNS; item++) {
      lg_training_records(item, ui.today, &of_today, &of_week, &ever);
      y = (int16_t)(146 + item * 24);
      lg_text(top, &LG_FONT_TEXT, t(item == LG_RUN_STREAK ? T_STREAK : T_STORM), 18, y, C_BRIGHT);
      write_number(text, of_today);
      lg_text_centered(top, &LG_FONT_BOLD, text, 128, y, C_BRIGHT);
      write_number(text, of_week);
      lg_text_centered(top, &LG_FONT_BOLD, text, 176, y, C_BRIGHT);
      write_number(text, ever);
      lg_text_centered(top, &LG_FONT_BOLD, text, 222, y, C_BRIGHT);
    }
  }

  draw_back_bar(bottom, t(T_PUZZLES), ui.keys && ui.focus == HUB_BACK);
  lg_training_streak_kept(&streak);
  for (item = 0; item < HUB_ITEMS; item++) {
    hub_box(item, &x, &y, &width, &height);
    /* The puzzle of the day is the one that goes on until it is solved. */
    primary = item == HUB_DAILY && !lg_training_daily_is_solved(ui.today);
    if (primary) draw_edged(bottom, x, y, width, height, 5, C_PRIMARY_EDGE, C_PRIMARY_TOP, C_PRIMARY_BOTTOM);
    else draw_edged(bottom, x, y, width, height, 5, C_BORDER, C_METAL_TOP, C_METAL_BOTTOM);
    if (ui.keys && ui.focus == item) draw_focus(bottom, x, y, width, height);
    lg_text(bottom, &LG_FONT_BOLD, t(titles[item]), (int16_t)(x + 10), (int16_t)(y + 15), primary ? C_BRIGHT : C_CLEAR);
    if (item == HUB_DAILY) {
      if (primary && lg_training_open(daily_index(), &daily)) write_task(text, &daily);
      else write_text(text, t(T_SOLVED_TAG));
    } else if (item == HUB_TRAIN) {
      end = write_text(text, t(T_PUZZLE_RATING));
      *end++ = ' ';
      end = write_number(end, (uint16_t)(lg_training_rating(&provisional, &tries) < 0 ? 0 : lg_training_rating(&provisional, &tries)));
      if (provisional) *end++ = '?';
      *end = 0;
    } else if (item == HUB_STREAK && streak.on) {
      end = write_text(text, t(T_IN_PROGRESS));
      end = write_text(end, ": ");
      write_number(end, streak.score);
    } else {
      lg_training_records(item == HUB_STREAK ? LG_RUN_STREAK : LG_RUN_STORM, ui.today, &of_today, &of_week, &ever);
      end = write_text(text, t(T_BEST));
      *end++ = ' ';
      write_number(end, ever);
    }
    lg_text(bottom, &LG_FONT_TEXT, text, (int16_t)(x + 10), (int16_t)(y + 30), primary ? C_BRIGHT : C_DIM);
  }
}

static void choose_hub(uint8_t item) {
  ui.focus = item;
  ui.tr.all_solved = false;
  if (item == HUB_DAILY) start_daily();
  else if (item == HUB_TRAIN) start_rated();
  else if (item == HUB_STREAK) start_run(TRAIN_STREAK);
  else if (item == HUB_STORM) start_run(TRAIN_STORM);
  else go_home(HOME_PUZZLES);
}

void lg_ui_draw(const lg_canvas *top, const lg_canvas *bottom) {
  if (ui.screen == LG_SCREEN_OPENING) draw_opening(top, bottom);
  else if (ui.screen == LG_SCREEN_PUZZLES) draw_hub(top, bottom);
  else if (ui.screen == LG_SCREEN_PUZZLE) draw_puzzle(top, bottom);
  else if (ui.screen == LG_SCREEN_HOME) draw_home(top, bottom);
  else if (ui.screen == LG_SCREEN_SETTINGS) draw_settings(top, bottom);
  else if (ui.screen == LG_SCREEN_ABOUT) draw_about(top, bottom);
  else if (ui.screen == LG_SCREEN_FEATS) draw_feats(top, bottom);
  else if (ui.screen == LG_SCREEN_SETUP) draw_setup(top, bottom);
  else if (ui.screen == LG_SCREEN_RULES) draw_rules(top, bottom);
  else if (learn_screen()) learn_draw(top, bottom);
  else if (analysis_screen()) analysis_draw(top, bottom);
  else draw_game(top, bottom);
  learn_over(top, bottom);
}

/* Input */

/*
 * A move of the player was made. With the setting that asks, it waits there, shown on the board, to be confirmed or
 * given up: a pen lands on the wrong square more easily than a mouse. Declaring done has its own button, and is not asked.
 */
static void played(void) {
  if (ui.confirm && ui.screen == LG_SCREEN_GAME && !learn_board() && !analysis_on() && lg_play_can_take_back(ui.play) && ui.play->last.kind != LG_DONE) ui.pending = true;
  else moved();
}

static void confirm(bool yes) {
  ui.pending = false;
  if (yes) moved();
  else lg_play_take_back(ui.play);
}

static void after(uint8_t result) {
  if (result == LG_PLAY_MOVED) played();
  if (result == LG_PLAY_CHOICE) {
    ui.overlay = OVER_CHOICE;
    ui.item = 0;
  }
}

/* Back to the first screen, with the buttons on the item the player had gone into. */
void go_home(uint8_t item) {
  ui.screen = LG_SCREEN_HOME;
  ui.focus = item;
}

static void leave_game(void) { go_home(unfinished() ? HOME_CONTINUE : ui.two ? HOME_TWO : HOME_COMPUTER); }

/* Ends the stay of the opening, which goes into black from however dark it is. */
static void skip_opening(void) {
  if (ui.opening < FADE + OPENING_STAY) ui.opening = (uint8_t)(FADE + OPENING_STAY + ui.dark);
}

/* How many moves of the game the board showed when its menu was opened. */
static uint16_t menu_ply;

static void choose_item(uint8_t item) {
  if (!item_enabled(item)) return;
  if (ui.overlay == OVER_CHOICE) {
    ui.overlay = OVER_NONE;
    if (item < ui.play->choice_count) {
      if (lg_play_choose(ui.play, item)) played();
    } else {
      /* Giving up the choice keeps the piece picked, as touching outside the menu does. */
      lg_play_pick_square(ui.play, ui.play->target);
    }
    return;
  }
  if (ui.overlay == OVER_PUZZLE) {
    choose_puzzle_item(item);
    return;
  }
  if (ui.overlay == OVER_LEARN) {
    ui.overlay = OVER_NONE;
    if (item < ui.menu_count && !analysis_choose(ui.menu[item])) learn_choose(ui.menu[item]);
    return;
  }
  ui.overlay = OVER_NONE;
  if (item == MENU_TAKE_BACK) {
    if (lg_play_take_back(ui.play)) log_again();
    ui.thinking = false;
  } else if (item == MENU_ANALYZE) {
    ui.thinking = false;
    analysis_of_game(menu_ply);
  } else if (item == MENU_AGAIN) {
    start_game();
  } else if (item == MENU_NEW) {
    leave_game();
  }
}

static void open_menu(void) {
  if (ui.screen == LG_SCREEN_PUZZLE) {
    open_puzzle_menu();
    return;
  }
  if (learn_menu() || analysis_menu()) return;
  /* The menu is the game's, so going through its moves ends first: the analysis starts from the move that was shown. */
  menu_ply = ui.review ? ui.review_ply : game_play.recorded;
  leave_review();
  ui.overlay = OVER_MENU;
  ui.item = MENU_RESUME;
}

static void choose_home(uint8_t item) {
  ui.focus = item;
  if (item == HOME_CONTINUE) {
    continue_game();
  } else if (item == HOME_PUZZLES) {
    if (!lg_training_count()) return;
    ui.screen = LG_SCREEN_PUZZLES;
    ui.focus = HUB_DAILY;
    ui.tr.all_solved = false;
  } else if (item == HOME_LEARN) {
    learn_open();
  } else if (item == HOME_ANALYSIS) {
    analysis_open();
  } else if (item == HOME_FEATS) {
    ui.screen = LG_SCREEN_FEATS;
    ui.item = FEAT_DAILY;
  } else if (item == HOME_SETTINGS) {
    ui.screen = LG_SCREEN_SETTINGS;
    ui.focus = ON_SETTING;
  } else if (item == HOME_ABOUT) {
    ui.screen = LG_SCREEN_ABOUT;
  } else {
    ui.two = item == HOME_TWO;
    ui.custom = false;
    ui.screen = LG_SCREEN_SETUP;
    ui.focus = SETUP_PLAY;
  }
}

/* Out of the setup: back to the first screen, or to the analysis board the position came from. */
static void leave_setup(void) {
  if (ui.custom) analysis_open();
  else leave_game();
}

static void choose_option(uint8_t group, uint8_t option) {
  ui.focus = group;
  if (group == SETUP_PLAY) start_game();
  else if (group == SETUP_RULES) open_rules();
  else if (group == SETUP_BACK) leave_setup();
  else *chosen_of(group) = option;
}

/*
 * A setting of the open page takes an option. A change to the sound is heard, and the sound set that is already chosen,
 * chosen again, plays its next sound, so a player hears the whole set by touching it.
 */
static void choose_setting(uint8_t setting, uint8_t option) {
  bool again = setting == SET_SOUND_SET && ui.sound_set == option;
  ui.focus = (uint8_t)(ON_SETTING + setting - PAGE_FIRST[ui.page]);
  setting_set(setting, option);
  if (setting < SET_SOUND) return;
  ui.heard = again ? (uint8_t)(ui.heard % (LG_SOUNDS - 1) + 1) : LG_SOUND_MOVE;
  play_sound(ui.heard);
}

static void choose_page(uint8_t page) {
  ui.page = page;
  ui.focus = ON_PAGES;
}

/* Keeping */

/*
 * What is kept starts with the number of its form, then goes in blocks: what a block is, how many bytes it has, and
 * them. A block this game does not know, which a later one wrote, is carried along and written back untouched.
 */
#define KEPT_FORM 1
enum { KEPT_SETTINGS = 1, KEPT_GAME, KEPT_TRAINING, KEPT_LEARN, KEPT_FEATS };
/* The settings, then what was last chosen for a game: each one byte, in the order they are read below. */
#define KEPT_SETTINGS_SIZE 26
#define KEPT_BLOCK 3
#define FOREIGN_MAX 2048

typedef char kept_fits[1 + KEPT_BLOCK + KEPT_SETTINGS_SIZE + KEPT_BLOCK + 1 + KEPT_BLOCK + 1 + LG_PLAY_SAVED_MAX + KEPT_BLOCK + LG_TRAINING_KEPT_MAX + KEPT_BLOCK + LG_LEARN_KEPT_MAX + FOREIGN_MAX <= LG_STORE_ROOM ? 1 : -1];

/* The text of the puzzles, which the console carries and gives before it starts. */
static const char *puzzles_text;
static const char *puzzles_end;

void lg_ui_puzzles(const char *text, const char *end) {
  puzzles_text = text;
  puzzles_end = end;
}

void lg_ui_thinking(uint16_t nodes) { think_nodes = nodes ? nodes : 1; }

void lg_ui_fast(uint32_t level4, uint32_t level5) {
  fast_console = level4 && level5;
  plain_thinking[0] = level4;
  plain_thinking[1] = level5;
}

/* The lessons, the practice positions and the texts: where each starts and ends. */
static const char *content[6];

void lg_ui_content(const char *lessons, const char *lessons_end, const char *practice, const char *practice_end, const char *texts, const char *texts_end) {
  content[0] = lessons;
  content[1] = lessons_end;
  content[2] = practice;
  content[3] = practice_end;
  content[4] = texts;
  content[5] = texts_end;
}

static uint8_t last_kept[LG_STORE_ROOM];
static uint16_t last_size;
static uint8_t foreign[FOREIGN_MAX];
static uint16_t foreign_size;

static uint8_t *kept_field(uint8_t field) {
  static uint8_t *const places[KEPT_SETTINGS_SIZE] = {&ui.language, &ui.style, &ui.board, &ui.coordinates, &ui.sound, &ui.sound_set, &ui.mode, &ui.level, &ui.side,
                                                        &ui.rules[RULE_DRAFT], &ui.rules[RULE_DONE], &ui.rules[RULE_AFTER], &ui.rules[RULE_BETRAYAL], &ui.rules[RULE_FIRST],
                                                        &ui.confirm, &ui.visibility, &ui.notation, &ui.zen, &ui.names,
                                                        &ui.theme, &ui.shape, &ui.disc_palette, &ui.koma_palette, &ui.holiday_board, &ui.holiday_pieces, &ui.speed};
  return places[field];
}

static uint8_t *write_block(uint8_t *out, uint8_t what, uint16_t size) {
  out[0] = what;
  out[1] = (uint8_t)size;
  out[2] = (uint8_t)(size >> 8);
  return out + KEPT_BLOCK;
}

static uint16_t write_kept(uint8_t *out) {
  uint8_t *at = out;
  uint16_t size;
  uint8_t field;
  *at++ = KEPT_FORM;
  at = write_block(at, KEPT_SETTINGS, KEPT_SETTINGS_SIZE);
  for (field = 0; field < KEPT_SETTINGS_SIZE; field++) *at++ = *kept_field(field);
  /* A game that is over is not kept, nor one too long to be written by its moves. */
  size = unfinished() ? lg_play_save(&game_play, at + KEPT_BLOCK + 1) : 0;
  if (size) {
    at = write_block(at, KEPT_GAME, (uint16_t)(size + 1));
    *at = ui.bottom;
    at += size + 1;
  }
  /* What the player did with the puzzles: the rating, the puzzles tried, the days and the records. */
  size = lg_training_keep(at + KEPT_BLOCK);
  at = write_block(at, KEPT_TRAINING, size) + size;
  /* What the player learned: the stars of the lessons, the practice positions done, the best rounds of the coordinates. */
  size = lg_learn_keep(at + KEPT_BLOCK);
  at = write_block(at, KEPT_LEARN, size) + size;
  /* The achievements of a game, once there is one. */
  if (ui.feats) {
    at = write_block(at, KEPT_FEATS, 1);
    *at++ = ui.feats;
  }
  memcpy(at, foreign, foreign_size);
  return (uint16_t)(at + foreign_size - out);
}

/* A value out of what this game knows, as a later game may have written, leaves the setting as it is. */
static void read_kept(const uint8_t *kept, uint16_t size) {
  static const uint8_t limits[KEPT_SETTINGS_SIZE] = {LG_LANGUAGES, STYLES, BOARDS, 2, 2, LG_SOUND_SETS, 4, LG_PLAY_LEVELS, 3, 3, 2, 4, 2, 2, 2, 3, 2, 2, 2, THEMES, SHAPES, PALETTES, PALETTES, HOLIDAY_LOOKS + 1, HOLIDAY_LOOKS + 1, 2};
  const uint8_t *block;
  uint16_t at = 1;
  uint16_t length;
  uint8_t field;
  if (!kept || !size || kept[0] != KEPT_FORM) return;
  while (size - at >= KEPT_BLOCK) {
    block = kept + at + KEPT_BLOCK;
    length = (uint16_t)(kept[at + 1] | (kept[at + 2] << 8));
    if (length > size - at - KEPT_BLOCK) return;
    if (kept[at] == KEPT_SETTINGS) {
      for (field = 0; field < KEPT_SETTINGS_SIZE && field < length; field++) {
        if (block[field] < limits[field]) *kept_field(field) = block[field];
      }
    } else if (kept[at] == KEPT_GAME) {
      ui.started = length > 1 && lg_play_load(&game_play, block + 1, (uint16_t)(length - 1)) && game_play.game.outcome == LG_ONGOING;
      /* The computer on both sides is no game this one starts, and the person's side is the one the computer is not on. */
      if (ui.started && game_play.computer[LG_WHITE] && game_play.computer[LG_BLACK]) ui.started = false;
      if (ui.started) {
        ui.bottom = game_play.computer[LG_WHITE] ? LG_BLACK : LG_WHITE;
        ui.cursor = LG_SQUARE(4, ui.bottom == LG_WHITE ? 2 : 6);
      } else {
        memset(&game_play, 0, sizeof game_play);
      }
    } else if (kept[at] == KEPT_FEATS) {
      if (length) ui.feats = block[0] & ((1 << FEAT_TRAITOR) | (1 << FEAT_SHADOW));
    } else if (kept[at] == KEPT_LEARN) {
      lg_learn_restore(block, length);
    } else if (kept[at] == KEPT_TRAINING) {
      lg_training_restore(block, length);
    } else if (length <= FOREIGN_MAX - KEPT_BLOCK - foreign_size) {
      memcpy(foreign + foreign_size, kept + at, (size_t)(KEPT_BLOCK + length));
      foreign_size = (uint16_t)(foreign_size + KEPT_BLOCK + length);
    }
    at = (uint16_t)(at + KEPT_BLOCK + length);
  }
}

uint16_t lg_ui_keep(uint8_t *out) {
  uint16_t size;
  /* A move that waits to be confirmed is not made yet: nothing is written until it is confirmed or given up. */
  if (ui.pending) return 0;
  size = write_kept(out);
  if (size == last_size && memcmp(out, last_kept, size) == 0) return 0;
  memcpy(last_kept, out, size);
  last_size = size;
  return size;
}

void lg_ui_start(uint8_t language, uint16_t seed, const uint8_t *kept, uint16_t kept_size, bool keeps) {
  memset(&ui, 0, sizeof ui);
  memset(&game_play, 0, sizeof game_play);
  game_custom = false;
  ui.play = &game_play;
  foreign_size = 0;
  ui.language = language < LG_LANGUAGES ? language : LG_ENGLISH;
  ui.seed = seed;
  ui.level = 1;
  ui.think_nodes = think_nodes;
  ui.keeps = keeps;
  ui.tr.message = T_COUNT;
  lg_training_start(puzzles_text, puzzles_end, (uint32_t)seed * 2654435761u + 1);
  lg_learn_start(content[0], content[1], content[2], content[3], content[4], content[5]);
  learn_reset();
  analysis_reset();
  read_kept(kept, kept_size);
  apply_speed();
  /* What was read is what the file has: nothing is written until something changes. */
  last_size = write_kept(last_kept);
  ui.screen = LG_SCREEN_OPENING;
  ui.dark = FADE;
  ui.focus = unfinished() ? HOME_CONTINUE : HOME_COMPUTER;
  ui.dirty = true;
}

bool inside(int16_t x, int16_t y, int16_t left, int16_t top, int16_t width, int16_t height) {
  return x >= left && y >= top && x < left + width && y < top + height;
}

void lg_ui_touch(int16_t x, int16_t y) {
  uint8_t group;
  uint8_t option;
  uint8_t role;
  uint8_t square;
  int16_t left;
  int16_t top;
  int16_t width;
  int16_t height;
  bool solving;

  if (ui.screen == LG_SCREEN_OPENING) {
    skip_opening();
    return;
  }
  ui.keys = false;
  ui.dirty = true;
  if (learn_touch(x, y)) return;
  if (ui.screen == LG_SCREEN_HOME) {
    for (option = 0; option < HOME_ITEMS; option++) {
      home_box(option, &left, &top, &width, &height);
      if (!home_shown(option) || !inside(x, y, left, top, width, height)) continue;
      choose_home(option);
      return;
    }
    return;
  }
  if (ui.screen == LG_SCREEN_SETTINGS) {
    back_box(&left, &top, &width, &height);
    if (inside(x, y, left, top, width, height)) {
      go_home(HOME_SETTINGS);
      return;
    }
    for (option = 0; option < PAGES; option++) {
      page_box(option, &left, &top, &width, &height);
      if (!inside(x, y, left, top, width, height)) continue;
      choose_page(option);
      return;
    }
    for (group = PAGE_FIRST[ui.page]; group < page_end(ui.page); group++) {
      for (option = 0; option < setting_options(group); option++) {
        setting_box(group, option, &left, &top, &width, &height);
        if (!inside(x, y, left, top, width, height)) continue;
        choose_setting(group, option);
        return;
      }
    }
    return;
  }
  if (ui.screen == LG_SCREEN_ABOUT) {
    back_box(&left, &top, &width, &height);
    if (inside(x, y, left, top, width, height)) go_home(HOME_ABOUT);
    return;
  }
  if (ui.screen == LG_SCREEN_FEATS) {
    back_box(&left, &top, &width, &height);
    if (inside(x, y, left, top, width, height)) go_home(HOME_FEATS);
    for (option = 0; option < FEATS; option++) {
      feat_box(option, &left, &top, &width, &height);
      if (inside(x, y, left, top, width, height)) ui.item = option;
    }
    return;
  }
  if (ui.screen == LG_SCREEN_PUZZLES) {
    back_box(&left, &top, &width, &height);
    if (inside(x, y, left, top, width, height)) {
      go_home(HOME_PUZZLES);
      return;
    }
    for (option = 0; option < HUB_ITEMS; option++) {
      hub_box(option, &left, &top, &width, &height);
      if (!inside(x, y, left, top, width, height)) continue;
      choose_hub(option);
      return;
    }
    return;
  }
  if (ui.screen == LG_SCREEN_SETUP) {
    for (group = 0; group < SETUP_GROUPS; group++) {
      if (!group_shown(group)) continue;
      for (option = 0; option < options_of(group); option++) {
        option_box(group, option, &left, &top, &width, &height);
        if (!inside(x, y, left, top, width, height)) continue;
        choose_option(group, option);
        return;
      }
    }
    return;
  }
  if (ui.screen == LG_SCREEN_RULES) {
    for (group = 0; group < RULE_PLACES; group++) {
      if (group < RULE_GROUPS && !rule_shown(group)) continue;
      for (option = 0; option < rule_options(group); option++) {
        rule_box(group, option, &left, &top, &width, &height);
        if (!inside(x, y, left, top, width, height)) continue;
        choose_rule(group, option);
        return;
      }
    }
    return;
  }
  if (ui.overlay != OVER_NONE) {
    top = overlay_top();
    if (!inside(x, y, MENU_X, (int16_t)(top + 7), MENU_WIDTH, (int16_t)(overlay_items() * MENU_ROW))) {
      choose_item(overlay_way_out());
      return;
    }
    choose_item((uint8_t)((y - top - 7) / MENU_ROW));
    return;
  }
  if (analysis_touch(x, y)) return;
  if (ui.pending) {
    if (inside(x, y, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) confirm(true);
    else if (inside(x, y, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) confirm(false);
    return;
  }
  if (ui.review) {
    /* The left half of the board is a move back, the right half a move on. */
    if (square_at(x, y) != LG_NO_SQUARE) review_step(x < BOARD_X + BOARD_SIZE / 2 ? REVIEW_BACK : REVIEW_ON);
    if (inside(x, y, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) leave_review();
    if (inside(x, y, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) open_menu();
    return;
  }
  /* A puzzle takes moves only while it waits for the solver's. */
  solving = (ui.screen != LG_SCREEN_PUZZLE || ui.tr.phase == SOLVING) && learn_moves();
  square = square_at(x, y);
  if (square != LG_NO_SQUARE) {
    if (!solving) return;
    ui.cursor = square;
    after(lg_play_pick_square(ui.play, square));
    return;
  }
  if (inside(x, y, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) {
    open_menu();
    return;
  }
  if (inside(x, y, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) {
    if (ui.screen == LG_SCREEN_PUZZLE) do_puzzle_action();
    else if (learn_act() || analysis_act()) return;
    else if (done_offered() && lg_play_declare_done(ui.play)) moved();
    else if (can_review()) review_show(game_play.recorded);
    return;
  }
  if (solving && x >= HAND_X && y >= HAND_Y && y < HAND_Y + 7 * HAND_CELL_HEIGHT) {
    role = role_at(ui.play->game.position.hands[near_color()], (uint8_t)(((y - HAND_Y) / HAND_CELL_HEIGHT) * 2 + (x - HAND_X) / HAND_CELL_WIDTH));
    if (role < LG_ROLES) lg_play_pick_hand(ui.play, role);
  }
}

/* The next role the side to move has in hand, going forwards or backwards from the one picked. */
static void pick_next_role(bool forwards) {
  const uint8_t *hand = ui.play->game.position.hands[ui.play->game.position.turn];
  uint8_t role = ui.play->pick == LG_PICK_HAND ? ui.play->picked : (uint8_t)(forwards ? LG_ROLES - 1 : 0);
  uint8_t tried;
  if (!lg_play_person_to_move(ui.play)) return;
  for (tried = 0; tried < LG_ROLES; tried++) {
    role = (uint8_t)((role + (forwards ? 1 : LG_ROLES - 1)) % LG_ROLES);
    if (!hand[role]) continue;
    if (ui.play->pick == LG_PICK_HAND && ui.play->picked == role) return;
    lg_play_pick_hand(ui.play, role);
    return;
  }
}

void move_cursor(uint8_t key) {
  int8_t file = (int8_t)lg_file_of[ui.cursor];
  int8_t rank = (int8_t)lg_rank_of[ui.cursor];
  int8_t turn = ui.bottom == LG_BLACK ? -1 : 1;
  if (key == LG_KEY_UP) rank = (int8_t)(rank + turn);
  if (key == LG_KEY_DOWN) rank = (int8_t)(rank - turn);
  if (key == LG_KEY_RIGHT) file = (int8_t)(file + turn);
  if (key == LG_KEY_LEFT) file = (int8_t)(file - turn);
  if (file < 0 || rank < 0 || file >= LG_BOARD_SIZE || rank >= LG_BOARD_SIZE) return;
  ui.cursor = LG_SQUARE(file, rank);
}

static void home_key(uint8_t key) {
  uint8_t first = unfinished() ? HOME_CONTINUE : HOME_COMPUTER;
  uint8_t row;
  uint8_t column;
  uint8_t across;
  if (ui.focus < first || ui.focus >= HOME_ITEMS) ui.focus = first;
  row = home_row(ui.focus);
  column = home_column(ui.focus);
  if (key == LG_KEY_A || key == LG_KEY_START) {
    choose_home(key == LG_KEY_START && row >= 3 ? first : ui.focus);
  } else if (key == LG_KEY_DOWN || key == LG_KEY_UP) {
    if (key == LG_KEY_DOWN) row = row == HOME_ROWS - 1 ? first : (uint8_t)(row + 1);
    else row = row == first ? HOME_ROWS - 1 : (uint8_t)(row - 1);
    across = (uint8_t)(HOME_ROW_FIRST[row + 1] - HOME_ROW_FIRST[row]);
    ui.focus = (uint8_t)(HOME_ROW_FIRST[row] + (column < across ? column : across - 1));
  } else if ((key == LG_KEY_LEFT || key == LG_KEY_RIGHT) && row >= 2) {
    across = (uint8_t)(HOME_ROW_FIRST[row + 1] - HOME_ROW_FIRST[row]);
    ui.focus = (uint8_t)(HOME_ROW_FIRST[row] + (column + (key == LG_KEY_RIGHT ? 1 : across - 1)) % across);
  }
}

static void hub_key(uint8_t key) {
  if (key == LG_KEY_B || key == LG_KEY_START) go_home(HOME_PUZZLES);
  else if (key == LG_KEY_A) choose_hub(ui.focus);
  else if (key == LG_KEY_DOWN) ui.focus = (uint8_t)((ui.focus + 1) % (HUB_ITEMS + 1));
  else if (key == LG_KEY_UP) ui.focus = (uint8_t)((ui.focus + HUB_ITEMS) % (HUB_ITEMS + 1));
}

/* The directions go down the way back, the pages and the settings of the open page; L and R turn the page from anywhere. */
static void settings_key(uint8_t key) {
  uint8_t places = (uint8_t)(ON_SETTING + page_end(ui.page) - PAGE_FIRST[ui.page]);
  uint8_t setting = (uint8_t)(PAGE_FIRST[ui.page] + ui.focus - ON_SETTING);
  uint8_t options;
  bool on_pages = ui.focus == ON_PAGES && (key == LG_KEY_LEFT || key == LG_KEY_RIGHT || key == LG_KEY_A);
  if (key == LG_KEY_B || key == LG_KEY_START || (key == LG_KEY_A && ui.focus == ON_BACK)) {
    go_home(HOME_SETTINGS);
  } else if (key == LG_KEY_L || key == LG_KEY_R || on_pages) {
    ui.page = (uint8_t)((ui.page + (key == LG_KEY_L || key == LG_KEY_LEFT ? PAGES - 1 : 1)) % PAGES);
    if (ui.focus > ON_PAGES) ui.focus = ON_SETTING;
  } else if (key == LG_KEY_UP || key == LG_KEY_DOWN) {
    ui.focus = (uint8_t)((ui.focus + (key == LG_KEY_DOWN ? 1 : places - 1)) % places);
  } else if (ui.focus >= ON_SETTING && key == LG_KEY_A && setting == SET_SOUND_SET) {
    /* On the sound sets A is a touch on the one chosen, which plays its next sound; the directions change the set. */
    choose_setting(setting, ui.sound_set);
  } else if (ui.focus >= ON_SETTING && (key == LG_KEY_RIGHT || key == LG_KEY_A || key == LG_KEY_LEFT)) {
    options = setting_options(setting);
    choose_setting(setting, (uint8_t)((setting_get(setting) + (key == LG_KEY_LEFT ? options - 1 : 1)) % options));
  }
}

static void setup_key(uint8_t key) {
  uint8_t options = options_of(ui.focus);
  if (key == LG_KEY_B) {
    leave_setup();
  } else if (key == LG_KEY_START) {
    start_game();
  } else if (key == LG_KEY_A && ui.focus >= SETUP_PLAY) {
    choose_option(ui.focus, 0);
  } else if (key == LG_KEY_UP || key == LG_KEY_DOWN) {
    do {
      ui.focus = (uint8_t)((ui.focus + (key == LG_KEY_DOWN ? 1 : SETUP_GROUPS - 1)) % SETUP_GROUPS);
    } while (!group_shown(ui.focus));
  } else if (ui.focus < SETUP_PLAY && (key == LG_KEY_RIGHT || key == LG_KEY_A)) {
    *chosen_of(ui.focus) = (uint8_t)((*chosen_of(ui.focus) + 1) % options);
  } else if (ui.focus < SETUP_PLAY && key == LG_KEY_LEFT) {
    *chosen_of(ui.focus) = (uint8_t)((*chosen_of(ui.focus) + options - 1) % options);
  }
}

void lg_ui_key(uint8_t key) {
  uint8_t items;
  bool solving;
  if (ui.screen == LG_SCREEN_OPENING) {
    skip_opening();
    return;
  }
  ui.keys = true;
  ui.dirty = true;
  if (learn_key(key)) return;
  if (ui.screen == LG_SCREEN_HOME) {
    home_key(key);
    return;
  }
  if (ui.screen == LG_SCREEN_SETTINGS) {
    settings_key(key);
    return;
  }
  if (ui.screen == LG_SCREEN_ABOUT) {
    if (key == LG_KEY_A || key == LG_KEY_B || key == LG_KEY_START) go_home(HOME_ABOUT);
    return;
  }
  if (ui.screen == LG_SCREEN_FEATS) {
    /* Up and down over the three of them and the way back, which A takes as B does from anywhere. */
    if (key == LG_KEY_B || key == LG_KEY_START || (key == LG_KEY_A && ui.item == FEATS)) go_home(HOME_FEATS);
    else if (key == LG_KEY_DOWN) ui.item = (uint8_t)((ui.item + 1) % (FEATS + 1));
    else if (key == LG_KEY_UP) ui.item = (uint8_t)((ui.item + FEATS) % (FEATS + 1));
    return;
  }
  if (ui.screen == LG_SCREEN_SETUP) {
    setup_key(key);
    return;
  }
  if (ui.screen == LG_SCREEN_RULES) {
    rules_key(key);
    return;
  }
  if (ui.screen == LG_SCREEN_PUZZLES) {
    hub_key(key);
    return;
  }
  if (ui.overlay != OVER_NONE) {
    items = overlay_items();
    if (key == LG_KEY_UP) ui.item = (uint8_t)((ui.item + items - 1) % items);
    else if (key == LG_KEY_DOWN) ui.item = (uint8_t)((ui.item + 1) % items);
    else if (key == LG_KEY_A) choose_item(ui.item);
    else if (key == LG_KEY_B || key == LG_KEY_START) choose_item(overlay_way_out());
    return;
  }
  if (analysis_key(key)) return;
  if (ui.pending) {
    if (key == LG_KEY_A || key == LG_KEY_Y) confirm(true);
    else if (key == LG_KEY_B || key == LG_KEY_START || key == LG_KEY_SELECT) confirm(false);
    return;
  }
  if (ui.review) {
    /* Across for a move back or on, up and down for the start and the end; anything else goes back to the game. */
    if (key == LG_KEY_LEFT || key == LG_KEY_L) review_step(REVIEW_BACK);
    else if (key == LG_KEY_RIGHT || key == LG_KEY_R) review_step(REVIEW_ON);
    else if (key == LG_KEY_UP) review_step(REVIEW_START);
    else if (key == LG_KEY_DOWN) review_step(REVIEW_END);
    else if (key == LG_KEY_START || key == LG_KEY_SELECT) open_menu();
    else if (key != LG_KEY_A) leave_review();
    return;
  }
  solving = (ui.screen != LG_SCREEN_PUZZLE || ui.tr.phase == SOLVING) && learn_moves();
  if (key <= LG_KEY_RIGHT) move_cursor(key);
  else if (key == LG_KEY_A && solving) after(lg_play_pick_square(ui.play, ui.cursor));
  else if (key == LG_KEY_B) lg_play_unpick(ui.play);
  else if ((key == LG_KEY_L || key == LG_KEY_R) && solving) pick_next_role(key == LG_KEY_R);
  else if (key == LG_KEY_Y) {
    if (ui.screen == LG_SCREEN_PUZZLE) do_puzzle_action();
    else if (learn_act() || analysis_act()) return;
    else if (done_offered() && lg_play_declare_done(ui.play)) moved();
    else if (can_review()) review_show(game_play.recorded);
  } else if (key == LG_KEY_START || key == LG_KEY_SELECT) open_menu();
}

bool lg_ui_frame(void) {
  bool dirty;
  ui.frames++;
  if (ui.screen == LG_SCREEN_OPENING) {
    ui.opening++;
    if (ui.opening <= FADE) ui.dark = (uint8_t)(FADE - ui.opening);
    else if (ui.opening > FADE + OPENING_STAY) ui.dark = (uint8_t)(ui.opening - FADE - OPENING_STAY);
    if (ui.opening >= 2 * FADE + OPENING_STAY) {
      ui.screen = LG_SCREEN_HOME;
      ui.dirty = true;
    }
  } else if (ui.dark) {
    ui.dark--;
  }
  if (ui.screen == LG_SCREEN_PUZZLE && puzzle_frame()) ui.dirty = true;
  if (learn_frame()) ui.dirty = true;
  if (analysis_frame()) ui.dirty = true;
  if (ui.screen == LG_SCREEN_GAME && ui.overlay == OVER_NONE && !ui.pending && learn_moves() && lg_play_computer_to_move(ui.play)) {
    /* One frame says it is thinking, so the player sees it; then it thinks a little every frame until it has moved. */
    if (!ui.thinking) {
      ui.thinking = true;
      ui.dirty = true;
    } else if (lg_play_computer_think(ui.play, ui.think_nodes)) {
      ui.thinking = false;
      moved();
      ui.dirty = true;
    } else if (!ui.play->thinking) {
      ui.thinking = false;
    }
  }
  dirty = ui.dirty;
  ui.dirty = false;
  return dirty;
}

/* For the tests */

static void middle(int16_t *x, int16_t *y, int16_t width, int16_t height) {
  *x = (int16_t)(*x + width / 2);
  *y = (int16_t)(*y + height / 2);
}

void lg_ui_where_square(uint8_t square, int16_t *x, int16_t *y) {
  square_place(square, x, y);
  middle(x, y, CELL, CELL);
}

void lg_ui_where_hand(uint8_t role, int16_t *x, int16_t *y) {
  hand_place(place_of(ui.play->game.position.hands[near_color()], role), x, y);
  middle(x, y, HAND_CELL_WIDTH, HAND_CELL_HEIGHT);
}

uint8_t lg_ui_feats(uint8_t *daily_level) {
  uint8_t of;
  *daily_level = feat_level(FEAT_DAILY, &of);
  return ui.feats;
}

void lg_ui_where_feat(uint8_t feat, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  feat_box(feat, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_home(uint8_t item, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  home_box(item, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_rule(uint8_t group, uint8_t option, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  rule_box(group, option, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_option(uint8_t group, uint8_t option, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  option_box(group, option, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_day(uint16_t year, uint8_t month, uint8_t day) {
  if (ui.year == year && ui.month == month && ui.day == day) return;
  ui.year = year;
  ui.month = month;
  ui.day = day;
  ui.today = lg_day(year, month, day);
  ui.dirty = true;
}

const lg_puzzle *lg_ui_puzzle(void) { return &puzzle; }

bool lg_ui_review(uint16_t *ply) {
  *ply = ui.review_ply;
  return ui.review;
}

void lg_ui_where_puzzles(uint8_t item, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  hub_box(item, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_page(uint8_t page, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  page_box(page, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_setting(uint8_t setting, uint8_t option, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  setting_box(setting, option, x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_back(int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  back_box(x, y, &width, &height);
  middle(x, y, width, height);
}

void lg_ui_where_done(int16_t *x, int16_t *y) {
  *x = BUTTON_X + BUTTON_WIDTH / 2;
  *y = DONE_Y + BUTTON_HEIGHT / 2;
}

void lg_ui_where_menu(int16_t *x, int16_t *y) {
  *x = BUTTON_X + BUTTON_WIDTH / 2;
  *y = MENU_Y + BUTTON_HEIGHT / 2;
}

void lg_ui_where_item(uint8_t item, int16_t *x, int16_t *y) {
  *x = MENU_X + MENU_WIDTH / 2;
  *y = (int16_t)(overlay_top() + 7 + item * MENU_ROW + MENU_ROW / 2);
}

bool lg_ui_texts_fit(void) {
  static const uint16_t in_menu[] = {T_RESUME, T_TAKE_BACK, T_PLAY_AGAIN, T_NEW_GAME, T_MOVE, T_CAPTURE, T_STACK, T_STACK_BETRAY, T_PLACE, T_PLACE_BETRAY, T_CANCEL};
  /* What the checks change on the way is put back as it was. */
  static struct lg_ui_state before;
  uint16_t text;
  uint8_t i;
  uint8_t option;
  bool fit = true;
  memcpy(&before, &ui, sizeof before);
  for (ui.language = 0; ui.language < LG_LANGUAGES; ui.language++) {
    fit = fit && lg_text_width(&LG_FONT_HEAD, t(T_AGAINST_COMPUTER)) <= 222 && lg_text_width(&LG_FONT_HEAD, t(T_TWO_PLAYERS)) <= 222;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_AGAINST_COMPUTER)) <= 216;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_LEARN)) <= 60 && lg_text_width(&LG_FONT_BOLD, t(T_SETTINGS)) <= 105 && lg_text_width(&LG_FONT_BOLD, t(T_ABOUT)) <= 105;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_TWO_PLAYERS)) <= 92 && lg_text_width(&LG_FONT_BOLD, t(T_PUZZLES)) <= 54;
    fit = fit && learn_fits() && analysis_fits();
    /* The achievements: the site's name for them on its button and on the bar, and each one's name and how it is earned. */
    fit = fit && site_text("achievements.title")[0] && lg_text_width(&LG_FONT_BOLD, site_text("achievements.title")) <= 105;
    for (i = 0; i < FEATS; i++) {
      fit = fit && feat_title(i)[0] && lg_text_width(&LG_FONT_HEAD, feat_title(i)) <= (i == FEAT_DAILY ? 164 : 200) && lg_text_width(&LG_FONT_BOLD, feat_title(i)) <= 92;
      fit = fit && feat_text(i, true)[0] && draw_wrapped(0, &LG_FONT_TEXT, feat_text(i, true), 0, 0, 220, 0) <= 4 * LG_FONT_TEXT.height;
    }
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_FEATS_NOTE), 0, 0, 220, 0) <= 3 * LG_FONT_TEXT.height && lg_text_width(&LG_FONT_TEXT, t(T_FEATS_DAYS)) <= 206;
    /* The casual rule options: each choice in its card, what it means under its name, and the setup's line about them. */
    for (i = 0; i < RULE_GROUPS; i++) {
      for (option = 0; option < rule_options(i); option++) {
        fit = fit && lg_text_width(&LG_FONT_TEXT, rule_name(i, option)) > 0 && lg_text_width(&LG_FONT_TEXT, rule_name(i, option)) <= (i == RULE_DRAFT ? 76 : 118);
        fit = fit && draw_wrapped(0, &LG_FONT_TEXT, rule_help(i, option), 0, 0, 228, 0) <= 3 * LG_FONT_TEXT.height && rule_help(i, option)[0];
      }
    }
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, site_text("create.rules.intro"), 0, 0, 238, 0) <= 4 * LG_FONT_TEXT.height && lg_text_width(&LG_FONT_HEAD, site_text("create.rules.title")) <= 236;
    fit = fit && lg_text_width(&LG_FONT_BOLD, site_text("create.rules.title")) <= 216 && lg_text_width(&LG_FONT_BOLD, site_text("create.rules.reset")) <= 240;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_RULES_ON)) <= 220 && lg_text_width(&LG_FONT_BOLD, t(T_RULES)) <= 72;
    /* A betrayal of some pieces names up to two levels after its words, and a placement may have done after its own. */
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_STACK_BETRAY)) + 34 <= MENU_WIDTH - 24 && lg_text_width(&LG_FONT_BOLD, t(T_PLACE_BETRAY)) + 34 <= MENU_WIDTH - 24;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_PLACE)) + lg_text_width(&LG_FONT_BOLD, t(T_DONE)) + 24 <= MENU_WIDTH - 24;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_BACK_TO_GAME)) <= BUTTON_WIDTH - 2 && lg_text_width(&LG_FONT_BOLD, t(T_MOVES)) <= BUTTON_WIDTH - 2;
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_REVIEW_HINT), 0, 0, 74, 0) <= 5 * LG_FONT_TEXT.height;
    fit = fit && lg_text_width(&LG_FONT_BOLD, LG_LANGUAGE_NAMES[ui.language]) <= 76;
    fit = fit && lg_text_width(&LG_FONT_TEXT, t(T_PIECES)) <= 86 && lg_text_width(&LG_FONT_TEXT, t(T_BOARD)) <= 86 && lg_text_width(&LG_FONT_TEXT, t(T_COORDINATES)) <= 86;
    for (i = 0; i < STYLES; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t((uint16_t)(T_ILLUSTRATED + i))) <= 71;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_SHOW)) <= 71 && lg_text_width(&LG_FONT_BOLD, t(T_HIDE)) <= 71;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_ON)) <= 71 && lg_text_width(&LG_FONT_BOLD, t(T_OFF)) <= 71;
    for (i = 0; i < LG_SOUND_SETS; i++) {
      fit = fit && lg_text_width(&LG_FONT_BOLD, t((uint16_t)(T_SOUND_SET_NAME + i))) <= 71 && lg_text_width(&LG_FONT_HEAD, t((uint16_t)(T_SOUND_SET_NAME + i))) <= 220;
    }
    for (i = 0; i < PAGES; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t((uint16_t)(T_PAGE_NAME + i))) <= 55;
    /* The settings: each name in its place, on two lines at most, and each choice in its card. */
    for (i = 0; i < SETTINGS; i++) {
      for (option = 0; option < setting_options(i); option++) fit = fit && (i == SET_BOARD || i == SET_COLORS || lg_text_width(&LG_FONT_BOLD, setting_name(i, option)) <= (i == SET_VISIBILITY ? 44 : i == SET_LANGUAGE ? 76 : 71));
      fit = fit && (i == SET_LANGUAGE || (setting_label(i)[0] && draw_wrapped(0, &LG_FONT_TEXT, setting_label(i), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height));
    }
    /* The site's names for the colors of the pieces and for the boards of its holidays, as the page of the look shows them. */
    for (ui.shape = 0; ui.shape < SHAPES; ui.shape++) {
      for (ui.disc_palette = 0; ui.disc_palette < PALETTES; ui.disc_palette++) {
        ui.koma_palette = ui.disc_palette;
        fit = fit && pieces_name()[0] && lg_text_width(&LG_FONT_TEXT, pieces_name()) <= 220;
      }
    }
    ui.month = 1;
    ui.day = 1;
    for (ui.holiday_board = 1; ui.holiday_board <= HOLIDAY_LOOKS; ui.holiday_board++) {
      ui.holiday_pieces = ui.holiday_board;
      fit = fit && board_name()[0] && lg_text_width(&LG_FONT_HEAD, board_name()) <= 220 && pieces_name()[0] && lg_text_width(&LG_FONT_TEXT, pieces_name()) <= 220;
    }
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_CONFIRM), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height && draw_wrapped(0, &LG_FONT_TEXT, t(T_VISIBILITY), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height;
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_NOTATION), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height && draw_wrapped(0, &LG_FONT_TEXT, t(T_PIECE_NAMES), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height;
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_SCREEN_HINT), 0, 0, 220, 0) <= 2 * LG_FONT_TEXT.height && lg_text_width(&LG_FONT_TEXT, t(T_CONFIRM_MOVE)) <= BUTTON_WIDTH - 2;
    for (i = 0; i < LG_ROLES; i++) fit = fit && lg_text_width(&LG_FONT_TEXT, JAPANESE_NAMES[i]) > 0 && lg_text_width(&LG_FONT_TEXT, JAPANESE_NAMES[i]) <= 114;
    /* The name of a setting has two lines at most beside its options. */
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_SOUND), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height && draw_wrapped(0, &LG_FONT_TEXT, t(T_SOUND_SET), 0, 0, 86, 0) <= 2 * LG_FONT_TEXT.height;
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_SOUND_HINT), 0, 0, 220, 0) <= 2 * LG_FONT_TEXT.height && lg_text_width(&LG_FONT_TEXT, t(T_TAGLINE)) <= 220;
    fit = fit && lg_text_width(&LG_FONT_HEAD, t(T_CONTINUE)) <= 222 && lg_text_width(&LG_FONT_TEXT, t(T_NOT_KEPT)) <= LG_SCREEN_WIDTH - 8;
    fit = fit && lg_text_width(&LG_FONT_TEXT, t(T_LONG_GAME)) <= LG_SCREEN_WIDTH - 30;
    /* The puzzles: the button beside the board, the rows of their screen, and what the upper screen says of a puzzle. */
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_PUZZLES)) <= 105;
    for (text = T_SOLUTION; text <= T_AGAIN; text++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(text)) <= BUTTON_WIDTH - 2;
    for (text = T_BACK_TO_PUZZLE; text <= T_LEAVE; text++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(text)) <= MENU_WIDTH - 24;
    for (text = T_TASK_MATE; text < T_RIGHT; text++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(text)) + (text < T_TASK_MATERIAL ? 12 : 0) <= LG_SCREEN_WIDTH - 30;
    for (text = T_RIGHT; text <= T_REVEALED; text++) fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(text), 0, 0, 238, 0) <= 3 * LG_FONT_TEXT.height;
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_STREAK_INTRO), 0, 0, 238, 0) <= 4 * LG_FONT_TEXT.height && draw_wrapped(0, &LG_FONT_TEXT, t(T_STORM_INTRO), 0, 0, 238, 0) <= 4 * LG_FONT_TEXT.height;
    fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_ALREADY_TRIED), 0, 0, 146, 0) <= 4 * LG_FONT_TEXT.height && draw_wrapped(0, &LG_FONT_TEXT, t(T_EASY), 0, 0, 146, 0) <= 4 * LG_FONT_TEXT.height;
    fit = fit && lg_text_width(&LG_FONT_TEXT, t(T_DAYS_NONE)) <= 130 && lg_text_width(&LG_FONT_TEXT, t(T_DAYS_ROW)) + 24 <= 130 && lg_text_width(&LG_FONT_TEXT, t(T_PUZZLE_RATING)) <= 180;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_STREAK_OVER)) <= 146 && lg_text_width(&LG_FONT_BOLD, t(T_STORM_OVER)) <= 146 && lg_text_width(&LG_FONT_BOLD, t(T_ALL_SOLVED)) <= 220;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_NEW_RECORD)) <= 146 && draw_wrapped(0, &LG_FONT_TEXT, t(T_BEST_TODAY), 0, 0, 146, 0) <= 2 * LG_FONT_TEXT.height;
    for (text = T_TODAY; text <= T_EVER; text++) fit = fit && lg_text_width(&LG_FONT_TEXT, t(text)) <= 50;
    for (text = 0; text < T_COUNT; text++) fit = fit && t(text) && t(text)[0];
    /* Under the game that was not over, its mode and who it is against fit even when how far it went does not. */
    for (i = 0; i < 4; i++) {
      fit = fit && lg_text_width(&LG_FONT_TEXT, t((uint16_t)(T_MODE_NAME + i))) + lg_text_width(&LG_FONT_TEXT, t(T_TWO_PLAYERS)) + 14 <= 222;
      fit = fit && lg_text_width(&LG_FONT_TEXT, t((uint16_t)(T_MODE_NAME + i))) + lg_text_width(&LG_FONT_TEXT, t(T_LEVEL)) + 24 <= 222;
    }
    for (i = 0; i < BOARDS; i++) fit = fit && lg_text_width(&LG_FONT_HEAD, t((uint16_t)(T_BOARD_NAME + i))) <= 220;
    /* The hint under the name of the board has two lines at most, and what is said about the game ends on its screen. */
    fit = fit && draw_about_text(0) - LG_FONT_TEXT.height <= LG_SCREEN_HEIGHT - 4 && lg_text_width(&LG_FONT_TEXT, t(T_CONTRIBUTORS)) <= LG_SCREEN_WIDTH - 8;
    fit = fit && lg_text_width(&LG_FONT_BOLD, LG_SOURCE) <= 240 && lg_text_width(&LG_FONT_TEXT, t(T_ABOUT_SUPPORT)) + 5 + lg_text_width(&LG_FONT_BOLD, LG_SUPPORT) <= 244;
    for (i = 0; i < 4; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t((uint16_t)(T_MODE_NAME + i))) <= 116;
    for (i = 0; i < LG_PLAY_LEVELS; i++) {
      fit = fit && lg_text_width(&LG_FONT_HEAD, t((uint16_t)(T_LEVEL_NAME + i))) <= 150;
      fit = fit && lg_text_width(&LG_FONT_TEXT, t((uint16_t)(T_LEVEL_HINT + i))) <= 220;
    }
    for (i = 0; i < 3; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t((uint16_t)(T_WHITE + i))) <= 57;
    for (i = 0; i < sizeof in_menu / sizeof in_menu[0]; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(in_menu[i])) <= MENU_WIDTH - 24;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_DONE)) <= BUTTON_WIDTH - 6 && lg_text_width(&LG_FONT_BOLD, t(T_MENU)) <= BUTTON_WIDTH - 6;
    /* The names beside the pieces of a tower end where their box does. */
    for (i = 0; i < LG_ROLES; i++) fit = fit && lg_text_width(&LG_FONT_TEXT, t((uint16_t)(T_PIECE + i))) <= 114;
    for (text = T_YOUR_TURN; text <= T_DRAW; text++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(text)) <= LG_SCREEN_WIDTH - 30;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_LAST_MOVES)) <= 146 && lg_text_width(&LG_FONT_TEXT, t(T_TAGLINE)) <= LG_SCREEN_WIDTH - 8;
  }
  memcpy(&ui, &before, sizeof ui);
  return fit;
}
