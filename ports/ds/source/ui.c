/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ui.h"

#include <string.h>

#include "../../core/ligungi_ai.h"
#include "texts.h"

/* The colors of the site's dark theme and of its board. */
#define C_BACK LG_RGB(0x16, 0x15, 0x12)
#define C_PANEL LG_RGB(0x26, 0x24, 0x21)
#define C_RAISED LG_RGB(0x3A, 0x37, 0x33)
#define C_TEXT LG_RGB(0xBA, 0xBA, 0xBA)
#define C_BRIGHT LG_RGB(0xF2, 0xF0, 0xEC)
#define C_DIM LG_RGB(0x7C, 0x79, 0x74)
#define C_ACCENT LG_RGB(0x62, 0x99, 0x24)
#define C_BLUE LG_RGB(0x36, 0x92, 0xE7)
#define C_RED LG_RGB(0xDC, 0x46, 0x3C)
#define C_BOARD LG_RGB(0xE3, 0xC3, 0x89)
#define C_LINE LG_RGB(0x87, 0x6E, 0x46)
#define C_LAST LG_RGB(0x9B, 0xC7, 0x00)
#define C_PICK LG_RGB(0x14, 0x55, 0x1E)
#define C_GO LG_RGB(0x2E, 0x6E, 0x32)
#define C_TAKE LG_RGB(0xC8, 0x2D, 0x1E)
#define C_WHITE_FACE LG_RGB(0xF6, 0xF1, 0xE7)
#define C_WHITE_RIM LG_RGB(0x8C, 0x82, 0x72)
#define C_WHITE_INK LG_RGB(0x1B, 0x1B, 0x1B)
#define C_BLACK_FACE LG_RGB(0x2B, 0x2B, 0x2B)
/* Lighter than the piece, unlike the site's: the edge of a black piece under another black one must show. */
#define C_BLACK_RIM LG_RGB(0x74, 0x74, 0x74)
#define C_BLACK_INK LG_RGB(0xF4, 0xF1, 0xEA)

/* The board on the lower screen: nine squares of 20 pixels, with the rulebook's numbers above and to the right. */
#define CELL 20
#define BOARD_X 0
#define BOARD_Y 12
#define BOARD_SIZE (CELL * LG_BOARD_SIZE)
/* How far up each piece of a tower is drawn from the one under it: less in a tower of three, to stay in its square. */
#define TOWER_STEP(height) ((height) == LG_MAX_HEIGHT ? 2 : 3)

/* The hand beside it: the 14 roles in two columns, always in the same places, and two buttons under them. */
#define HAND_X 192
#define HAND_Y 2
#define HAND_CELL_WIDTH 32
#define HAND_CELL_HEIGHT 22
#define BUTTON_X 194
#define BUTTON_WIDTH 60
#define BUTTON_HEIGHT 15
#define DONE_Y 158
#define MENU_Y 175

/* A menu over the board. */
#define MENU_X 40
#define MENU_WIDTH 176
#define MENU_ROW 24

/* The setup screen: four rows of choices and the button that starts the game. */
enum { GROUP_MODE, GROUP_OPPONENT, GROUP_SIDE, GROUP_LANGUAGE, GROUP_PLAY, GROUPS };
#define TWO_PLAYERS 3
#define SIDE_RANDOM 2

enum { OVER_NONE, OVER_MENU, OVER_CHOICE };
enum { MENU_RESUME, MENU_TAKE_BACK, MENU_AGAIN, MENU_NEW, MENU_ITEMS };

/* The kanji of the pieces, in the order of the roles, then the marks of the rulebook notation. */
static const uint16_t KANJI[LG_ROLES] = {0x5E25, 0x5927, 0x4E2D, 0x5C0F, 0x4F8D, 0x69CD, 0x99AC, 0x5FCD, 0x7826, 0x5175, 0x7832, 0x5F13, 0x7B52, 0x8B00};
#define KANJI_PLACED 0x65B0
#define KANJI_TAKES 0x53D6
#define KANJI_BETRAYS 0x8FD4
#define KANJI_DONE_1 0x6E08
#define KANJI_DONE_2 0x307F

#define LOG_LINES 6

typedef struct {
  lg_rulebook parts;
  uint8_t color;
  uint16_t number;
} logged;

static struct {
  uint8_t screen;
  uint8_t overlay;
  uint8_t language;
  uint8_t mode;
  uint8_t opponent;
  uint8_t side;
  uint8_t focus;
  uint8_t item;
  uint8_t cursor;
  /* The color that sits at the bottom of the board, and whether a button was used last, which shows the cursor. */
  uint8_t bottom;
  bool keys;
  bool thinking;
  bool dirty;
  uint16_t seed;
  uint32_t frames;
  logged log[LOG_LINES];
  uint8_t logged_count;
  lg_play play;
} ui;

static lg_position scratch;
static lg_move reach[64];

uint8_t lg_ui_screen(void) { return ui.screen; }
const lg_play *lg_ui_play(void) { return &ui.play; }

static const char *t(uint8_t text) { return lg_t(ui.language, text); }

static bool two_players(void) { return !ui.play.computer[LG_WHITE] && !ui.play.computer[LG_BLACK]; }

