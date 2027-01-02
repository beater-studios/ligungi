/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * What the files of the two screens share among themselves: the colors, where things are, what the player is doing,
 * and the drawing that every screen is made of. ui.h is what the console and the tests see of them.
 */
#ifndef LIGUNGI_UI_PARTS_H
#define LIGUNGI_UI_PARTS_H

#include "texts.h"
#include "training.h"
#include "ui.h"

/*
 * The colors of the site's two themes, the dark one and the light one (lila's, with the site's hue): the page and what
 * is on it, from the faintest text to the strongest, and the colors that say something, which a light page takes darker.
 */
typedef struct {
  lg_color page;
  lg_color box;
  lg_color zebra;
  lg_color border;
  lg_color metal_top;
  lg_color metal_bottom;
  lg_color font;
  lg_color clear;
  lg_color bright;
  lg_color dim;
  lg_color chosen;
  lg_color good;
  lg_color red;
  lg_color gold;
} lg_theme;

enum { THEME_DARK, THEME_LIGHT, THEMES };
extern const lg_theme LG_THEMES[THEMES];

#define C_PAGE (LG_THEMES[ui.theme].page)
#define C_BOX (LG_THEMES[ui.theme].box)
#define C_ZEBRA (LG_THEMES[ui.theme].zebra)
#define C_BORDER (LG_THEMES[ui.theme].border)
#define C_METAL_TOP (LG_THEMES[ui.theme].metal_top)
#define C_METAL_BOTTOM (LG_THEMES[ui.theme].metal_bottom)
#define C_FONT (LG_THEMES[ui.theme].font)
#define C_CLEAR (LG_THEMES[ui.theme].clear)
#define C_BRIGHT (LG_THEMES[ui.theme].bright)
#define C_DIM (LG_THEMES[ui.theme].dim)
/* The site's blue, for what is chosen and for the button that goes on. */
#define C_PRIMARY LG_RGB(0x36, 0x92, 0xE7)
#define C_PRIMARY_TOP LG_RGB(0x4A, 0xA2, 0xF2)
#define C_PRIMARY_BOTTOM LG_RGB(0x2A, 0x7C, 0xCC)
#define C_PRIMARY_EDGE LG_RGB(0x1E, 0x62, 0xA8)
/* What is written on that blue, in either theme. */
#define C_ON_PRIMARY LG_RGB(0xFF, 0xFF, 0xFF)
#define C_CHOSEN (LG_THEMES[ui.theme].chosen)
#define C_GOOD (LG_THEMES[ui.theme].good)
#define C_RED (LG_THEMES[ui.theme].red)
#define C_GOLD (LG_THEMES[ui.theme].gold)

/*
 * The board on the lower screen: nine squares of 20 pixels with the rulebook's numbers above and to the right, or of
 * 21 with no numbers, which is as large as the screen takes.
 */
#define CELL (ui.coordinates == SHOWN ? 20 : 21)
#define BOARD_X (ui.coordinates == SHOWN ? 0 : 1)
#define BOARD_Y (ui.coordinates == SHOWN ? 12 : 1)
#define BOARD_SIZE (CELL * LG_BOARD_SIZE)
/* How far up each piece of a tower is drawn from the one under it: less in a tower of three, to stay in its square. */
#define TOWER_STEP(height) ((height) == LG_MAX_HEIGHT ? 2 : 3)

/* The hand beside it: the roles it has, in two columns, and two buttons under them. */
#define HAND_X 192
#define HAND_Y 2
#define HAND_CELL_WIDTH 32
#define HAND_CELL_HEIGHT 22
#define BUTTON_X 194
#define BUTTON_WIDTH 60
#define BUTTON_HEIGHT 16
#define DONE_Y 157
#define MENU_Y 175

/* A menu over the board. */
#define MENU_X 38
#define MENU_WIDTH 180
#define MENU_ROW 26
#define MENU_MAX 6

