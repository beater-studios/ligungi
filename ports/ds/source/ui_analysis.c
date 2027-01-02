/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The analysis board and the board editor, as the site has them. The board is the game's own screen with a game of two
 * people on it, from any position, so it takes part in what that screen does, which asks it at each step, and adds the
 * search for a forced mate. The editor is a screen of its own: the board, the pieces to put on it where a game has the
 * hand, and on the upper screen what the position has and what keeps it from being one a game can be in.
 */
#include <string.h>

#include "../../core/ligungi_analysis.h"
#include "ui_parts.h"

enum { IDLE, LOOKING, FOUND, NOT_FOUND };

#define NO_ROLE LG_ROLES
/* The rows of the pieces to place, and the two switches under them: whose pieces, and where they go. */
#define PALETTE_Y 2
#define PALETTE_ROW 20
#define SWITCH_Y 143
#define SWITCH_HEIGHT 13
#define SWITCH_WIDTH 29
#define COLOR_X 194
#define TARGET_X 225
/* The positions the mate search looks at in a frame, for each one the stronger levels of the computer look at. */
#define MATE_A_NODE 4

/* The board's own game, which the game against the computer or between two people stays apart from. */
static lg_play board;
static lg_position work;

static struct {
  /* The game's screen shows the analysis board, and whether the player was last at the editor. */
  bool on;
  bool has;
  bool editing;
  /* The search for a mate: where it is, how far it looked, and what it found, with its moves as they are written. */
  uint8_t mate;
  uint8_t depth;
  uint8_t moves;
  uint8_t length;
  uint8_t attacker;
  lg_move line[LG_MATE_LINE];
  lg_rulebook parts[LG_MATE_LINE];
  /* The editor: the position, how many pieces of each role a player has in its mode, and what the next touch places. */
  lg_position edited;
  uint8_t limits[LG_ROLES];
  uint8_t color;
  uint8_t role;
  bool in_hand;
  uint8_t problems;
} an;

void analysis_reset(void) {
  memset(&an, 0, sizeof an);
  an.role = NO_ROLE;
}

bool analysis_on(void) { return an.on && ui.screen == LG_SCREEN_GAME && ui.play == &board; }

bool analysis_screen(void) { return ui.screen == LG_SCREEN_EDITOR; }

static void show(uint8_t screen) {
  ui.play = &board;
  ui.review = false;
  ui.pending = false;
  ui.thinking = false;
  ui.bottom = LG_WHITE;
  ui.screen = screen;
  ui.overlay = OVER_NONE;
  an.on = screen == LG_SCREEN_GAME;
  an.editing = !an.on;
  an.has = true;
  an.mate = IDLE;
}

static void show_board(void) {
  show(LG_SCREEN_GAME);
  lg_play_unpick(&board);
  log_again();
}

/* The position changed by hand: its Marshals are looked for again, its problems found, and the board shows it. */
static void edited_changed(void) {
  lg_find_marshals(&an.edited);
  an.problems = lg_position_problems(&an.edited);
  lg_play_study(&board, &an.edited);
}

/* The editor makes positions past their draft, by the rulebook. */
static void open_editor(const lg_position *from) {
  memcpy(&work, from, sizeof work);
  memcpy(&an.edited, &work, sizeof an.edited);
  an.edited.phase = LG_PLAY;
  an.edited.done = 3;
  an.edited.first = LG_WHITE;
  an.edited.options = 0;
  an.edited.after = LG_AFTER_FIRST;
  lg_piece_limits(an.edited.mode, an.limits);
  an.role = NO_ROLE;
  an.in_hand = false;
  show(LG_SCREEN_EDITOR);
  edited_changed();
}