/* The hand on the lower screen: the side to move between two people, and otherwise the person's. */
static uint8_t near_color(void) { return two_players() ? ui.play.game.position.turn : ui.bottom; }

/* Numbers, since the console's own printing of them is far larger than this. */
static char *write_number(char *out, uint16_t value) {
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

/* Drawing */

enum { ON_BOARD, IN_HAND, LARGE };

/* A piece with its middle at a place. `covered` is one under another in a tower, which shows only its edge. */
static void draw_piece(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t piece, uint8_t size, bool covered) {
  bool white = LG_COLOR_OF(piece) == LG_WHITE;
  const lg_font *kanji = size == LARGE ? &LG_FONT_KANJI_LARGE : size == IN_HAND ? &LG_FONT_KANJI : &LG_FONT_KANJI_BOARD;
  uint16_t disc = size == LARGE ? LG_SHAPE_DISC_LARGE : size == IN_HAND ? LG_SHAPE_DISC : LG_SHAPE_DISC_BOARD;
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, disc, x, y, white ? C_WHITE_FACE : C_BLACK_FACE);
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, (uint16_t)(disc + 1), x, y, white ? C_WHITE_RIM : C_BLACK_RIM);
  if (!covered) lg_glyph_draw(canvas, kanji, KANJI[LG_ROLE_OF(piece)], x, y, white ? C_WHITE_INK : C_BLACK_INK);
}

static void draw_button(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, const char *label, bool chosen, bool focused, bool enabled) {
  lg_fill(canvas, x, y, width, height, chosen ? C_ACCENT : C_PANEL);
  if (focused) lg_frame(canvas, x, y, width, height, C_BLUE);
  lg_text_centered(canvas, &LG_FONT_BOLD, label, (int16_t)(x + width / 2), (int16_t)(y + height / 2 + 4), !enabled ? C_DIM : chosen ? C_BRIGHT : C_TEXT);
}

/* Text broken at its spaces to fit a width. Returns the baseline after the last line. */
static int16_t draw_wrapped(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, int16_t width, lg_color color) {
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
        lg_text(canvas, font, line, x, y, color);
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
    lg_text(canvas, font, line, x, y, color);
    y = (int16_t)(y + font->height);
  }
  return y;
}

/* Setup */

static uint8_t options_of(uint8_t group) {
  return group == GROUP_MODE || group == GROUP_OPPONENT ? 4 : group == GROUP_PLAY ? 1 : 3;
}

static uint8_t *chosen_of(uint8_t group) {
  return group == GROUP_MODE ? &ui.mode : group == GROUP_OPPONENT ? &ui.opponent : group == GROUP_SIDE ? &ui.side : &ui.language;
}

static const char *option_text(uint8_t group, uint8_t option) {
  if (group == GROUP_MODE) return t((uint8_t)(T_MODE_NAME + option));
  if (group == GROUP_OPPONENT) return t((uint8_t)(option == TWO_PLAYERS ? T_TWO_PLAYERS : T_COMPUTER + option));
  if (group == GROUP_SIDE) return t((uint8_t)(T_WHITE + option));
  if (group == GROUP_LANGUAGE) return LG_LANGUAGE_NAMES[option];
  return t(T_PLAY);
}

/* Where an option of the setup is on the lower screen. */
static void option_box(uint8_t group, uint8_t option, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  static const int16_t tops[GROUPS] = {14, 66, 118, 151, 172};
  *height = group == GROUP_PLAY ? 18 : 17;
  *y = tops[group];
  if (group == GROUP_PLAY) {
    *x = 4;
    *width = 248;
  } else if (options_of(group) == 4) {
    *x = (int16_t)(4 + (option % 2) * 126);
    *y = (int16_t)(*y + (option / 2) * 19);
    *width = 122;
  } else {
    *x = (int16_t)(4 + option * 84);
    *width = 80;
  }
}

static bool group_enabled(uint8_t group) { return group != GROUP_SIDE || ui.opponent != TWO_PLAYERS; }

static void draw_setup(const lg_canvas *top, const lg_canvas *bottom) {
  static const uint8_t labels[GROUPS] = {T_MODE, T_OPPONENT, T_SIDE, T_LANGUAGE, T_PLAY};
  static const int16_t label_lines[GROUPS] = {10, 62, 114, 147, 0};
  uint8_t group;
  uint8_t option;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;

  lg_fill(top, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_BACK);
  lg_text_centered(top, &LG_FONT_TITLE, "ligungi", LG_SCREEN_WIDTH / 2, 62, C_BRIGHT);
  lg_text_centered(top, &LG_FONT_TEXT, t(T_TAGLINE), LG_SCREEN_WIDTH / 2, 84, C_TEXT);
  lg_fill(top, 24, 104, LG_SCREEN_WIDTH - 48, 1, C_RAISED);
  lg_text(top, &LG_FONT_BOLD, t((uint8_t)(T_MODE_NAME + ui.mode)), 24, 126, C_ACCENT);
  draw_wrapped(top, &LG_FONT_TEXT, t((uint8_t)(T_MODE_ABOUT + ui.mode)), 24, 142, LG_SCREEN_WIDTH - 48, C_TEXT);

  lg_fill(bottom, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_BACK);
  for (group = 0; group < GROUPS; group++) {
    if (group != GROUP_PLAY) lg_text(bottom, &LG_FONT_TEXT, t(labels[group]), 6, label_lines[group], group_enabled(group) ? C_TEXT : C_DIM);
    for (option = 0; option < options_of(group); option++) {
      option_box(group, option, &x, &y, &width, &height);
      draw_button(bottom, x, y, width, height, option_text(group, option), group == GROUP_PLAY || (group_enabled(group) && *chosen_of(group) == option),
                  ui.keys && ui.focus == group && (group == GROUP_PLAY || *chosen_of(group) == option), group_enabled(group));
    }
  }
}