/* The first screen: the game that was not over, when there is one, the two ways to play, the puzzles, what to learn from, the analysis board, the achievements, the settings and what the game is. */
enum { HOME_CONTINUE, HOME_COMPUTER, HOME_TWO, HOME_PUZZLES, HOME_LEARN, HOME_ANALYSIS, HOME_FEATS, HOME_SETTINGS, HOME_ABOUT, HOME_ITEMS };
/* The achievements of the site that a player earns alone: the first by the puzzle of the day, the others in a game. */
enum { FEAT_DAILY, FEAT_TRAITOR, FEAT_SHADOW, FEATS };
/* The settings, page by page: the game, its appearance, the upper screen and the sound. */
enum { SET_LANGUAGE, SET_CONFIRM, SET_VISIBILITY, SET_SPEED, SET_PIECES, SET_SHAPE, SET_COLORS, SET_BOARD, SET_COORDINATES, SET_THEME, SET_NOTATION, SET_ZEN, SET_NAMES, SET_SOUND, SET_SOUND_SET, SETTINGS };
/* The shapes of a piece, and how many colors each shape, the boards and a holiday have to choose from. */
enum { SHAPE_DISC, SHAPE_KOMA, SHAPES };
#define PALETTES 4
#define HOLIDAY_LOOKS 4
enum { PAGE_GAME, PAGE_LOOK, PAGE_SCREEN, PAGE_SOUND, PAGES };
/* What a console at twice the speed does with it: the stronger levels move sooner, or look at more positions. */
enum { THINK_FASTER, THINK_FURTHER };
/* How much of the pieces on the board is shown, for training the memory: all of them, only whose they are, or nothing. */
enum { VISIBLE, COLOR_ONLY, INVISIBLE };
/* Where the buttons are in the settings: on the way back, on the pages, or on a setting of the open page, from this on. */
enum { ON_BACK, ON_PAGES, ON_SETTING };
enum { SHOWN, HIDDEN };
enum { SOUND_ON, SOUND_OFF };
/* The screen before a game: what is chosen in it, then the button that starts it and the one that goes back. */
enum { SETUP_MODE, SETUP_LEVEL, SETUP_SIDE, SETUP_PLAY, SETUP_RULES, SETUP_BACK, SETUP_GROUPS };
/*
 * The casual rule options, none of them in the rulebook: how the draft ends, how done is declared, who moves first
 * after it, whether a betrayal may be of some pieces only, and whether who starts is drawn. Then the way back to the
 * rulebook and the way back to the setup.
 */
enum { RULE_DRAFT, RULE_DONE, RULE_AFTER, RULE_BETRAYAL, RULE_FIRST, RULE_GROUPS, RULE_RESET = RULE_GROUPS, RULE_BACK, RULE_PLACES };
enum { DRAFT_BOOK, DRAFT_FREE, DRAFT_FULL };
#define SIDE_RANDOM 2
enum { ILLUSTRATED, KANJI_STYLE, STYLES };

/* The opening comes out of black, stays, and goes back into it, in frames. A touch or a button ends the stay. */
#define FADE 16
#define OPENING_STAY 100

/* A menu of the game, the moves that go to one square, the menu of a puzzle, and one of what is learned from, whose items are the texts on them. */
enum { OVER_NONE, OVER_MENU, OVER_CHOICE, OVER_PUZZLE, OVER_LEARN };
/* What the menu of a puzzle can have. */
enum { PM_BACK, PM_START_OVER, PM_SEE_SOLUTION, PM_LEAVE, PM_ITEMS };
/* The ways to solve puzzles, which are also the items of their screen, and what a puzzle is waiting for. */
enum { TRAIN_DAILY, TRAIN_RATED, TRAIN_STREAK, TRAIN_STORM };
enum { HUB_DAILY, HUB_TRAIN, HUB_STREAK, HUB_STORM, HUB_ITEMS, HUB_BACK = HUB_ITEMS };
enum { SOLVING, WAIT_REPLY, WAIT_WRONG, WAIT_NEXT, SHOWING, OVER, RUN_OVER };
enum { MENU_RESUME, MENU_TAKE_BACK, MENU_ANALYZE, MENU_AGAIN, MENU_NEW, MENU_ITEMS };

#define LOG_LINES 5

typedef struct {
  lg_rulebook parts;
  uint8_t color;
  uint16_t number;
} logged;