void analysis_open(void) {
  if (an.has && an.editing) {
    show(LG_SCREEN_EDITOR);
    edited_changed();
    return;
  }
  if (!an.has) {
    lg_setup(&work, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
    lg_play_start(&board, &work, 0, 0);
  }
  show_board();
}

void analysis_of_game(uint16_t plies) {
  uint16_t i;
  if (game_play.record_lost) {
    memcpy(&work, &game_play.game.position, sizeof work);
    lg_play_start(&board, &work, 0, 0);
  } else {
    lg_play_start(&board, &game_play.start, 0, 0);
    for (i = 0; i < plies && i < game_play.recorded; i++) lg_play_move(&board, &game_play.record[i]);
  }
  show_board();
}

/* The search for a mate */

static bool mate_offered(void) { return board.game.outcome == LG_ONGOING && board.game.position.phase == LG_PLAY; }

uint16_t analysis_action(uint8_t *kind) {
  if (!analysis_on() || !mate_offered()) return T_COUNT;
  *kind = METAL;
  return an.mate == LOOKING ? T_MATE_STOP : T_MATE_ASK;
}

bool analysis_act(void) {
  if (!analysis_on() || !mate_offered()) return false;
  if (an.mate == LOOKING) {
    an.mate = IDLE;
    return true;
  }
  lg_play_unpick(&board);
  an.depth = lg_mate_reach(&board.game.position);
  lg_mate_start(&board.game.position, an.depth);
  an.mate = LOOKING;
  return true;
}

bool analysis_frame(void) {
  uint8_t state;
  uint8_t i;
  if (!an.on || an.mate != LOOKING) return false;
  state = lg_mate_step((uint32_t)ui.think_nodes * MATE_A_NODE);
  if (state == LG_MATE_LOOKING) return false;
  an.mate = NOT_FOUND;
  if (state == LG_MATE_FOUND) {
    an.length = lg_mate_line(an.line, &an.moves);
    an.attacker = board.game.position.turn;
    memcpy(&work, &board.game.position, sizeof work);
    for (i = 0; i < an.length; i++) {
      lg_rulebook_parts(&work, &an.line[i], &an.parts[i]);
      lg_apply(&work, &an.line[i]);
    }
    an.mate = FOUND;
    play_sound(LG_SOUND_NOTIFY);
  }
  return true;
}

void analysis_played(void) {
  if (analysis_on()) an.mate = IDLE;
}

static void mark(const lg_canvas *canvas, uint8_t square) {
  int16_t x;
  int16_t y;
  square_place(square, &x, &y);
  lg_frame(canvas, x, y, CELL + 1, CELL + 1, C_GOOD);
  lg_frame(canvas, (int16_t)(x + 1), (int16_t)(y + 1), CELL - 1, CELL - 1, C_GOOD);
}

void analysis_marks(const lg_canvas *canvas) {
  if (!analysis_on() || an.mate != FOUND || !an.length) return;
  mark(canvas, an.line[0].to);
  if (an.line[0].kind == LG_MOVE) mark(canvas, an.line[0].from);
}

bool analysis_log(const lg_canvas *canvas) {
  char text[96];
  char *end;
  uint8_t i;
  int16_t y;
  if (!analysis_on() || !mate_offered()) return false;
  if (an.mate != FOUND) {
    draw_moves(canvas);
    if (an.mate == NOT_FOUND) {
      write_with(text, t(an.depth == 1 ? T_MATE_NONE_ONE : T_MATE_NONE_MANY), an.depth, 0);
      draw_wrapped(canvas, &LG_FONT_TEXT, text, 172, 120, 74, C_FONT);
    } else {
      draw_wrapped(canvas, &LG_FONT_TEXT, t(an.mate == LOOKING ? T_MATE_LOOKING : T_MATE_HINT), 172, 120, 74, C_DIM);
    }
    return true;
  }
  /* The mate found takes the place of the last moves: who mates and in how many, and the line, the attacker's moves numbered. */
  write_with(text, t((uint16_t)(T_MATES_IN + an.attacker)), an.moves, 0);
  lg_text(canvas, &LG_FONT_BOLD, text, 10, 116, C_GOOD);
  for (i = 0; i < an.length; i++) {
    y = (int16_t)(132 + i * 13);
    if (i % 2 == 0) {
      end = write_number(text, (uint16_t)(i / 2 + 1));
      *end++ = '.';
      *end = 0;
      lg_text(canvas, &LG_FONT_TEXT, text, (int16_t)(36 - lg_text_width(&LG_FONT_TEXT, text)), y, C_DIM);
    }
    draw_turn_disc(canvas, 45, (int16_t)(y - 4), (uint8_t)(i % 2 ? an.attacker ^ 1 : an.attacker));
    draw_notation(canvas, &an.parts[i], 56, y, i ? C_FONT : C_BRIGHT);
  }
  draw_wrapped(canvas, &LG_FONT_TEXT, t(T_MATE_LINE), 172, 120, 74, C_DIM);
  return true;
}

/* The editor */

static const uint8_t MARSHAL_HOME[2] = {LG_SQUARE(4, 0), LG_SQUARE(4, 8)};

/* How many pieces of a role a player still has to place, as its mode counts them. */
static uint8_t left_of(uint8_t color, uint8_t role) {
  uint8_t used = an.edited.hands[color][role];
  uint8_t square;
  uint8_t level;
  for (square = 0; square < LG_SQUARES; square++) {
    for (level = 0; level < an.edited.height[square]; level++) {
      if (an.edited.board[square][level] == LG_PIECE(role, color)) used++;
    }
  }
  return used >= an.limits[role] ? 0 : (uint8_t)(an.limits[role] - used);
}

/*
 * A square touched: the piece picked goes on top of it, where the rules of the mode let one stand, and with none picked,
 * or with the pieces going to the hand, its top piece comes off.
 */
static void edit_square(uint8_t square, bool take) {
  lg_position *position = &an.edited;
  uint8_t height = position->height[square];
  uint8_t tallest = position->mode == LG_ADVANCED ? 3 : 2;
  if (take || an.role == NO_ROLE || an.in_hand) {
    if (!height) return;
    position->board[square][height - 1] = LG_NO_PIECE;
    position->height[square]--;
  } else {
    if (height >= tallest || !left_of(an.color, an.role)) return;
    if (height && LG_ROLE_OF(position->board[square][height - 1]) == LG_MARSHAL) return;
    if (height && an.role == LG_MARSHAL && position->mode < LG_INTERMEDIATE) return;
    position->board[square][height] = LG_PIECE(an.role, an.color);
    position->height[square]++;
  }
  play_sound(LG_SOUND_MOVE);
  edited_changed();
}

/* One more of a role in the hand, and none once there is no other left to put there. A Marshal is never in a hand. */
static void edit_hand(uint8_t role) {
  if (role == LG_MARSHAL || !an.limits[role]) return;
  if (left_of(an.color, role)) an.edited.hands[an.color][role]++;
  else an.edited.hands[an.color][role] = 0;
  edited_changed();
}

static void choose_role(uint8_t role) {
  if (!an.limits[role]) return;
  if (an.in_hand) {
    an.role = role;
    edit_hand(role);
  } else {
    an.role = an.role == role ? NO_ROLE : role;
  }
}

/* The next piece to place, or none after the last, among those the mode has. */
static void next_role(bool forwards) {
  uint8_t tried;
  for (tried = 0; tried <= LG_ROLES; tried++) {
    an.role = (uint8_t)((an.role + (forwards ? 1 : LG_ROLES)) % (LG_ROLES + 1));
    if (an.role == NO_ROLE || an.limits[an.role]) return;
  }
}

static void place_marshals(void) {
  uint8_t color;
  for (color = 0; color < 2; color++) {
    an.edited.hands[color][LG_MARSHAL] = 0;
    an.edited.board[MARSHAL_HOME[color]][0] = LG_PIECE(LG_MARSHAL, color);
    an.edited.height[MARSHAL_HOME[color]] = 1;
  }
}

/* Where a game of the mode starts, past its draft: in the modes with one, the Marshals placed and the rest in the hands. */
static void start_position(void) {
  uint8_t mode = an.edited.mode;
  lg_setup(&an.edited, mode, LG_WHITE, 0, LG_AFTER_FIRST);
  if (an.edited.phase == LG_DRAFT) place_marshals();
  an.edited.phase = LG_PLAY;
  an.edited.done = 3;
  an.edited.turn = LG_WHITE;
  edited_changed();
}

static void marshals_only(void) {
  memset(an.edited.board, LG_NO_PIECE, sizeof an.edited.board);
  memset(an.edited.height, 0, sizeof an.edited.height);
  memset(an.edited.hands, 0, sizeof an.edited.hands);
  place_marshals();
  edited_changed();
}

static void analyze(void) {
  if (an.problems) return;
  lg_play_start(&board, &an.edited, 0, 0);
  show_board();
}

static void palette_place(uint8_t role, int16_t *x, int16_t *y) {
  *x = (int16_t)(HAND_X + (role % 2) * HAND_CELL_WIDTH);
  *y = (int16_t)(PALETTE_Y + (role / 2) * PALETTE_ROW);
}

/* The first problem a position has, in words. Nothing is placed on a Marshal nor a Marshal in a hand, so those two cannot be. */
static uint16_t problem_text(void) {
  if (an.problems & (LG_PROBLEM_MARSHAL_COUNT | LG_PROBLEM_MARSHAL_COVERED | LG_PROBLEM_MARSHAL_IN_HAND)) return T_PROBLEM;
  if (an.problems & LG_PROBLEM_TOO_MANY) return T_PROBLEM + 1;
  if (an.problems & LG_PROBLEM_TOO_HIGH) return T_PROBLEM + 2;
  if (an.problems & LG_PROBLEM_MARSHAL_STACKED) return T_PROBLEM + 3;
  return T_PROBLEM + 4;
}

/* What an item of the editor's menu says when it says what is chosen too: who is to move, and the mode. */
const char *analysis_item(uint16_t text) {
  static char label[64];
  char *end;
  if (!analysis_screen() || (text != T_EDIT_TURN && text != T_EDIT_MODE)) return 0;
  end = write_text(label, t(text));
  end = write_text(end, ": ");
  write_text(end, t((uint16_t)(text == T_EDIT_TURN ? T_WHITE + an.edited.turn : T_MODE_NAME + an.edited.mode)));
  return label;
}

static void draw_hands(const lg_canvas *canvas) {
  char count[4];
  uint8_t color;
  uint8_t role;
  uint8_t shown;
  int16_t x;
  int16_t y;
  for (color = 0; color < 2; color++) {
    shown = 0;
    for (role = 0; role < LG_ROLES; role++) {
      if (!an.edited.hands[color][role]) continue;
      x = (int16_t)(14 + (shown % 8) * 31);
      y = (int16_t)(112 + color * 43 + (shown / 8) * 21);
      draw_piece(canvas, x, y, LG_PIECE(role, color), IN_HAND, false);
      write_number(count, an.edited.hands[color][role]);
      lg_text(canvas, &LG_FONT_TEXT, count, (int16_t)(x + 12), (int16_t)(y + 4), C_FONT);
      shown++;
    }
  }
}

void analysis_draw(const lg_canvas *top, const lg_canvas *bottom) {
  char count[4];
  const char *mode = t((uint16_t)(T_MODE_NAME + an.edited.mode));
  uint8_t role;
  uint8_t left;
  int16_t x;
  int16_t y;

  draw_page(top, bottom);
  draw_bar(top, t(T_EDITOR));
  draw_turn_disc(top, 12, 32, an.edited.turn);
  lg_text(top, &LG_FONT_BOLD, analysis_item(T_EDIT_TURN), 24, 36, C_BRIGHT);
  lg_text(top, &LG_FONT_TEXT, mode, (int16_t)(246 - lg_text_width(&LG_FONT_TEXT, mode)), 36, C_FONT);
  /* What keeps the position from the analysis board, and once nothing does, how the editor is used. */
  if (an.problems) draw_wrapped(top, &LG_FONT_TEXT, t(problem_text()), 10, 54, 236, C_RED);
  else draw_wrapped(top, &LG_FONT_TEXT, t(an.in_hand ? T_EDIT_HINT_HAND : T_EDIT_HINT), 10, 54, 236, C_DIM);
  draw_edged(top, 3, 98, 250, 92, 6, C_BORDER, C_BOX, C_BOX);
  draw_hands(top);

  draw_board(bottom);
  lg_fill(bottom, HAND_X, 0, LG_SCREEN_WIDTH - HAND_X, LG_SCREEN_HEIGHT, C_BOX);
  for (role = 0; role < LG_ROLES; role++) {
    if (!an.limits[role]) continue;
    palette_place(role, &x, &y);
    left = left_of(an.color, role);
    if (an.role == role) draw_edged(bottom, x, y, HAND_CELL_WIDTH, PALETTE_ROW, 4, C_PRIMARY, C_CHOSEN, C_CHOSEN);
    draw_piece(bottom, (int16_t)(x + 11), (int16_t)(y + 10), LG_PIECE(role, an.color), IN_HAND, false);
    write_number(count, left);
    lg_text(bottom, &LG_FONT_BOLD, count, (int16_t)(x + 23), (int16_t)(y + 14), left ? C_BRIGHT : C_DIM);
  }
  /* Whose pieces are placed, and where: on the board, drawn as its squares, or in the hand, as a piece on a line. */
  draw_card(bottom, COLOR_X, SWITCH_Y, SWITCH_WIDTH, SWITCH_HEIGHT, false, false);
  draw_turn_disc(bottom, (int16_t)(COLOR_X + SWITCH_WIDTH / 2), (int16_t)(SWITCH_Y + SWITCH_HEIGHT / 2), an.color);
  draw_card(bottom, TARGET_X, SWITCH_Y, SWITCH_WIDTH, SWITCH_HEIGHT, an.in_hand, false);
  x = (int16_t)(TARGET_X + SWITCH_WIDTH / 2);
  if (an.in_hand) {
    draw_turn_disc(bottom, x, (int16_t)(SWITCH_Y + 5), an.color);
    lg_fill(bottom, (int16_t)(x - 7), (int16_t)(SWITCH_Y + 10), 15, 1, C_CLEAR);
  } else {
    lg_frame(bottom, (int16_t)(x - 5), (int16_t)(SWITCH_Y + 2), 10, 10, C_CLEAR);
    lg_fill(bottom, (int16_t)(x - 2), (int16_t)(SWITCH_Y + 2), 1, 10, C_CLEAR);
    lg_fill(bottom, (int16_t)(x + 1), (int16_t)(SWITCH_Y + 2), 1, 10, C_CLEAR);
    lg_fill(bottom, (int16_t)(x - 5), (int16_t)(SWITCH_Y + 5), 10, 1, C_CLEAR);
    lg_fill(bottom, (int16_t)(x - 5), (int16_t)(SWITCH_Y + 8), 10, 1, C_CLEAR);
  }
  draw_button(bottom, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(T_ANALYZE), an.problems ? OFF : PRIMARY, false);
  draw_button(bottom, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT, &LG_FONT_BOLD, t(T_MENU), METAL, false);
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

bool analysis_touch(int16_t x, int16_t y) {
  uint8_t square;
  uint8_t role;
  if (!analysis_screen()) return false;
  square = square_at(x, y);
  if (square != LG_NO_SQUARE) {
    ui.cursor = square;
    edit_square(square, false);
  } else if (inside(x, y, BUTTON_X, DONE_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) {
    analyze();
  } else if (inside(x, y, BUTTON_X, MENU_Y, BUTTON_WIDTH, BUTTON_HEIGHT)) {
    analysis_menu();
  } else if (inside(x, y, COLOR_X, SWITCH_Y, SWITCH_WIDTH, SWITCH_HEIGHT)) {
    an.color ^= 1;
  } else if (inside(x, y, TARGET_X, SWITCH_Y, SWITCH_WIDTH, SWITCH_HEIGHT)) {
    an.in_hand = !an.in_hand;
  } else if (x >= HAND_X && y >= PALETTE_Y && y < PALETTE_Y + 7 * PALETTE_ROW) {
    role = (uint8_t)(((y - PALETTE_Y) / PALETTE_ROW) * 2 + (x - HAND_X) / HAND_CELL_WIDTH);
    if (role < LG_ROLES) choose_role(role);
  }
  return true;
}

/*
 * By the buttons: the directions move over the board, A places the piece picked there or takes the top one off with none
 * picked, B takes it off, L and R pick the piece, X turns to the other side's pieces, SELECT to the hand or the board.
 */
bool analysis_key(uint8_t key) {
  if (!analysis_screen()) return false;
  if (key <= LG_KEY_RIGHT) {
    move_cursor(key);
  } else if (key == LG_KEY_A) {
    if (!an.in_hand) edit_square(ui.cursor, false);
    else if (an.role != NO_ROLE) edit_hand(an.role);
  } else if (key == LG_KEY_B) {
    edit_square(ui.cursor, true);
  } else if (key == LG_KEY_L || key == LG_KEY_R) {
    next_role(key == LG_KEY_R);
  } else if (key == LG_KEY_X) {
    an.color ^= 1;
  } else if (key == LG_KEY_SELECT) {
    an.in_hand = !an.in_hand;
  } else if (key == LG_KEY_Y) {
    analyze();
  } else if (key == LG_KEY_START) {
    analysis_menu();
  }
  return true;
}

/* The menus */

bool analysis_menu(void) {
  if (!analysis_screen() && !analysis_on()) return false;
  ui.menu_count = 0;
  ui.menu[ui.menu_count++] = T_BACK_TO_BOARD;
  if (analysis_screen()) {
    ui.menu[ui.menu_count++] = T_EDIT_TURN;
    ui.menu[ui.menu_count++] = T_EDIT_MODE;
    ui.menu[ui.menu_count++] = T_EDIT_START;
    ui.menu[ui.menu_count++] = T_EDIT_MARSHALS;
  } else {
    if (lg_play_can_take_back(&board)) ui.menu[ui.menu_count++] = T_TAKE_BACK;
    if (board.game.position.phase == LG_PLAY) ui.menu[ui.menu_count++] = T_EDIT_POSITION;
    if (board.game.outcome == LG_ONGOING && lg_has_move(&board.game.position)) ui.menu[ui.menu_count++] = T_PLAY_FROM_HERE;
  }
  ui.menu[ui.menu_count++] = T_LEAVE;
  ui.overlay = OVER_LEARN;
  ui.item = 0;
  return true;
}

bool analysis_choose(uint16_t chosen) {
  if (analysis_screen()) {
    /* Who is to move and the mode change where they are, so the menu stays for the next touch. */
    if (chosen == T_EDIT_TURN) {
      an.edited.turn ^= 1;
      edited_changed();
      ui.overlay = OVER_LEARN;
    } else if (chosen == T_EDIT_MODE) {
      an.edited.mode = (uint8_t)((an.edited.mode + 1) % 4);
      lg_piece_limits(an.edited.mode, an.limits);
      if (an.role != NO_ROLE && !an.limits[an.role]) an.role = NO_ROLE;
      edited_changed();
      ui.overlay = OVER_LEARN;
    } else if (chosen == T_EDIT_START) {
      start_position();
    } else if (chosen == T_EDIT_MARSHALS) {
      marshals_only();
    } else if (chosen == T_LEAVE) {
      go_home(HOME_ANALYSIS);
    }
    return true;
  }
  if (!analysis_on()) return false;
  if (chosen == T_TAKE_BACK) {
    if (lg_play_take_back(&board)) log_again();
    an.mate = IDLE;
  } else if (chosen == T_EDIT_POSITION) {
    open_editor(&board.game.position);
  } else if (chosen == T_PLAY_FROM_HERE) {
    an.on = false;
    an.mate = IDLE;
    setup_from(&board.game.position);
  } else if (chosen == T_LEAVE) {
    an.on = false;
    an.mate = IDLE;
    go_home(HOME_ANALYSIS);
  }
  return true;
}

/* For the tests */

bool lg_ui_analysis(uint8_t *mate, uint8_t *moves) {
  *mate = an.mate;
  *moves = an.mate == FOUND ? an.moves : 0;
  return analysis_on();
}

const lg_position *lg_ui_edited(void) { return &an.edited; }

void lg_ui_where_palette(uint8_t role, int16_t *x, int16_t *y) {
  palette_place(role, x, y);
  *x = (int16_t)(*x + HAND_CELL_WIDTH / 2);
  *y = (int16_t)(*y + PALETTE_ROW / 2);
}

void lg_ui_where_switch(bool target, int16_t *x, int16_t *y) {
  *x = (int16_t)((target ? TARGET_X : COLOR_X) + SWITCH_WIDTH / 2);
  *y = SWITCH_Y + SWITCH_HEIGHT / 2;
}

bool analysis_fits(void) {
  static const uint16_t on_buttons[] = {T_MATE_ASK, T_MATE_STOP, T_ANALYZE};
  static const uint16_t in_menu[] = {T_ANALYZE, T_BACK_TO_BOARD, T_EDIT_POSITION, T_PLAY_FROM_HERE, T_EDIT_START, T_EDIT_MARSHALS};
  static const uint16_t beside[] = {T_MATE_HINT, T_MATE_LOOKING, T_MATE_LINE, T_MATE_NONE_ONE};
  char line[96];
  uint8_t screen = ui.screen;
  uint8_t turn = an.edited.turn;
  uint8_t mode = an.edited.mode;
  uint8_t i;
  bool fit = true;
  for (i = 0; i < sizeof on_buttons / sizeof on_buttons[0]; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(on_buttons[i])) <= BUTTON_WIDTH - 6;
  for (i = 0; i < sizeof in_menu / sizeof in_menu[0]; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(in_menu[i])) <= MENU_WIDTH - 24;
  for (i = 0; i < sizeof beside / sizeof beside[0]; i++) fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(beside[i]), 0, 0, 74, C_FONT) <= 5 * LG_FONT_TEXT.height;
  write_with(line, t(T_MATE_NONE_MANY), LG_MATE_DEPTH, 0);
  fit = fit && draw_wrapped(0, &LG_FONT_TEXT, line, 0, 0, 74, C_FONT) <= 5 * LG_FONT_TEXT.height;
  for (i = 0; i < 2; i++) {
    write_with(line, t((uint16_t)(T_MATES_IN + i)), LG_MATE_DEPTH, 0);
    fit = fit && lg_text_width(&LG_FONT_BOLD, line) <= 146;
  }
  /* The editor: its name, who moves beside the longest mode, the menu's two items that say what is chosen, and its words. */
  ui.screen = LG_SCREEN_EDITOR;
  fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_EDITOR)) <= 150 && lg_text_width(&LG_FONT_BOLD, t(T_ANALYSIS)) <= 60;
  for (an.edited.turn = 0; an.edited.turn < 2; an.edited.turn++) {
    for (an.edited.mode = 0; an.edited.mode < 4; an.edited.mode++) {
      fit = fit && lg_text_width(&LG_FONT_BOLD, analysis_item(T_EDIT_TURN)) + lg_text_width(&LG_FONT_TEXT, t((uint16_t)(T_MODE_NAME + an.edited.mode))) <= 212;
      fit = fit && lg_text_width(&LG_FONT_BOLD, analysis_item(T_EDIT_MODE)) <= MENU_WIDTH - 24;
    }
  }
  ui.screen = screen;
  an.edited.turn = turn;
  an.edited.mode = mode;
  fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_EDIT_HINT), 0, 0, 236, C_FONT) <= 3 * LG_FONT_TEXT.height;
  fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_EDIT_HINT_HAND), 0, 0, 236, C_FONT) <= 3 * LG_FONT_TEXT.height;
  for (i = 0; i < 5; i++) fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t((uint16_t)(T_PROBLEM + i)), 0, 0, 236, C_FONT) <= 3 * LG_FONT_TEXT.height;
  fit = fit && draw_wrapped(0, &LG_FONT_TEXT, t(T_FROM_POSITION), 0, 0, 220, C_FONT) <= 2 * LG_FONT_TEXT.height;
  return fit;
}