/* Game */

static void clear_log(void) { ui.logged_count = 0; }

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
  if (ui.play.moved) log_move(&ui.play.last_parts, ui.play.last_color, ui.play.recorded);
}

/* After taking back, the last moves are read again from the record: they were legal, so they are only applied. */
static void log_again(void) {
  lg_rulebook parts;
  uint16_t i;
  uint8_t color;
  clear_log();
  memcpy(&scratch, &ui.play.start, sizeof scratch);
  for (i = 0; i < ui.play.recorded; i++) {
    color = scratch.turn;
    if (i + LOG_LINES >= ui.play.recorded) {
      lg_rulebook_parts(&scratch, &ui.play.record[i], &parts);
      log_move(&parts, color, (uint16_t)(i + 1));
    }
    lg_apply(&scratch, &ui.play.record[i]);
  }
}

static void start_game(void) {
  uint8_t level = (uint8_t)(ui.opponent + 1);
  uint8_t person = ui.side == SIDE_RANDOM ? (uint8_t)((ui.frames >> 1) & 1) : ui.side;
  bool two = ui.opponent == TWO_PLAYERS;
  /* Never 0, which the computer's chance does not take as a seed. */
  lg_ai_seed((uint16_t)((ui.seed + ui.frames * 31) | 1));
  /* White always moves first, as on the site. */
  lg_setup(&scratch, ui.mode, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_play_start(&ui.play, &scratch, two || person == LG_WHITE ? 0 : level, two || person == LG_BLACK ? 0 : level);
  ui.bottom = two ? LG_WHITE : person;
  ui.cursor = LG_SQUARE(4, ui.bottom == LG_WHITE ? 2 : 6);
  ui.screen = LG_SCREEN_GAME;
  ui.overlay = OVER_NONE;
  ui.thinking = false;
  clear_log();
}

static void square_place(uint8_t square, int16_t *x, int16_t *y) {
  uint8_t file = lg_file_of[square];
  uint8_t rank = lg_rank_of[square];
  bool turned = ui.bottom == LG_BLACK;
  *x = (int16_t)(BOARD_X + (turned ? LG_BOARD_SIZE - 1 - file : file) * CELL);
  *y = (int16_t)(BOARD_Y + (turned ? rank : LG_BOARD_SIZE - 1 - rank) * CELL);
}

static uint8_t square_at(int16_t x, int16_t y) {
  uint8_t column;
  uint8_t row;
  bool turned = ui.bottom == LG_BLACK;
  if (x < BOARD_X || y < BOARD_Y || x >= BOARD_X + BOARD_SIZE || y >= BOARD_Y + BOARD_SIZE) return LG_NO_SQUARE;
  column = (uint8_t)((x - BOARD_X) / CELL);
  row = (uint8_t)((y - BOARD_Y) / CELL);
  return LG_SQUARE(turned ? LG_BOARD_SIZE - 1 - column : column, turned ? row : LG_BOARD_SIZE - 1 - row);
}

static void hand_place(uint8_t role, int16_t *x, int16_t *y) {
  *x = (int16_t)(HAND_X + (role % 2) * HAND_CELL_WIDTH);
  *y = (int16_t)(HAND_Y + (role / 2) * HAND_CELL_HEIGHT);
}

static bool done_offered(void) {
  return ui.play.game.outcome == LG_ONGOING && ui.play.game.position.phase == LG_DRAFT;
}

static bool done_allowed(void) { return lg_play_person_to_move(&ui.play) && lg_can_declare_done(&ui.play.game.position); }

static void draw_board(const lg_canvas *canvas) {
  const lg_position *position = &ui.play.game.position;
  char number[2] = {0, 0};
  uint8_t square;
  uint8_t i;
  uint8_t level;
  uint8_t height;
  uint8_t marks;
  int16_t x;
  int16_t y;
  bool turned = ui.bottom == LG_BLACK;

  for (i = 0; i < LG_BOARD_SIZE; i++) {
    number[0] = (char)('0' + (turned ? i + 1 : LG_BOARD_SIZE - i));
    lg_text_centered(canvas, &LG_FONT_TEXT, number, (int16_t)(BOARD_X + i * CELL + CELL / 2), 10, C_DIM);
    number[0] = (char)('0' + (turned ? LG_BOARD_SIZE - i : i + 1));
    lg_text_centered(canvas, &LG_FONT_TEXT, number, BOARD_X + BOARD_SIZE + 6, (int16_t)(BOARD_Y + i * CELL + 14), C_DIM);
  }
  lg_fill(canvas, BOARD_X, BOARD_Y, BOARD_SIZE, BOARD_SIZE, C_BOARD);

  if (ui.play.moved && ui.play.last.kind != LG_DONE) {
    square_place(ui.play.last.to, &x, &y);
    lg_tint(canvas, x, y, CELL, CELL, C_LAST, 7);
    if (ui.play.last.kind == LG_MOVE) {
      square_place(ui.play.last.from, &x, &y);
      lg_tint(canvas, x, y, CELL, CELL, C_LAST, 7);
    }
  }
  if (position->phase == LG_PLAY && position->marshal[position->turn] != LG_NO_SQUARE && lg_marshal_attacked(position, position->turn)) {
    square_place(position->marshal[position->turn], &x, &y);
    lg_tint(canvas, x, y, CELL, CELL, C_RED, 10);
  }
  if (ui.play.pick == LG_PICK_SQUARE) {
    square_place(ui.play.picked, &x, &y);
    lg_tint(canvas, x, y, CELL, CELL, C_PICK, 8);
  }
  for (i = 0; i <= LG_BOARD_SIZE; i++) {
    lg_fill(canvas, (int16_t)(BOARD_X + i * CELL - (i == LG_BOARD_SIZE)), BOARD_Y, 1, BOARD_SIZE, C_LINE);
    lg_fill(canvas, BOARD_X, (int16_t)(BOARD_Y + i * CELL - (i == LG_BOARD_SIZE)), BOARD_SIZE, 1, C_LINE);
  }

  for (square = 0; square < LG_SQUARES; square++) {
    square_place(square, &x, &y);
    /* A tower is drawn from its bottom, each piece a little above the one under it, whose edge stays in sight. */
    height = position->height[square];
    for (level = 0; level < height; level++) {
      draw_piece(canvas, (int16_t)(x + CELL / 2), (int16_t)(y + CELL / 2 + (height - 1) * TOWER_STEP(height) / 2 - level * TOWER_STEP(height)), position->board[square][level], ON_BOARD, level + 1 < height);
    }
    marks = ui.play.marks[square];
    if (!marks) continue;
    if (position->height[square]) {
      lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_RING, (int16_t)(x + CELL / 2), (int16_t)(y + CELL / 2), marks & LG_MARK_CAPTURE ? C_TAKE : C_GO);
    } else {
      lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_DOT, (int16_t)(x + CELL / 2), (int16_t)(y + CELL / 2), C_GO);
    }
  }
  if (ui.keys) {
    square_place(ui.cursor, &x, &y);
    lg_frame(canvas, x, y, CELL + 1, CELL + 1, C_BLUE);
    lg_frame(canvas, (int16_t)(x + 1), (int16_t)(y + 1), CELL - 1, CELL - 1, C_BLUE);
  }
}