struct lg_ui_state {
  uint8_t screen;
  uint8_t overlay;
  uint8_t language;
  uint8_t style;
  uint8_t board;
  uint8_t coordinates;
  uint8_t sound;
  uint8_t sound_set;
  uint8_t confirm;
  uint8_t visibility;
  uint8_t speed;
  uint8_t notation;
  uint8_t zen;
  uint8_t names;
  /* The theme, the shape of the pieces and the colors of each shape; and the board and the pieces of a holiday, 0 for the player's own. */
  uint8_t theme;
  uint8_t shape;
  uint8_t disc_palette;
  uint8_t koma_palette;
  uint8_t holiday_board;
  uint8_t holiday_pieces;
  /* The achievements of a game earned so far, each a bit, and those the game on the screen has just earned. */
  uint8_t feats;
  uint8_t earned;
  /* A move was made and waits to be confirmed or given up, with that setting on. */
  bool pending;
  /* The page of the settings that is open, the sound to play now, and whether the console has where to keep. */
  uint8_t page;
  uint8_t sound_now;
  /* The sound of a set last played in the settings, so that choosing the set again plays the next one. */
  uint8_t heard;
  bool keeps;
  /* Whether `play` holds a game: one started here, or one kept from another day. */
  bool started;
  /* How far the opening has gone, in frames, and how dark the screens are, from 0 to 16. */
  uint8_t opening;
  uint8_t dark;
  /* Whether the game being set up is between two people, or starts from the position of the analysis board, and what was chosen for it. */
  bool two;
  bool custom;
  uint8_t mode;
  uint8_t level;
  uint8_t side;
  uint8_t rules[RULE_GROUPS];
  uint8_t focus;
  uint8_t item;
  uint8_t cursor;
  /* The color that sits at the bottom of the board, and whether a button was used last, which shows the cursor. */
  uint8_t bottom;
  bool keys;
  bool thinking;
  uint16_t think_nodes;
  bool dirty;
  uint16_t seed;
  uint32_t frames;
  logged log[LOG_LINES];
  uint8_t logged_count;
  /* The day, which the console tells, as it is written and as a count of days. */
  uint16_t year;
  uint8_t month;
  uint8_t day;
  uint32_t today;
  uint16_t menu[MENU_MAX];
  uint8_t menu_count;
  /* The puzzle on the screen and the run it belongs to. */
  struct {
    uint8_t mode;
    uint8_t phase;
    /* Frames until what is waited for happens. */
    uint16_t wait;
    uint16_t index;
    /* A wrong move was played, the solution was asked for, and the first try moved the rating as `result` says. */
    bool failed;
    bool peeked;
    bool rated;
    lg_try result;
    bool all_solved;
    /* What the upper screen says of the last move, T_COUNT for nothing, in the color of good or bad news. */
    uint16_t message;
    bool message_good;
    lg_move reply;
    bool reply_waits;
    const uint16_t *run;
    uint16_t run_count;
    uint16_t run_at;
    uint16_t score;
    uint32_t seed;
    bool skipped;
    bool lost;
    /* A Storm: the time left in millionths of a second, running from the first move, and its moves. */
    uint32_t left;
    bool clock;
    uint16_t combo;
    uint16_t best_combo;
    uint16_t right;
    uint16_t wrong;
    /* The seconds just given or taken, shown for a moment. */
    int8_t flash;
    uint8_t flash_frames;
    uint16_t over;
    uint16_t praise;
  } tr;
  /* The game on the screen: the one being played, or the position of a puzzle. */
  lg_play *play;
  /* Going through the moves of the game: how many of them the board shows. */
  bool review;
  uint16_t review_ply;
};

extern struct lg_ui_state ui;

/* The game against the computer or between two people, which a puzzle or a lesson leaves as it is, and theirs. */
extern lg_play game_play;
extern lg_play puzzle_play;

static inline const char *t(uint16_t text) { return lg_t(ui.language, text); }

/* Frames of the screen for the site's waits, which it has in milliseconds. */
#define FRAMES(milliseconds) ((uint16_t)((milliseconds) * 60 / 1000))

/* The sizes a piece is drawn in, and the kinds of button. */
enum { ON_BOARD, IN_HAND, LARGE };
enum { METAL, PRIMARY, OFF };