static void draw_hand(const lg_canvas *canvas) {
  const uint8_t *hand = ui.play.game.position.hands[near_color()];
  char count[4];
  uint8_t role;
  int16_t x;
  int16_t y;
  lg_fill(canvas, HAND_X, 0, LG_SCREEN_WIDTH - HAND_X, LG_SCREEN_HEIGHT, C_PANEL);
  for (role = 0; role < LG_ROLES; role++) {
    hand_place(role, &x, &y);
    if (ui.play.pick == LG_PICK_HAND && ui.play.picked == role) lg_fill(canvas, x, y, HAND_CELL_WIDTH, HAND_CELL_HEIGHT, C_ACCENT);
    if (!hand[role]) {
      lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_RIM, (int16_t)(x + 11), (int16_t)(y + 11), C_RAISED);
      continue;
    }
    draw_piece(canvas, (int16_t)(x + 11), (int16_t)(y + 11), LG_PIECE(role, near_color()), IN_HAND, false);
    write_number(count, hand[role]);
    lg_text(canvas, &LG_FONT_BOLD, count, (int16_t)(x + 23), (int16_t)(y + 15), C_BRIGHT);
  }
  if (done_offered()) draw_button(canvas, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, t(T_DONE), done_allowed(), false, done_allowed());
  draw_button(canvas, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT, t(T_MENU), false, false, true);
}

static uint8_t choice_text(const lg_move *move) {
  if (move->kind == LG_DROP) return LG_BETRAYS_OF(move) ? T_PLACE_BETRAY : T_PLACE;
  if (LG_ACTION_OF(move) == LG_ACT_CAPTURE) return T_CAPTURE;
  if (LG_ACTION_OF(move) == LG_ACT_STACK) return LG_BETRAYS_OF(move) ? T_STACK_BETRAY : T_STACK;
  return T_MOVE;
}

static uint8_t overlay_items(void) { return ui.overlay == OVER_MENU ? MENU_ITEMS : (uint8_t)(ui.play.choice_count + 1); }

static int16_t overlay_top(void) { return (int16_t)((LG_SCREEN_HEIGHT - overlay_items() * MENU_ROW - 8) / 2); }

static bool item_enabled(uint8_t item) {
  return ui.overlay != OVER_MENU || item != MENU_TAKE_BACK || lg_play_can_take_back(&ui.play);
}

static const char *item_text(uint8_t item) {
  static const uint8_t menu[MENU_ITEMS] = {T_RESUME, T_TAKE_BACK, T_PLAY_AGAIN, T_NEW_GAME};
  if (ui.overlay == OVER_MENU) return t(menu[item]);
  return t(item < ui.play.choice_count ? choice_text(&ui.play.choices[item]) : T_CANCEL);
}

static void draw_overlay(const lg_canvas *canvas) {
  int16_t top = overlay_top();
  uint8_t item;
  lg_tint(canvas, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_BACK, 9);
  lg_fill(canvas, MENU_X, top, MENU_WIDTH, (int16_t)(overlay_items() * MENU_ROW + 8), C_BACK);
  lg_frame(canvas, MENU_X, top, MENU_WIDTH, (int16_t)(overlay_items() * MENU_ROW + 8), C_RAISED);
  for (item = 0; item < overlay_items(); item++) {
    draw_button(canvas, MENU_X + 6, (int16_t)(top + 6 + item * MENU_ROW), MENU_WIDTH - 12, MENU_ROW - 4, item_text(item), false, ui.keys && ui.item == item, item_enabled(item));
  }
}

/* A move as the rulebook writes it: the square and the level, the kanji of the piece and the marks. */
static void draw_notation(const lg_canvas *canvas, const lg_rulebook *parts, int16_t x, int16_t y, lg_color color) {
  char text[8];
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

static void draw_turn_disc(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t color) {
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_DOT, x, y, color == LG_WHITE ? C_WHITE_FACE : C_BLACK_FACE);
  lg_frame(canvas, (int16_t)(x - 5), (int16_t)(y - 5), 11, 11, C_RAISED);
}

static void draw_status(const lg_canvas *canvas) {
  const lg_game *game = &ui.play.game;
  const lg_position *position = &game->position;
  uint8_t first;
  uint8_t second = T_COUNT;
  lg_color second_color = C_DIM;
  int16_t x;
  bool check = position->phase == LG_PLAY && lg_marshal_attacked(position, position->turn);

  if (game->outcome == LG_ONGOING) {
    if (lg_play_computer_to_move(&ui.play)) first = T_THINKING;
    else first = two_players() ? (position->turn == LG_WHITE ? T_WHITE_TO_MOVE : T_BLACK_TO_MOVE) : T_YOUR_TURN;
    if (position->phase == LG_DRAFT) second = lg_play_person_to_move(&ui.play) && position->hands[position->turn][LG_MARSHAL] ? T_MARSHAL_FIRST : T_DRAFT;
    else if (ui.play.recorded < 2 && ui.play.pick == LG_PICK_NONE) second = T_HINT_PICK;
  } else {
    second_color = C_ACCENT;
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
  draw_turn_disc(canvas, 11, 29, position->turn);
  x = lg_text(canvas, &LG_FONT_BOLD, t(first), 22, 33, C_BRIGHT);
  if (check && game->outcome == LG_ONGOING) lg_text(canvas, &LG_FONT_BOLD, t(T_CHECK), (int16_t)(x + 10), 33, C_RED);
  if (second != T_COUNT) lg_text(canvas, &LG_FONT_TEXT, t(second), 22, 47, second_color);
}

/* The hand of the side that is not on the lower screen: the roles it still has, in two rows. */
static void draw_far_hand(const lg_canvas *canvas) {
  uint8_t color = near_color() == LG_WHITE ? LG_BLACK : LG_WHITE;
  const uint8_t *hand = ui.play.game.position.hands[color];
  char count[4];
  uint8_t role;
  uint8_t shown = 0;
  int16_t x;
  int16_t y;
  for (role = 0; role < LG_ROLES; role++) {
    if (!hand[role]) continue;
    x = (int16_t)(14 + (shown % 8) * 31);
    y = (int16_t)(65 + (shown / 8) * 21);
    draw_piece(canvas, x, y, LG_PIECE(role, color), IN_HAND, false);
    write_number(count, hand[role]);
    lg_text(canvas, &LG_FONT_TEXT, count, (int16_t)(x + 12), (int16_t)(y + 4), C_TEXT);
    shown++;
  }
}

/* Where a piece goes from the middle of an empty board, from a tower as tall as its own: how it moves, drawn small. */
static void draw_reach(const lg_canvas *canvas, uint8_t piece, uint8_t height) {
  const int16_t left = 152;
  const int16_t top = 101;
  const int16_t cell = 10;
  uint8_t middle = LG_SQUARE(4, 4);
  uint8_t color = LG_COLOR_OF(piece);
  uint16_t count;
  uint16_t i;
  uint8_t level;
  uint8_t column;
  uint8_t row;
  bool turned = ui.bottom == LG_BLACK;

  memset(&scratch, 0, sizeof scratch);
  scratch.mode = ui.play.game.position.mode;
  scratch.phase = LG_PLAY;
  scratch.turn = color;
  scratch.done = 3;
  for (level = 0; level + 1 < height; level++) scratch.board[middle][level] = LG_PIECE(LG_SOLDIER, color);
  scratch.board[middle][height - 1] = piece;
  scratch.height[middle] = height;
  lg_find_marshals(&scratch);
  count = lg_moves_from(&scratch, middle, reach, sizeof reach / sizeof reach[0]);
  if (count > sizeof reach / sizeof reach[0]) count = sizeof reach / sizeof reach[0];

  lg_fill(canvas, left, top, (int16_t)(cell * LG_BOARD_SIZE), (int16_t)(cell * LG_BOARD_SIZE), C_BOARD);
  for (i = 0; i < count; i++) {
    column = turned ? (uint8_t)(LG_BOARD_SIZE - 1 - lg_file_of[reach[i].to]) : lg_file_of[reach[i].to];
    row = turned ? lg_rank_of[reach[i].to] : (uint8_t)(LG_BOARD_SIZE - 1 - lg_rank_of[reach[i].to]);
    lg_fill(canvas, (int16_t)(left + column * cell), (int16_t)(top + row * cell), cell, cell, C_GO);
  }
  for (i = 0; i <= LG_BOARD_SIZE; i++) {
    lg_fill(canvas, (int16_t)(left + i * cell - (i == LG_BOARD_SIZE)), top, 1, (int16_t)(cell * LG_BOARD_SIZE), C_LINE);
    lg_fill(canvas, left, (int16_t)(top + i * cell - (i == LG_BOARD_SIZE)), (int16_t)(cell * LG_BOARD_SIZE), 1, C_LINE);
  }
  lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_DOT, (int16_t)(left + 4 * cell + 5), (int16_t)(top + 4 * cell + 5), color == LG_WHITE ? C_WHITE_FACE : C_BLACK_FACE);
}