void play_sound(uint8_t sound);
char *write_number(char *out, uint16_t value);
void draw_piece(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t piece, uint8_t size, bool covered);
void draw_edged(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, uint8_t radius, lg_color edge, lg_color top, lg_color bottom);
void draw_focus(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height);
void draw_button(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, const lg_font *font, const char *label, uint8_t kind, bool focused);
void draw_card(const lg_canvas *canvas, int16_t x, int16_t y, int16_t width, int16_t height, bool chosen, bool focused);
void draw_turn_disc(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t color);
void draw_page(const lg_canvas *top, const lg_canvas *bottom);
void draw_bar(const lg_canvas *canvas, const char *where);
char *write_text(char *out, const char *text);
/* The name of a piece as the settings have it: in the language of the game, or in Japanese. */
const char *piece_name(uint8_t role);
/* A label with its numbers written where it has a #. */
char *write_with(char *out, const char *label, uint16_t first, uint16_t second);
void back_box(int16_t *x, int16_t *y, int16_t *width, int16_t *height);
void draw_back_bar(const lg_canvas *canvas, const char *where, bool focused);
void square_place(uint8_t square, int16_t *x, int16_t *y);
uint8_t square_at(int16_t x, int16_t y);
void draw_board(const lg_canvas *canvas);
void draw_hand(const lg_canvas *canvas);
void draw_overlay(const lg_canvas *canvas);
void move_sound(void);
void go_home(uint8_t item);
bool inside(int16_t x, int16_t y, int16_t left, int16_t top, int16_t width, int16_t height);
void clear_log(void);
/* The last moves of the game on the screen, read again from its record, and drawn in their place on the upper screen. */
void log_again(void);
void draw_moves(const lg_canvas *canvas);
/* A move as the settings have it written: as the rulebook does, or with the piece by its name. */
void draw_notation(const lg_canvas *canvas, const lg_rulebook *parts, int16_t x, int16_t y, lg_color color);
/* Text broken at its spaces to fit a width. Returns where the line after its last one goes; with no canvas it only measures. */
int16_t draw_wrapped(const lg_canvas *canvas, const lg_font *font, const char *text, int16_t x, int16_t y, int16_t width, lg_color color);
void move_cursor(uint8_t key);
/* The setup of a game against the computer that starts from a position. */
void setup_from(const lg_position *position);
/* How a piece moves from the middle of a small board, at a level of a tower, in squares of `cell` pixels. */
void draw_reach_at(const lg_canvas *canvas, uint8_t piece, uint8_t height, uint8_t mode, int16_t left, int16_t top, int16_t cell);

/*
 * What is learned from (ui_learn.c): the lessons, the practice positions, the rules, each piece on its own, the
 * coordinates and the tour. The screens of its own it draws and handles whole; on a board it takes part in what the
 * game's screen does, which asks it at each step.
 */
void learn_reset(void);
void learn_open(void);
/* Whether one of its screens is up, and whether that is a board whose moves are its own to judge. */
bool learn_screen(void);
bool learn_board(void);
void learn_draw(const lg_canvas *top, const lg_canvas *bottom);
/* What it draws over the game's screen: the tour. */
void learn_over(const lg_canvas *top, const lg_canvas *bottom);
/* The squares it marks on the board: the stars of a lesson, the square of the coordinates. */
void learn_marks(const lg_canvas *canvas);
/* What a practice position says where a game says whose turn it is: no when there is none. */
bool learn_status(const lg_canvas *canvas);
/* A touch or a button that it takes whole: no leaves it to the board. */
bool learn_touch(int16_t x, int16_t y);
bool learn_key(uint8_t key);
bool learn_frame(void);
/* Whether pieces can be moved now, as far as it says. */
bool learn_moves(void);
/* A move was played on its board, or in a practice position. */
void learn_moved(void);
void learn_played(void);
/* The button beside the board: the text on it, T_COUNT for none, and what pressing it does. */
uint16_t learn_action(uint8_t *kind);
bool learn_act(void);
/* Its menu over the board, when it has one, and an item of it chosen, by the text on it. */
bool learn_menu(void);
void learn_choose(uint16_t text);
/* Whether every text it shows fits where it goes, in a language. */
bool learn_fits(void);

/*
 * The analysis board and the board editor (ui_analysis.c). The board is the game's screen, which asks it at each step
 * as it asks what is learned from; the editor is a screen of its own, drawn and handled whole.
 */
void analysis_reset(void);
/* From the first screen, where the player left it; and from a game, with its moves up to so many. */
void analysis_open(void);
void analysis_of_game(uint16_t plies);
/* Whether the game's screen shows the analysis board, and whether the editor is up. */
bool analysis_on(void);
bool analysis_screen(void);
void analysis_draw(const lg_canvas *top, const lg_canvas *bottom);
bool analysis_touch(int16_t x, int16_t y);
bool analysis_key(uint8_t key);
bool analysis_frame(void);
/* A move was made or taken back on the board. */
void analysis_played(void);
/* The button beside the board, which looks for a mate: the text on it, T_COUNT for none, and what pressing it does. */
uint16_t analysis_action(uint8_t *kind);
bool analysis_act(void);
/* Its menu, an item of it chosen by the text on it, and what an item says when it is not that text alone: 0 when it is. */
bool analysis_menu(void);
bool analysis_choose(uint16_t text);
const char *analysis_item(uint16_t text);
/* The first move of the mate found, marked on the board, and what the upper screen has where a game has its last moves. */
void analysis_marks(const lg_canvas *canvas);
bool analysis_log(const lg_canvas *canvas);
bool analysis_fits(void);

#endif