static void draw_picked(const lg_canvas *canvas) {
  const lg_position *position = &ui.play.game.position;
  char text[24];
  char *end;
  uint8_t height;
  uint8_t level;
  uint8_t piece;
  int16_t y;

  if (ui.play.pick == LG_PICK_HAND) {
    piece = LG_PIECE(ui.play.picked, position->turn);
    lg_text(canvas, &LG_FONT_BOLD, t(T_HAND), 6, 112, C_TEXT);
    draw_piece(canvas, 24, 136, piece, LARGE, false);
    draw_wrapped(canvas, &LG_FONT_TEXT, t((uint8_t)(T_PIECE + ui.play.picked)), 48, 134, 96, C_BRIGHT);
    draw_reach(canvas, piece, 1);
    return;
  }
  height = position->height[ui.play.picked];
  end = text;
  memcpy(end, t(T_TOWER), strlen(t(T_TOWER)));
  end += strlen(t(T_TOWER));
  *end++ = ' ';
  *end++ = (char)('0' + LG_BOARD_SIZE - lg_file_of[ui.play.picked]);
  *end++ = '-';
  *end++ = (char)('0' + LG_BOARD_SIZE - lg_rank_of[ui.play.picked]);
  *end = 0;
  lg_text(canvas, &LG_FONT_BOLD, text, 6, 112, C_TEXT);
  /* The top of the tower first, as it is seen from above. */
  for (level = height; level; level--) {
    piece = position->board[ui.play.picked][level - 1];
    y = (int16_t)(128 + (height - level) * 22);
    text[0] = (char)('0' + level);
    text[1] = 0;
    lg_text(canvas, &LG_FONT_TEXT, text, 6, (int16_t)(y + 4), C_DIM);
    draw_piece(canvas, 26, y, piece, IN_HAND, false);
    lg_text(canvas, &LG_FONT_TEXT, t((uint8_t)(T_PIECE + LG_ROLE_OF(piece))), 40, (int16_t)(y + 4), level == height ? C_BRIGHT : C_TEXT);
  }
  if (height) draw_reach(canvas, position->board[ui.play.picked][height - 1], height);
}

static void draw_log(const lg_canvas *canvas) {
  char number[8];
  char *end;
  uint8_t i;
  int16_t y;
  lg_text(canvas, &LG_FONT_BOLD, t(T_LAST_MOVES), 6, 112, C_TEXT);
  for (i = 0; i < ui.logged_count; i++) {
    y = (int16_t)(126 + i * 12);
    end = write_number(number, ui.log[i].number);
    *end++ = '.';
    *end = 0;
    lg_text(canvas, &LG_FONT_TEXT, number, (int16_t)(30 - lg_text_width(&LG_FONT_TEXT, number)), y, C_DIM);
    lg_fill(canvas, 35, (int16_t)(y - 7), 7, 7, C_RAISED);
    lg_fill(canvas, 36, (int16_t)(y - 6), 5, 5, ui.log[i].color == LG_WHITE ? C_WHITE_FACE : C_BLACK_FACE);
    draw_notation(canvas, &ui.log[i].parts, 48, y, i + 1 == ui.logged_count ? C_BRIGHT : C_TEXT);
  }
  draw_wrapped(canvas, &LG_FONT_TEXT, t(T_HINT_BUTTONS), 152, 127, 98, C_DIM);
}

static void draw_game(const lg_canvas *top, const lg_canvas *bottom) {
  const char *mode = t((uint8_t)(T_MODE_NAME + ui.play.game.position.mode));
  lg_fill(top, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_BACK);
  lg_fill(top, 0, 0, LG_SCREEN_WIDTH, 18, C_PANEL);
  lg_text(top, &LG_FONT_BOLD, "ligungi", 6, 13, C_BRIGHT);
  lg_text(top, &LG_FONT_TEXT, mode, (int16_t)(LG_SCREEN_WIDTH - 6 - lg_text_width(&LG_FONT_TEXT, mode)), 13, C_TEXT);
  draw_status(top);
  draw_far_hand(top);
  lg_fill(top, 0, 97, LG_SCREEN_WIDTH, 1, C_PANEL);
  if (ui.play.pick != LG_PICK_NONE) draw_picked(top);
  else draw_log(top);

  lg_fill(bottom, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_BACK);
  draw_board(bottom);
  draw_hand(bottom);
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

void lg_ui_draw(const lg_canvas *top, const lg_canvas *bottom) {
  if (ui.screen == LG_SCREEN_SETUP) draw_setup(top, bottom);
  else draw_game(top, bottom);
}

/* Input */

static void after(uint8_t result) {
  if (result == LG_PLAY_MOVED) log_last();
  if (result == LG_PLAY_CHOICE) {
    ui.overlay = OVER_CHOICE;
    ui.item = 0;
  }
}

static void choose_item(uint8_t item) {
  if (!item_enabled(item)) return;
  if (ui.overlay == OVER_CHOICE) {
    ui.overlay = OVER_NONE;
    if (item < ui.play.choice_count) {
      if (lg_play_choose(&ui.play, item)) log_last();
    } else {
      /* Giving up the choice keeps the piece picked, as touching outside the menu does. */
      lg_play_pick_square(&ui.play, ui.play.target);
    }
    return;
  }
  ui.overlay = OVER_NONE;
  if (item == MENU_TAKE_BACK) {
    if (lg_play_take_back(&ui.play)) log_again();
    ui.thinking = false;
  } else if (item == MENU_AGAIN) {
    start_game();
  } else if (item == MENU_NEW) {
    ui.screen = LG_SCREEN_SETUP;
    ui.focus = GROUP_PLAY;
  }
}

static void open_menu(void) {
  ui.overlay = OVER_MENU;
  ui.item = MENU_RESUME;
}

void lg_ui_start(uint8_t language, uint16_t seed) {
  memset(&ui, 0, sizeof ui);
  ui.language = language < LG_LANGUAGES ? language : LG_ENGLISH;
  ui.seed = seed;
  ui.opponent = 1;
  ui.focus = GROUP_PLAY;
  ui.dirty = true;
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

  ui.keys = false;
  ui.dirty = true;
  if (ui.screen == LG_SCREEN_SETUP) {
    for (group = 0; group < GROUPS; group++) {
      if (!group_enabled(group)) continue;
      for (option = 0; option < options_of(group); option++) {
        option_box(group, option, &left, &top, &width, &height);
        if (x < left || y < top || x >= left + width || y >= top + height) continue;
        ui.focus = group;
        if (group == GROUP_PLAY) start_game();
        else *chosen_of(group) = option;
        return;
      }
    }
    return;
  }
  if (ui.overlay != OVER_NONE) {
    top = overlay_top();
    if (x < MENU_X || x >= MENU_X + MENU_WIDTH || y < top + 6 || y >= top + 6 + overlay_items() * MENU_ROW) {
      choose_item(ui.overlay == OVER_MENU ? MENU_RESUME : ui.play.choice_count);
      return;
    }
    choose_item((uint8_t)((y - top - 6) / MENU_ROW));
    return;
  }
  square = square_at(x, y);
  if (square != LG_NO_SQUARE) {
    ui.cursor = square;
    after(lg_play_pick_square(&ui.play, square));
    return;
  }
  if (x >= BUTTON_X && x < BUTTON_X + BUTTON_WIDTH && y >= MENU_Y && y < MENU_Y + BUTTON_HEIGHT) {
    open_menu();
    return;
  }
  if (x >= BUTTON_X && x < BUTTON_X + BUTTON_WIDTH && y >= DONE_Y && y < DONE_Y + BUTTON_HEIGHT) {
    if (done_offered() && lg_play_declare_done(&ui.play)) log_last();
    return;
  }
  if (x >= HAND_X && y >= HAND_Y && y < HAND_Y + 7 * HAND_CELL_HEIGHT) {
    role = (uint8_t)(((y - HAND_Y) / HAND_CELL_HEIGHT) * 2 + (x - HAND_X) / HAND_CELL_WIDTH);
    if (role < LG_ROLES) lg_play_pick_hand(&ui.play, role);
  }
}

/* The next role the side to move has in hand, going forwards or backwards from the one picked. */
static void pick_next_role(bool forwards) {
  const uint8_t *hand = ui.play.game.position.hands[ui.play.game.position.turn];
  uint8_t role = ui.play.pick == LG_PICK_HAND ? ui.play.picked : (uint8_t)(forwards ? LG_ROLES - 1 : 0);
  uint8_t tried;
  if (!lg_play_person_to_move(&ui.play)) return;
  for (tried = 0; tried < LG_ROLES; tried++) {
    role = (uint8_t)((role + (forwards ? 1 : LG_ROLES - 1)) % LG_ROLES);
    if (!hand[role]) continue;
    if (ui.play.pick == LG_PICK_HAND && ui.play.picked == role) return;
    lg_play_pick_hand(&ui.play, role);
    return;
  }
}

static void move_cursor(uint8_t key) {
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

static void setup_key(uint8_t key) {
  uint8_t *chosen = chosen_of(ui.focus);
  uint8_t options = options_of(ui.focus);
  if (key == LG_KEY_START || (key == LG_KEY_A && ui.focus == GROUP_PLAY)) {
    start_game();
  } else if (key == LG_KEY_UP || key == LG_KEY_DOWN) {
    do {
      ui.focus = (uint8_t)((ui.focus + (key == LG_KEY_DOWN ? 1 : GROUPS - 1)) % GROUPS);
    } while (!group_enabled(ui.focus));
  } else if (ui.focus != GROUP_PLAY && (key == LG_KEY_RIGHT || key == LG_KEY_A)) {
    *chosen = (uint8_t)((*chosen + 1) % options);
  } else if (ui.focus != GROUP_PLAY && key == LG_KEY_LEFT) {
    *chosen = (uint8_t)((*chosen + options - 1) % options);
  }
}

void lg_ui_key(uint8_t key) {
  uint8_t items;
  ui.keys = true;
  ui.dirty = true;
  if (ui.screen == LG_SCREEN_SETUP) {
    setup_key(key);
    return;
  }
  if (ui.overlay != OVER_NONE) {
    items = overlay_items();
    if (key == LG_KEY_UP) ui.item = (uint8_t)((ui.item + items - 1) % items);
    else if (key == LG_KEY_DOWN) ui.item = (uint8_t)((ui.item + 1) % items);
    else if (key == LG_KEY_A) choose_item(ui.item);
    else if (key == LG_KEY_B || key == LG_KEY_START) choose_item(ui.overlay == OVER_MENU ? MENU_RESUME : ui.play.choice_count);
    return;
  }
  if (key <= LG_KEY_RIGHT) move_cursor(key);
  else if (key == LG_KEY_A) after(lg_play_pick_square(&ui.play, ui.cursor));
  else if (key == LG_KEY_B) lg_play_unpick(&ui.play);
  else if (key == LG_KEY_L || key == LG_KEY_R) pick_next_role(key == LG_KEY_R);
  else if (key == LG_KEY_Y) {
    if (done_offered() && lg_play_declare_done(&ui.play)) log_last();
  } else if (key == LG_KEY_START || key == LG_KEY_SELECT) open_menu();
}

bool lg_ui_frame(void) {
  bool dirty;
  ui.frames++;
  if (ui.screen == LG_SCREEN_GAME && ui.overlay == OVER_NONE && lg_play_computer_to_move(&ui.play)) {
    if (!ui.thinking) {
      ui.thinking = true;
    } else {
      ui.thinking = false;
      if (lg_play_computer_move(&ui.play)) log_last();
    }
    ui.dirty = true;
  }
  dirty = ui.dirty;
  ui.dirty = false;
  return dirty;
}

/* For the tests */

void lg_ui_where_square(uint8_t square, int16_t *x, int16_t *y) {
  square_place(square, x, y);
  *x = (int16_t)(*x + CELL / 2);
  *y = (int16_t)(*y + CELL / 2);
}

void lg_ui_where_hand(uint8_t role, int16_t *x, int16_t *y) {
  hand_place(role, x, y);
  *x = (int16_t)(*x + HAND_CELL_WIDTH / 2);
  *y = (int16_t)(*y + HAND_CELL_HEIGHT / 2);
}

void lg_ui_where_option(uint8_t group, uint8_t option, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  option_box(group, option, x, y, &width, &height);
  *x = (int16_t)(*x + width / 2);
  *y = (int16_t)(*y + height / 2);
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
  *y = (int16_t)(overlay_top() + 6 + item * MENU_ROW + MENU_ROW / 2);
}

bool lg_ui_texts_fit(void) {
  static const uint8_t in_menu[] = {T_RESUME, T_TAKE_BACK, T_PLAY_AGAIN, T_NEW_GAME, T_MOVE, T_CAPTURE, T_STACK, T_STACK_BETRAY, T_PLACE, T_PLACE_BETRAY, T_CANCEL};
  uint8_t language = ui.language;
  uint8_t group;
  uint8_t option;
  uint8_t i;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool fit = true;
  for (ui.language = 0; ui.language < LG_LANGUAGES; ui.language++) {
    for (group = 0; group < GROUPS; group++) {
      for (option = 0; option < options_of(group); option++) {
        option_box(group, option, &x, &y, &width, &height);
        fit = fit && lg_text_width(&LG_FONT_BOLD, option_text(group, option)) <= width - 4;
      }
    }
    for (i = 0; i < sizeof in_menu; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(in_menu[i])) <= MENU_WIDTH - 16;
    fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_DONE)) <= BUTTON_WIDTH - 4 && lg_text_width(&LG_FONT_BOLD, t(T_MENU)) <= BUTTON_WIDTH - 4;
    /* The names beside the pieces of a tower end where the drawing of how the top one moves begins. */
    for (i = 0; i < LG_ROLES; i++) fit = fit && lg_text_width(&LG_FONT_TEXT, t((uint8_t)(T_PIECE + i))) <= 108;
    for (i = T_YOUR_TURN; i <= T_DRAW; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(i)) <= LG_SCREEN_WIDTH - 28;
    fit = fit && lg_text_width(&LG_FONT_TEXT, t(T_TAGLINE)) <= LG_SCREEN_WIDTH - 8;
  }
  ui.language = language;
  return fit;
}
