/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * What the player learns from, on the two screens: the site's lessons and practice positions, its rules to read, each
 * piece on its own to move about, the coordinates and a tour of a game's screens. What the site says is the site's own
 * text, read from the content the game carries (learn.h); only the short labels of the console are in texts.c.
 */
#include <string.h>

#include "learn.h"
#include "ui_parts.h"

/* The ways to learn, which are the items of their screen. */
enum { ITEM_LESSONS, ITEM_PRACTICE, ITEM_RULES, ITEM_PIECES, ITEM_COORDS, ITEM_TOUR, ITEMS, ITEM_BACK = ITEMS };
/* What a list has: the stages of the lessons, the practice positions, or the parts of the rules. */
enum { LIST_STAGES, LIST_PRACTICE, LIST_RULES };
/* What an exercise is waiting for. */
enum { PLAYING, TAKING_BACK, ANSWERING, FINISHED, STOPPED };
/* What an exercise says of the last move. */
enum { SAY_NOTHING, SAY_DONE, SAY_STUCK, SAY_MISSED, SAY_DEFENDS, SAY_WRONG, SAY_NO_CHECK };

/* The rows of a page of a list: fewer and taller for the practice positions, whose names take two lines. */
#define ROWS (le.list == LIST_PRACTICE ? 4 : 6)
/* The focus of a list beyond its rows: the way back and the two ends of its pages. */
#define ROW_BACK 0xFF
#define READ_LINES 10
#define ROUND_FRAMES (30 * 60)
#define FLASH_FRAMES 21
#define TOUR_STEPS 6
#define NO_COLUMN 0xFF

/* The parts of the rules: the site's page, its glossary and its quick reference. */
enum { PART_GLOSSARY = 6, PART_SHEET, PARTS };
static const char *const PART_TITLES[PARTS] = {"learn.title", "learn.objectiveTitle", "learn.boardTitle", "learn.towersTitle", "learn.handTitle", "learn.setupTitle", "learn.glossaryTitle", "sheet.title"};
static const char *const PART_TEXTS[PART_GLOSSARY] = {"learn.lead", "learn.objective", "learn.board", "learn.towers", "learn.hand", "learn.setup"};
static const char *const TERMS[] = {"tower", "tier", "stack", "capture", "hand", "drop", "draft", "done", "territory", "jumpers", "betrayal", "check", "mate", "repetition"};
/* The pieces by the site's names for them in its texts, in the order of the roles. */
static const char *const ROLE_KEYS[LG_ROLES] = {"marshal", "general", "lieutenant", "major", "samurai", "lancer", "rider", "spy", "fortress", "soldier", "cannon", "archer", "musketeer", "tactician"};

static struct {
  uint8_t list;
  uint8_t row;
  uint8_t read_page;
  /* The exercise on the screen. */
  uint8_t index;
  uint8_t phase;
  uint8_t says;
  uint8_t stars;
  uint16_t wait;
  bool hint;
  lg_exercise exercise;
  lg_lesson lesson;
  lg_move reply;
  /* The practice position being played, on the game's own screen. */
  bool practising;
  uint8_t practice_index;
  uint8_t result;
  uint8_t player_moves;
  lg_practice practice;
  /* The piece on its own. */
  uint8_t role;
  uint8_t tier;
  bool others;
  /* The coordinates: what a round asks and how it is going. */
  uint8_t way;
  uint8_t side;
  bool running;
  bool played;
  bool new_best;
  uint16_t left;
  uint16_t score;
  uint8_t target;
  uint8_t column;
  uint8_t guess_column;
  uint8_t guess_row;
  uint8_t flash_square;
  uint8_t flash_frames;
  bool flash_good;
  bool touring;
  uint8_t step;
} le;

static char text[LG_TEXT_MAX];
static char other[LG_TEXT_MAX];
static char long_text[3 * LG_TEXT_MAX];
static lg_position placed;

void learn_reset(void) {
  memset(&le, 0, sizeof le);
  le.tier = 1;
  le.column = NO_COLUMN;
  le.flash_square = LG_NO_SQUARE;
}

/* A text of the site in the language of the game, in a place that the next one asked for takes. */
static const char *site(const char *key) {
  lg_learn_text(key, ui.language, text, sizeof text);
  return text;
}

static const char *site_of(const char *before, const char *name, uint8_t length, const char *after) {
  lg_learn_text_of(before, name, length, after, ui.language, text, sizeof text);
  return text;
}

/* A label with its numbers written where it has a #. */
static char *write_with(char *out, const char *label, uint16_t first, uint16_t second) {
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

/*
 * Text broken at its spaces and at its line breaks to fit a width, of which the lines from `first` on are drawn, at
 * most `count` of them. Returns how many lines the whole text has. With no canvas it only counts.
 */
static uint16_t draw_text_lines(const lg_canvas *canvas, const lg_font *font, const char *from, int16_t x, int16_t y, int16_t width, lg_color color, uint16_t first, uint16_t count) {
  char line[160];
  char word[64];
  uint16_t lines = 0;
  uint8_t length = 0;
  uint8_t word_length;
  bool breaks;
  bool ends;
  line[0] = 0;
  while (*from) {
    word_length = 0;
    while (*from && *from != ' ' && *from != '\n' && word_length < sizeof word - 1) word[word_length++] = *from++;
    word[word_length] = 0;
    while (*from == ' ') from++;
    breaks = *from == '\n';
    if (breaks) from++;
    ends = false;
    if (length && length + word_length + 2 < (uint8_t)sizeof line) {
      line[length] = ' ';
      memcpy(line + length + 1, word, (size_t)word_length + 1);
      if (lg_text_width(font, line) > width) {
        line[length] = 0;
        ends = true;
      } else {
        length = (uint8_t)(length + 1 + word_length);
      }
    } else if (length) {
      ends = true;
    } else {
      memcpy(line, word, (size_t)word_length + 1);
      length = word_length;
    }
    if (ends) {
      if (canvas && lines >= first && lines < first + count) lg_text(canvas, font, line, x, (int16_t)(y + (lines - first) * font->height), color);
      lines++;
      memcpy(line, word, (size_t)word_length + 1);
      length = word_length;
    }
    if (breaks) {
      if (canvas && lines >= first && lines < first + count) lg_text(canvas, font, line, x, (int16_t)(y + (lines - first) * font->height), color);
      lines++;
      length = 0;
      line[0] = 0;
    }
  }
  if (length) {
    if (canvas && lines >= first && lines < first + count) lg_text(canvas, font, line, x, (int16_t)(y + (lines - first) * font->height), color);
    lines++;
  }
  return lines;
}

static void draw_star(const lg_canvas *canvas, int16_t x, int16_t y, lg_color color) { lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_STAR, x, y, color); }

/* The stars of a result, the earned ones in gold. */
static void draw_stars(const lg_canvas *canvas, int16_t x, int16_t y, uint8_t stars) {
  uint8_t i;
  for (i = 0; i < LG_STARS_MAX; i++) lg_glyph_draw(canvas, &LG_FONT_SHAPES, LG_SHAPE_STAR_LARGE, (int16_t)(x + i * 17), y, i < stars ? C_GOLD : C_BORDER);
}

static void leave_board(void) {
  ui.play = &game_play;
  ui.overlay = OVER_NONE;
  le.practising = false;
  le.touring = false;
  le.running = false;
}

static void open_hub(uint8_t item) {
  leave_board();
  ui.screen = LG_SCREEN_LEARN;
  ui.focus = item;
}

void learn_open(void) {
  if (!lg_learn_exercises()) return;
  open_hub(ITEM_LESSONS);
}

bool learn_screen(void) { return ui.screen == LG_SCREEN_LEARN || ui.screen == LG_SCREEN_LIST || ui.screen == LG_SCREEN_LESSON || ui.screen == LG_SCREEN_PIECE || ui.screen == LG_SCREEN_COORDS; }

bool learn_board(void) { return ui.screen == LG_SCREEN_LESSON || ui.screen == LG_SCREEN_PIECE || ui.screen == LG_SCREEN_COORDS; }

/* Lists */

static uint8_t list_count(void) { return le.list == LIST_STAGES ? lg_learn_stages() : le.list == LIST_PRACTICE ? lg_learn_practices() : PARTS; }

static uint8_t list_pages(void) { return (uint8_t)((list_count() + ROWS - 1) / ROWS); }

static uint8_t list_page(void) { return le.row == ROW_BACK ? 0 : (uint8_t)(le.row / ROWS); }

static void row_box(uint8_t row, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = 6;
  *y = (int16_t)(25 + (row % ROWS) * (le.list == LIST_PRACTICE ? 37 : 25));
  *width = 244;
  *height = le.list == LIST_PRACTICE ? 34 : 22;
}

/* The two ends of the pages of a list, under its rows. */
static void turn_box(bool forwards, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = forwards ? 206 : 6;
  *y = 175;
  *width = 44;
  *height = 15;
}

static void open_list(uint8_t list, uint8_t row) {
  leave_board();
  le.list = list;
  le.row = row < list_count() ? row : 0;
  le.read_page = 0;
  ui.screen = LG_SCREEN_LIST;
}

/* The stage an exercise belongs to. */
static uint8_t stage_of(uint8_t index) {
  uint8_t stage = 0;
  while (stage + 1 < lg_learn_stages() && lg_learn_stage_first((uint8_t)(stage + 1)) <= index) stage++;
  return stage;
}

/* Adds to what is put together from several texts, as far as there is room. */
static char *add_text(char *out, const char *from) {
  while (*from && out < long_text + sizeof long_text - 1) *out++ = *from++;
  *out = 0;
  return out;
}

/* What a part of the rules says, put together where the site has it in pieces. */
static const char *part_text(uint8_t part) {
  static const char *const sheet[] = {"sheet.turnTitle", "sheet.turn", "sheet.towersTitle", "sheet.towers", "sheet.endTitle", "sheet.end"};
  char *out = long_text;
  uint8_t i;
  long_text[0] = 0;
  if (part < PART_GLOSSARY) return site(PART_TEXTS[part]);
  if (part == PART_GLOSSARY) {
    for (i = 0; i < sizeof TERMS / sizeof TERMS[0]; i++) {
      out = add_text(out, site_of("learn.terms.", TERMS[i], (uint8_t)strlen(TERMS[i]), ".term"));
      out = add_text(out, ": ");
      out = add_text(out, site_of("learn.terms.", TERMS[i], (uint8_t)strlen(TERMS[i]), ".text"));
      out = add_text(out, "\n");
    }
    return long_text;
  }
  out = add_text(out, site("sheet.legend"));
  for (i = 0; i < 6; i++) {
    out = add_text(out, i % 2 ? "\n" : "\n\n");
    out = add_text(out, site(sheet[i]));
  }
  return long_text;
}

static uint8_t part_pages(uint8_t part) {
  uint16_t lines = draw_text_lines(0, &LG_FONT_TEXT, part_text(part), 0, 0, 238, 0, 0, 0);
  return (uint8_t)(lines ? (lines + READ_LINES - 1) / READ_LINES : 1);
}

/* What a practice position asks, as the site words it. */
static void write_goal(char *out, const lg_practice *practice) {
  write_with(out, t(practice->goal == LG_PRACTICE_MATE ? T_GOAL_MATE : practice->goal == LG_PRACTICE_WIN ? T_GOAL_WIN : T_GOAL_SURVIVE), practice->moves, 0);
}

static void draw_list_top(const lg_canvas *top) {
  lg_exercise exercise;
  lg_practice practice;
  char line[96];
  char *end;
  uint16_t stars;
  uint8_t row = le.row == ROW_BACK ? 0 : le.row;
  uint8_t first;
  uint8_t size;
  uint8_t pages;
  uint8_t i;
  int16_t y;
  if (le.list == LIST_STAGES) {
    draw_bar(top, t(T_LESSONS));
    first = lg_learn_stage_first(row);
    size = lg_learn_stage_size(row);
    if (!lg_learn_exercise(first, &exercise)) return;
    end = write_text(line, t(T_STAGE));
    *end++ = ' ';
    write_number(end, (uint16_t)(row + 1));
    lg_text(top, &LG_FONT_TEXT, line, 10, 34, C_DIM);
    lg_text(top, &LG_FONT_HEAD, site_of("lessons.stages.", exercise.stage, exercise.stage_length, ".title"), 10, 50, C_BRIGHT);
    draw_text_lines(top, &LG_FONT_TEXT, site_of("lessons.stages.", exercise.stage, exercise.stage_length, ".intro"), 10, 66, 238, C_FONT, 0, 7);
    /* A star an exercise: gold with all three, clear with some, dark with none. */
    for (i = 0; i < size; i++) draw_star(top, (int16_t)(16 + i * 15), 168, lg_learn_stars((uint8_t)(first + i)) == LG_STARS_MAX ? C_GOLD : lg_learn_stars((uint8_t)(first + i)) ? C_CLEAR : C_BORDER);
    stars = lg_learn_stage_stars(row);
    end = write_number(line, stars);
    *end++ = ' ';
    end = write_text(end, t(T_OF));
    *end++ = ' ';
    end = write_number(end, (uint16_t)(size * LG_STARS_MAX));
    *end++ = ' ';
    write_text(end, t(T_STARS));
    lg_text(top, &LG_FONT_TEXT, line, 10, 186, stars == size * LG_STARS_MAX ? C_GOLD : C_DIM);
  } else if (le.list == LIST_PRACTICE) {
    draw_bar(top, t(T_PRACTICE));
    if (!lg_learn_practice(row, &practice)) return;
    lg_text(top, &LG_FONT_HEAD, site_of("practice.sections.", practice.section, practice.section_length, ".title"), 10, 42, C_BRIGHT);
    y = (int16_t)(60 + 14 * draw_text_lines(top, &LG_FONT_TEXT, site_of("practice.sections.", practice.section, practice.section_length, ".intro"), 10, 60, 238, C_FONT, 0, 4));
    draw_edged(top, 6, (int16_t)(y - 6), 244, 76, 6, C_BORDER, C_BOX, C_BOX);
    draw_turn_disc(top, 18, (int16_t)(y + 8), practice.start.turn);
    y = (int16_t)(y + 12 + 14 * draw_text_lines(top, &LG_FONT_BOLD, site_of("practice.positions.", practice.id, practice.id_length, ""), 30, (int16_t)(y + 12), 210, C_BRIGHT, 0, 2));
    write_goal(line, &practice);
    lg_text(top, &LG_FONT_TEXT, line, 14, (int16_t)(y + 2), C_FONT);
    if (lg_learn_practice_done(row)) {
      write_with(line, t(lg_learn_practice_done(row) == 1 ? T_DONE_IN_ONE : T_DONE_IN_MANY), lg_learn_practice_done(row), 0);
      lg_text(top, &LG_FONT_TEXT, line, 14, (int16_t)(y + 18), C_GOOD);
    }
  } else {
    pages = part_pages(row);
    end = write_number(line, (uint16_t)(le.read_page + 1));
    *end++ = '/';
    write_number(end, pages);
    draw_bar(top, pages > 1 ? line : t(T_RULES));
    lg_text(top, &LG_FONT_HEAD, site(PART_TITLES[row]), 10, 40, C_BRIGHT);
    draw_text_lines(top, &LG_FONT_TEXT, part_text(row), 10, 58, 238, C_FONT, (uint16_t)(le.read_page * READ_LINES), READ_LINES);
  }
}

static void draw_list(const lg_canvas *top, const lg_canvas *bottom) {
  lg_exercise exercise;
  lg_practice practice;
  char line[32];
  char *end;
  uint16_t stars;
  uint8_t page = list_page();
  uint8_t row;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool full;
  draw_page(top, bottom);
  draw_list_top(top);
  draw_back_bar(bottom, t(le.list == LIST_STAGES ? T_LESSONS : le.list == LIST_PRACTICE ? T_PRACTICE : T_RULES), ui.keys && le.row == ROW_BACK);
  for (row = (uint8_t)(page * ROWS); row < list_count() && row < (page + 1) * ROWS; row++) {
    row_box(row, &x, &y, &width, &height);
    /* The part of the rules being read is the chosen one; the other lists go on at a touch. */
    if (le.list == LIST_RULES && row == le.row) draw_edged(bottom, x, y, width, height, 5, C_PRIMARY, C_CHOSEN, C_CHOSEN);
    else draw_edged(bottom, x, y, width, height, 5, C_BORDER, C_METAL_TOP, C_METAL_BOTTOM);
    if (ui.keys && row == le.row) draw_focus(bottom, x, y, width, height);
    if (le.list == LIST_STAGES) {
      if (!lg_learn_exercise(lg_learn_stage_first(row), &exercise)) continue;
      write_number(line, (uint16_t)(row + 1));
      lg_text(bottom, &LG_FONT_TEXT, line, (int16_t)(x + 8), (int16_t)(y + 15), C_DIM);
      lg_text(bottom, &LG_FONT_BOLD, site_of("lessons.stages.", exercise.stage, exercise.stage_length, ".title"), (int16_t)(x + 26), (int16_t)(y + 15), C_CLEAR);
      stars = lg_learn_stage_stars(row);
      full = stars == lg_learn_stage_size(row) * LG_STARS_MAX;
      end = write_number(line, stars);
      *end++ = '/';
      write_number(end, (uint16_t)(lg_learn_stage_size(row) * LG_STARS_MAX));
      lg_text(bottom, &LG_FONT_TEXT, line, (int16_t)(x + width - 22 - lg_text_width(&LG_FONT_TEXT, line)), (int16_t)(y + 15), full ? C_GOLD : C_DIM);
      draw_star(bottom, (int16_t)(x + width - 12), (int16_t)(y + 10), full ? C_GOLD : stars ? C_CLEAR : C_BORDER);
    } else if (le.list == LIST_PRACTICE) {
      if (!lg_learn_practice(row, &practice)) continue;
      site_of("practice.positions.", practice.id, practice.id_length, "");
      draw_text_lines(bottom, &LG_FONT_BOLD, text, (int16_t)(x + 10), (int16_t)(y + (draw_text_lines(0, &LG_FONT_BOLD, text, 0, 0, 210, 0, 0, 0) > 1 ? 14 : 21)), 210, C_CLEAR, 0, 2);
      draw_star(bottom, (int16_t)(x + width - 12), (int16_t)(y + height / 2 - 1), lg_learn_practice_done(row) ? C_GOLD : C_BORDER);
    } else {
      lg_text(bottom, &LG_FONT_BOLD, site(PART_TITLES[row]), (int16_t)(x + 10), (int16_t)(y + 15), row == le.row ? C_BRIGHT : C_CLEAR);
    }
  }
  if (list_pages() > 1) {
    turn_box(false, &x, &y, &width, &height);
    draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, "\xE2\x80\xB9", page ? METAL : OFF, false);
    turn_box(true, &x, &y, &width, &height);
    draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, "\xE2\x80\xBA", page + 1 < list_pages() ? METAL : OFF, false);
    end = write_number(line, (uint16_t)(page + 1));
    *end++ = '/';
    write_number(end, list_pages());
    lg_text_centered(bottom, &LG_FONT_TEXT, line, 128, 186, C_DIM);
  }
}

/* Lessons */

static void open_exercise(uint8_t index) {
  if (!lg_learn_exercise(index, &le.exercise)) return;
  le.index = index;
  lg_lesson_start(&le.lesson, &le.exercise);
  le.phase = PLAYING;
  le.says = SAY_NOTHING;
  le.hint = false;
  le.wait = 0;
  le.practising = false;
  ui.play = &puzzle_play;
  lg_play_study(ui.play, &le.lesson.position);
  ui.bottom = le.lesson.player;
  ui.cursor = LG_SQUARE(4, ui.bottom == LG_WHITE ? 2 : 6);
  ui.overlay = OVER_NONE;
  ui.screen = LG_SCREEN_LESSON;
}

static bool last_of_stage(void) { return le.index + 1 >= lg_learn_stage_first((uint8_t)(stage_of(le.index) + 1)); }

/* On from a finished exercise: the next one, which may be the first of the next stage, or the stages after the last. */
static void next_exercise(void) {
  if (le.index + 1 < lg_learn_exercises()) open_exercise((uint8_t)(le.index + 1));
  else open_list(LIST_STAGES, stage_of(le.index));
}

static void finish_exercise(void) {
  le.stars = lg_lesson_stars(&le.lesson, &le.exercise);
  lg_learn_record(le.index, le.stars);
  le.phase = FINISHED;
  le.says = SAY_DONE;
  play_sound(LG_SOUND_VICTORY);
}

static void lesson_moved(void) {
  uint8_t verdict = lg_lesson_play(&le.lesson, &le.exercise, &ui.play->last, &le.reply);
  le.says = SAY_NOTHING;
  if (verdict == LG_LESSON_WRONG) {
    /* The move stays a while and is taken back, as a wrong move of a puzzle is. */
    le.says = le.lesson.checked ? SAY_WRONG : SAY_NO_CHECK;
    le.phase = TAKING_BACK;
    le.wait = FRAMES(900);
    play_sound(LG_SOUND_NOTIFY);
    return;
  }
  if (verdict == LG_LESSON_REPLY) {
    move_sound();
    le.says = SAY_DEFENDS;
    le.phase = ANSWERING;
    le.wait = FRAMES(450);
    return;
  }
  if (verdict == LG_LESSON_DONE) {
    finish_exercise();
  } else if (verdict == LG_LESSON_PLAY) {
    move_sound();
  } else {
    le.says = verdict == LG_LESSON_STUCK ? SAY_STUCK : SAY_MISSED;
    le.phase = STOPPED;
    play_sound(LG_SOUND_NOTIFY);
  }
  /* The opponent did not move, so the turn is the player's again. */
  lg_play_set(ui.play, &le.lesson.position);
}

static bool lesson_frame(void) {
  if (!le.wait || --le.wait) return false;
  if (le.phase == TAKING_BACK) {
    lg_play_study(ui.play, &le.lesson.position);
  } else if (le.phase == ANSWERING) {
    if (lg_play_move(ui.play, &le.reply)) move_sound();
    lg_play_set(ui.play, &le.lesson.position);
    le.says = SAY_NOTHING;
  }
  le.phase = PLAYING;
  return true;
}

static const char *said(void) {
  static const char *const keys[] = {"", "lessons.done", "lessons.stuck", "lessons.trapMissed", "lessons.mateDefends", "lessons.mateWrong", "lessons.mateNotCheck"};
  return site(keys[le.says]);
}

/*
 * The upper screen of an exercise has room for this many lines: its instruction and, under it, what was said of the
 * last move or the hint. With all of them taken, the line along the bottom makes room.
 */
#define LESSON_LINES 11
#define LESSON_WIDTH 240

static void draw_lesson(const lg_canvas *top, const lg_canvas *bottom) {
  char line[96];
  char *end;
  const uint8_t *hand;
  uint8_t stage = stage_of(le.index);
  uint8_t far = le.lesson.player == LG_WHITE ? LG_BLACK : LG_WHITE;
  uint8_t role;
  uint8_t shown = 0;
  uint16_t lines;
  uint16_t left;
  int16_t y;
  draw_page(top, bottom);
  /* Where the player is: the stage, and the exercise among the stage's. */
  end = write_text(line, t(T_STAGE));
  *end++ = ' ';
  end = write_number(end, (uint16_t)(stage + 1));
  end = write_text(end, " \xC2\xB7 ");
  end = write_number(end, (uint16_t)(le.index - lg_learn_stage_first(stage) + 1));
  *end++ = '/';
  write_number(end, lg_learn_stage_size(stage));
  draw_bar(top, line);
  lg_learn_text_of("lessons.exercises.", le.exercise.id, le.exercise.id_length, ".instruction", ui.language, other, sizeof other);
  lines = draw_text_lines(top, &LG_FONT_TEXT, other, 8, 36, LESSON_WIDTH, C_BRIGHT, 0, LESSON_LINES);
  y = (int16_t)(36 + lines * 14 + 6);
  left = (uint16_t)(lines < LESSON_LINES ? LESSON_LINES - lines : 0);
  if (le.says != SAY_NOTHING) {
    lines = (uint16_t)(lines + draw_text_lines(top, &LG_FONT_TEXT, said(), 8, y, LESSON_WIDTH, le.says == SAY_DONE || le.says == SAY_DEFENDS ? C_GOOD : C_RED, 0, left));
  } else if (le.hint) {
    lg_learn_text_of("lessons.exercises.", le.exercise.id, le.exercise.id_length, ".hint", ui.language, other, sizeof other);
    lines = (uint16_t)(lines + draw_text_lines(top, &LG_FONT_TEXT, other, 8, y, LESSON_WIDTH, C_FONT, 0, left));
  }
  /* Along the bottom: the stars earned, or what earns three and the moves so far; in a mate, the other side's hand. */
  if (le.phase == FINISHED) {
    draw_stars(top, 16, 182, le.stars);
  } else if (lines < LESSON_LINES) {
    if (le.exercise.goal == LG_GOAL_MATE) {
      end = write_text(line, site("lessons.mateStars"));
    } else {
      end = write_text(line, t(T_STARS_IN));
      *end++ = ' ';
      end = write_number(end, le.exercise.par);
      *end++ = ' ';
      end = write_text(end, t(le.exercise.par == 1 ? T_MOVES_ONE : T_MOVES_MANY));
      end = write_text(end, " \xC2\xB7 ");
      end = write_number(end, le.lesson.moves);
      *end++ = ' ';
      end = write_text(end, t(le.lesson.moves == 1 ? T_MOVES_ONE : T_MOVES_MANY));
    }
    lg_text(top, &LG_FONT_TEXT, line, 8, 186, C_DIM);
  }
  if (le.exercise.goal == LG_GOAL_MATE) {
    hand = ui.play->game.position.hands[far];
    for (role = 0; role < LG_ROLES; role++) {
      if (!hand[role] || shown == 3) continue;
      draw_piece(top, (int16_t)(240 - shown * 22), 164, LG_PIECE(role, far), ON_BOARD, false);
      shown++;
    }
  }
  draw_board(bottom);
  draw_hand(bottom);
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

/* Practice */

static void open_practice(uint8_t index) {
  uint8_t player;
  if (!lg_learn_practice(index, &le.practice)) return;
  player = le.practice.start.turn;
  le.practice_index = index;
  le.practising = true;
  le.result = LG_PRACTICE_PLAYING;
  le.player_moves = 0;
  ui.play = &puzzle_play;
  /* The computer at its strongest here, as the site has it at its own. */
  lg_play_start(ui.play, &le.practice.start, player == LG_WHITE ? 0 : 3, player == LG_BLACK ? 0 : 3);
  ui.bottom = player;
  ui.cursor = LG_SQUARE(4, ui.bottom == LG_WHITE ? 2 : 6);
  ui.thinking = false;
  ui.overlay = OVER_NONE;
  clear_log();
  ui.screen = LG_SCREEN_GAME;
}

void learn_played(void) {
  const lg_play *play = ui.play;
  if (!le.practising || ui.screen != LG_SCREEN_GAME || le.result != LG_PRACTICE_PLAYING) return;
  /* The player moves first, so its moves are every other one from the first. */
  le.player_moves = (uint8_t)((play->recorded + 1) / 2 > 0xFF ? 0xFF : (play->recorded + 1) / 2);
  le.result = lg_practice_result(&le.practice, &play->game, le.player_moves, le.practice.start.turn);
  if (le.result == LG_PRACTICE_WON) {
    lg_learn_practice_record(le.practice_index, le.player_moves);
    play_sound(LG_SOUND_VICTORY);
  } else if (le.result == LG_PRACTICE_FAILED) {
    play_sound(LG_SOUND_DEFEAT);
  }
}

bool learn_status(const lg_canvas *canvas) {
  char line[96];
  if (!le.practising || ui.screen != LG_SCREEN_GAME) return false;
  if (le.result == LG_PRACTICE_FAILED) {
    draw_text_lines(canvas, &LG_FONT_TEXT, site("practice.failed"), 10, 36, 236, C_RED, 0, 2);
    return true;
  }
  draw_turn_disc(canvas, 12, 32, le.practice.start.turn);
  if (le.result == LG_PRACTICE_WON) {
    lg_text(canvas, &LG_FONT_BOLD, t(T_GOAL_REACHED), 24, 36, C_GOOD);
    write_with(line, t(le.player_moves == 1 ? T_DONE_IN_ONE : T_DONE_IN_MANY), le.player_moves, 0);
    lg_text(canvas, &LG_FONT_TEXT, line, 24, 50, C_FONT);
    return true;
  }
  write_goal(line, &le.practice);
  lg_text(canvas, &LG_FONT_BOLD, line, 24, 36, C_BRIGHT);
  write_with(line, t(T_MOVE_OF), (uint16_t)(le.player_moves + (lg_play_person_to_move(ui.play) ? 1 : 0)), le.practice.moves);
  lg_text(canvas, &LG_FONT_TEXT, line, 24, 50, lg_play_person_to_move(ui.play) ? C_FONT : C_DIM);
  if (!lg_play_person_to_move(ui.play)) lg_text(canvas, &LG_FONT_TEXT, t(T_THINKING), (int16_t)(246 - lg_text_width(&LG_FONT_TEXT, t(T_THINKING))), 50, C_DIM);
  return true;
}

/* A piece on its own */

static void place(uint8_t square, uint8_t piece) {
  placed.board[square][placed.height[square]++] = piece;
}

/* The piece on the middle of an empty board, on soldiers up to its level, and the site's pieces around it when asked. */
static void set_piece(void) {
  uint8_t level;
  memset(&placed, 0, sizeof placed);
  placed.mode = LG_ADVANCED;
  placed.phase = LG_PLAY;
  placed.turn = LG_WHITE;
  placed.first = LG_WHITE;
  placed.after = LG_AFTER_FIRST;
  placed.done = 3;
  for (level = 1; level < le.tier; level++) place(LG_SQUARE(4, 4), LG_PIECE(LG_SOLDIER, LG_WHITE));
  place(LG_SQUARE(4, 4), LG_PIECE(le.role, LG_WHITE));
  if (le.others) {
    place(LG_SQUARE(3, 6), LG_PIECE(LG_SOLDIER, LG_BLACK));
    place(LG_SQUARE(5, 6), LG_PIECE(LG_SOLDIER, LG_BLACK));
    place(LG_SQUARE(5, 6), LG_PIECE(LG_SOLDIER, LG_BLACK));
    place(LG_SQUARE(4, 7), LG_PIECE(LG_SAMURAI, LG_BLACK));
    place(LG_SQUARE(2, 4), LG_PIECE(LG_FORTRESS, LG_BLACK));
    place(LG_SQUARE(6, 4), LG_PIECE(LG_SOLDIER, LG_BLACK));
    place(LG_SQUARE(6, 4), LG_PIECE(LG_SOLDIER, LG_BLACK));
    place(LG_SQUARE(6, 4), LG_PIECE(LG_SPY, LG_BLACK));
    place(LG_SQUARE(4, 2), LG_PIECE(LG_SOLDIER, LG_WHITE));
  }
  lg_find_marshals(&placed);
  lg_play_study(ui.play, &placed);
}

static void open_piece(uint8_t role) {
  leave_board();
  le.role = role < LG_ROLES ? role : 0;
  ui.play = &puzzle_play;
  ui.bottom = LG_WHITE;
  ui.cursor = LG_SQUARE(4, 4);
  ui.screen = LG_SCREEN_PIECE;
  set_piece();
}

/* The controls beside the board of a piece on its own: the three levels, the other pieces, and the pieces before and after. */
static void tier_box(uint8_t tier, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = (int16_t)(194 + (tier - 1) * 21);
  *y = 18;
  *width = 19;
  *height = 18;
}

static void others_box(int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = BUTTON_X;
  *y = 72;
  *width = BUTTON_WIDTH;
  *height = BUTTON_HEIGHT;
}

static void piece_box(bool next, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = next ? 226 : 194;
  *y = 112;
  *width = 28;
  *height = 18;
}

static void draw_alone(const lg_canvas *top, const lg_canvas *bottom) {
  char line[24];
  char *end;
  uint8_t tier;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  draw_page(top, bottom);
  draw_bar(top, t(T_PIECE_MOVES));
  draw_piece(top, 28, 46, LG_PIECE(le.role, LG_WHITE), LARGE, false);
  lg_text(top, &LG_FONT_HEAD, t((uint8_t)(T_PIECE + le.role)), 54, 44, C_BRIGHT);
  end = write_number(line, (uint16_t)(le.role + 1));
  *end++ = '/';
  write_number(end, LG_ROLES);
  lg_text(top, &LG_FONT_TEXT, line, 54, 58, C_DIM);
  draw_text_lines(top, &LG_FONT_TEXT, site_of("learn.notes.", ROLE_KEYS[le.role], (uint8_t)strlen(ROLE_KEYS[le.role]), ""), 10, 80, 238, C_FONT, 0, 4);
  /* How far it reaches at each level of a tower, as the site's quick reference shows it. */
  for (tier = 1; tier <= LG_MAX_HEIGHT; tier++) {
    x = (int16_t)(20 + (tier - 1) * 82);
    end = write_text(line, t(T_TIER));
    *end++ = ' ';
    write_number(end, tier);
    lg_text(top, &LG_FONT_TEXT, line, x, 138, tier == le.tier ? C_BRIGHT : C_DIM);
    draw_reach_at(top, LG_PIECE(le.role, LG_WHITE), tier, LG_ADVANCED, x, 143, 5);
  }

  draw_board(bottom);
  draw_hand(bottom);
  lg_text(bottom, &LG_FONT_TEXT, t(T_TIER), 196, 13, C_FONT);
  for (tier = 1; tier <= LG_MAX_HEIGHT; tier++) {
    tier_box(tier, &x, &y, &width, &height);
    write_number(line, tier);
    draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, line, tier == le.tier ? PRIMARY : METAL, false);
  }
  draw_text_lines(bottom, &LG_FONT_TEXT, t(T_OTHER_PIECES), 196, 52, 58, C_FONT, 0, 2);
  others_box(&x, &y, &width, &height);
  draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, t(le.others ? T_ON : T_OFF), le.others ? PRIMARY : METAL, false);
  piece_box(false, &x, &y, &width, &height);
  draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, "\xE2\x80\xB9", METAL, false);
  piece_box(true, &x, &y, &width, &height);
  draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, "\xE2\x80\xBA", METAL, false);
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

/* Coordinates */

/* The way to play a round, the side at the bottom, and the button that starts it: the rows of what is asked before one. */
enum { ASK_WAY, ASK_SIDE, ASK_START, ASKS };

static void ask_box(uint8_t row, uint8_t option, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  if (row == ASK_WAY) {
    *x = 14;
    *y = (int16_t)(40 + option * 22);
    *width = 164;
    *height = 19;
  } else if (row == ASK_SIDE) {
    *x = (int16_t)(14 + option * 56);
    *y = 104;
    *width = 52;
    *height = 19;
  } else {
    *x = 44;
    *y = 136;
    *width = 104;
    *height = 24;
  }
}

static uint8_t ask_options(uint8_t row) { return row == ASK_WAY ? LG_COORDS_WAYS : row == ASK_SIDE ? 3 : 1; }

/* The digits beside the board, in two columns: the column of a square, then its row. */
static void digit_box(bool row, uint8_t digit, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = row ? 226 : 196;
  *y = (int16_t)(16 + (digit - 1) * 17);
  *width = 26;
  *height = 15;
}

/* A square by the rulebook's numbers, which count from the right and from the far side as White sees the board. */
static uint8_t column_of(uint8_t square) { return (uint8_t)(LG_BOARD_SIZE - lg_file_of[square]); }
static uint8_t row_of(uint8_t square) { return (uint8_t)(LG_BOARD_SIZE - lg_rank_of[square]); }

static void next_target(void) {
  uint8_t square;
  do square = (uint8_t)(lg_training_chance() % LG_SQUARES);
  while (square == le.target);
  le.target = square;
  le.column = NO_COLUMN;
}

static void open_coords(void) {
  leave_board();
  memset(&placed, 0, sizeof placed);
  placed.mode = LG_ADVANCED;
  placed.phase = LG_PLAY;
  placed.done = 3;
  lg_find_marshals(&placed);
  ui.play = &puzzle_play;
  lg_play_study(ui.play, &placed);
  ui.bottom = LG_WHITE;
  ui.focus = ASK_START;
  le.played = false;
  le.flash_frames = 0;
  ui.screen = LG_SCREEN_COORDS;
}

static void start_round(void) {
  ui.bottom = le.side == 2 ? (uint8_t)(lg_training_chance() & 1) : le.side;
  ui.cursor = LG_SQUARE(4, 4);
  le.running = true;
  le.played = true;
  le.new_best = false;
  le.left = ROUND_FRAMES;
  le.score = 0;
  le.target = LG_NO_SQUARE;
  le.guess_column = 5;
  le.guess_row = 5;
  le.flash_frames = 0;
  next_target();
}

static void answer(uint8_t square) {
  le.flash_square = le.way == LG_COORDS_FIND ? square : le.target;
  le.flash_good = square == le.target;
  le.flash_frames = FLASH_FRAMES;
  if (le.flash_good) {
    le.score++;
    next_target();
  } else {
    le.column = NO_COLUMN;
    play_sound(LG_SOUND_NOTIFY);
  }
}

/* A digit of the name of the lit square: its column first, and its row answers. */
static void name_digit(bool row, uint8_t digit) {
  uint8_t square;
  if (!row) {
    le.column = digit;
    return;
  }
  if (le.column == NO_COLUMN) return;
  square = LG_SQUARE(LG_BOARD_SIZE - le.column, LG_BOARD_SIZE - digit);
  answer(square);
}

static bool coords_frame(void) {
  bool dirty = false;
  uint16_t shown = (uint16_t)(le.left / 6);
  if (le.flash_frames && !--le.flash_frames) dirty = true;
  if (!le.running) return dirty;
  le.left--;
  if (le.left / 6 != shown) dirty = true;
  if (le.left) return dirty;
  le.running = false;
  le.new_best = lg_learn_coords_record(le.way, le.score);
  ui.overlay = OVER_NONE;
  ui.focus = ASK_START;
  lg_play_unpick(ui.play);
  play_sound(LG_SOUND_NOTIFY);
  return true;
}

static void write_square_name(char *out, uint8_t column, uint8_t row) {
  out = write_number(out, column);
  *out++ = '-';
  write_number(out, row);
}

static void draw_coords(const lg_canvas *top, const lg_canvas *bottom) {
  char line[64];
  char *end;
  uint8_t row;
  uint8_t option;
  uint8_t digit;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool chosen;
  draw_page(top, bottom);
  draw_bar(top, t(T_COORDS));
  if (le.running) {
    /* The time left as a bar that empties, and the score. */
    lg_fill(top, 10, 30, 236, 6, C_ZEBRA);
    lg_fill(top, 10, 30, (int16_t)((uint32_t)le.left * 236 / ROUND_FRAMES), 6, le.left < 5 * 60 ? C_RED : C_PRIMARY);
    end = write_text(line, t(T_SCORE));
    *end++ = ' ';
    write_number(end, le.score);
    lg_text(top, &LG_FONT_BOLD, line, 10, 56, C_BRIGHT);
    end = write_number(line, (uint16_t)((le.left + 59) / 60));
    write_text(end, " s");
    lg_text(top, &LG_FONT_TEXT, line, (int16_t)(246 - lg_text_width(&LG_FONT_TEXT, line)), 56, C_FONT);
    draw_edged(top, 48, 68, 160, 80, 8, C_BORDER, C_BOX, C_BOX);
    if (le.way == LG_COORDS_FIND) {
      write_square_name(line, column_of(le.target), row_of(le.target));
    } else {
      /* The name being given: the column chosen and, with the buttons, the row the pad is on. */
      end = line;
      if (le.column == NO_COLUMN && !ui.keys) {
        end = write_text(end, "?");
      } else {
        end = write_number(end, le.column == NO_COLUMN ? le.guess_column : le.column);
      }
      *end++ = '-';
      if (ui.keys) write_number(end, le.guess_row);
      else write_text(end, "?");
    }
    lg_text_centered(top, &LG_FONT_TITLE, line, 128, 118, C_BRIGHT);
    draw_text_lines(top, &LG_FONT_TEXT, site(le.way == LG_COORDS_FIND ? "coordinates.findHelp" : "coordinates.nameHelp"), 10, 168, 238, C_DIM, 0, 2);
  } else {
    draw_text_lines(top, &LG_FONT_TEXT, site("coordinates.intro"), 10, 38, 238, C_FONT, 0, 4);
    draw_edged(top, 8, 98, 240, 86, 6, C_BORDER, C_BOX, C_BOX);
    if (le.played) {
      end = write_text(line, t(T_TIME_UP));
      *end++ = ' ';
      end = write_text(end, t(T_SCORE));
      *end++ = ' ';
      write_number(end, le.score);
      lg_text(top, &LG_FONT_BOLD, line, 18, 116, C_BRIGHT);
      if (le.new_best) lg_text(top, &LG_FONT_TEXT, site("coordinates.newBest"), 18, 132, C_GOOD);
    }
    for (option = 0; option < LG_COORDS_WAYS; option++) {
      y = (int16_t)(152 + option * 16);
      lg_text(top, &LG_FONT_TEXT, site(option == LG_COORDS_FIND ? "coordinates.find" : "coordinates.name"), 18, y, C_FONT);
      end = write_text(line, t(T_BEST));
      *end++ = ' ';
      write_number(end, lg_learn_coords_best(option));
      lg_text(top, &LG_FONT_BOLD, line, (int16_t)(238 - lg_text_width(&LG_FONT_BOLD, line)), y, C_BRIGHT);
    }
  }

  draw_board(bottom);
  draw_hand(bottom);
  if (le.running && le.way == LG_COORDS_NAME) {
    lg_text_centered(bottom, &LG_FONT_TEXT, t(T_COLUMN), 209, 11, C_DIM);
    lg_text_centered(bottom, &LG_FONT_TEXT, t(T_ROW), 239, 11, C_DIM);
    for (digit = 1; digit <= LG_BOARD_SIZE; digit++) {
      write_number(line, digit);
      digit_box(false, digit, &x, &y, &width, &height);
      draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, line, le.column == digit ? PRIMARY : METAL, false);
      digit_box(true, digit, &x, &y, &width, &height);
      draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, line, le.column == NO_COLUMN ? OFF : METAL, false);
    }
  }
  if (!le.running) {
    /* What is asked before a round, over the board. */
    lg_tint(bottom, 0, 0, HAND_X, LG_SCREEN_HEIGHT, C_PAGE, 10);
    draw_edged(bottom, 6, 30, 180, 138, 7, C_BORDER, C_BOX, C_BOX);
    for (row = 0; row < ASKS; row++) {
      for (option = 0; option < ask_options(row); option++) {
        ask_box(row, option, &x, &y, &width, &height);
        if (row == ASK_START) {
          draw_button(bottom, x, y, width, height, &LG_FONT_BOLD, le.played ? t(T_PLAY_AGAIN) : t(T_START), PRIMARY, ui.keys && ui.focus == row);
          continue;
        }
        chosen = row == ASK_WAY ? le.way == option : le.side == option;
        draw_card(bottom, x, y, width, height, chosen, ui.keys && ui.focus == row && chosen);
        if (row == ASK_WAY) lg_text(bottom, &LG_FONT_TEXT, site(option == LG_COORDS_FIND ? "coordinates.find" : "coordinates.name"), (int16_t)(x + 8), (int16_t)(y + 13), chosen ? C_BRIGHT : C_CLEAR);
        else lg_text_centered(bottom, &LG_FONT_TEXT, t((uint8_t)(T_WHITE + option)), (int16_t)(x + width / 2), (int16_t)(y + 13), chosen ? C_BRIGHT : C_CLEAR);
      }
    }
    lg_text(bottom, &LG_FONT_TEXT, t(T_SIDE), 14, 98, C_DIM);
  }
  if (ui.overlay != OVER_NONE) draw_overlay(bottom);
}

void learn_marks(const lg_canvas *canvas) {
  uint8_t squares[LG_GOAL_SQUARES];
  uint8_t count;
  uint8_t i;
  int16_t x;
  int16_t y;
  if (ui.screen == LG_SCREEN_LESSON) {
    /* The squares still to reach: a star in the middle of an empty one, in the corner of one with a tower. */
    count = lg_lesson_targets(&le.lesson, &le.exercise, squares);
    for (i = 0; i < count; i++) {
      square_place(squares[i], &x, &y);
      if (ui.play->game.position.height[squares[i]]) draw_star(canvas, (int16_t)(x + CELL - 6), (int16_t)(y + 6), C_GOLD);
      else draw_star(canvas, (int16_t)(x + CELL / 2), (int16_t)(y + CELL / 2), C_GOLD);
    }
  } else if (ui.screen == LG_SCREEN_COORDS) {
    if (le.running && le.way == LG_COORDS_NAME && le.target != LG_NO_SQUARE) {
      square_place(le.target, &x, &y);
      lg_tint(canvas, (int16_t)(x + 1), (int16_t)(y + 1), CELL - 1, CELL - 1, C_PRIMARY, 11);
    }
    if (le.flash_frames && le.flash_square != LG_NO_SQUARE) {
      square_place(le.flash_square, &x, &y);
      lg_tint(canvas, (int16_t)(x + 1), (int16_t)(y + 1), CELL - 1, CELL - 1, le.flash_good ? C_GOOD : C_RED, 11);
    }
  }
}

/* The tour */

/* What each step shows: the screen it is on, the upper one first, and where on it. */
static const struct {
  bool lower;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
} STEPS[TOUR_STEPS] = {
    {true, 0, 0, 191, 192}, {true, 192, 0, 64, 152}, {true, 192, 153, 64, 39}, {false, 0, 22, 256, 32}, {false, 0, 54, 256, 44}, {false, 0, 99, 256, 93},
};

static void open_tour(void) {
  leave_board();
  lg_setup(&placed, LG_INTRO, LG_WHITE, 0, LG_AFTER_FIRST);
  ui.play = &puzzle_play;
  lg_play_start(ui.play, &placed, 0, 0);
  ui.bottom = LG_WHITE;
  ui.thinking = false;
  clear_log();
  le.touring = true;
  le.step = 0;
  ui.screen = LG_SCREEN_GAME;
}

static void tour_step(bool forwards) {
  if (!forwards) {
    if (le.step) le.step--;
    return;
  }
  if (le.step < TOUR_STEPS) {
    le.step++;
    return;
  }
  lg_learn_tour_done();
  open_hub(ITEM_TOUR);
}

void learn_over(const lg_canvas *top, const lg_canvas *bottom) {
  const lg_canvas *shown;
  const lg_canvas *told;
  char line[16];
  char *end;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  uint16_t lines;
  if (!le.touring || ui.screen != LG_SCREEN_GAME) return;
  if (le.step == TOUR_STEPS) {
    /* The last words, over both screens. */
    lg_tint(top, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_PAGE, 11);
    lg_tint(bottom, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_PAGE, 11);
    draw_edged(top, 18, 60, 220, 76, 7, C_PRIMARY, C_BOX, C_BOX);
    draw_text_lines(top, &LG_FONT_TEXT, t(T_TOUR_END), 28, 82, 200, C_BRIGHT, 0, 4);
    return;
  }
  x = STEPS[le.step].x;
  y = STEPS[le.step].y;
  width = STEPS[le.step].width;
  height = STEPS[le.step].height;
  shown = STEPS[le.step].lower ? bottom : top;
  told = STEPS[le.step].lower ? top : bottom;
  /* Everything but what the step is about goes dark, and the other screen says what it is. */
  lg_tint(shown, 0, 0, LG_SCREEN_WIDTH, y, C_PAGE, 10);
  lg_tint(shown, 0, (int16_t)(y + height), LG_SCREEN_WIDTH, (int16_t)(LG_SCREEN_HEIGHT - y - height), C_PAGE, 10);
  lg_tint(shown, 0, y, x, height, C_PAGE, 10);
  lg_tint(shown, (int16_t)(x + width), y, (int16_t)(LG_SCREEN_WIDTH - x - width), height, C_PAGE, 10);
  lg_frame(shown, x, y, width, height, C_PRIMARY);
  lg_frame(shown, (int16_t)(x + 1), (int16_t)(y + 1), (int16_t)(width - 2), (int16_t)(height - 2), C_PRIMARY);
  lg_tint(told, 0, 0, LG_SCREEN_WIDTH, LG_SCREEN_HEIGHT, C_PAGE, 11);
  lines = draw_text_lines(0, &LG_FONT_TEXT, t((uint8_t)(T_TOUR_STEP + le.step)), 0, 0, 200, 0, 0, 0);
  height = (int16_t)(lines * 14 + 50);
  y = (int16_t)((LG_SCREEN_HEIGHT - height) / 2);
  draw_edged(told, 18, y, 220, height, 7, C_PRIMARY, C_BOX, C_BOX);
  end = write_number(line, (uint16_t)(le.step + 1));
  *end++ = '/';
  write_number(end, TOUR_STEPS);
  lg_text(told, &LG_FONT_BOLD, line, 28, (int16_t)(y + 18), C_PRIMARY);
  draw_text_lines(told, &LG_FONT_TEXT, t((uint8_t)(T_TOUR_STEP + le.step)), 28, (int16_t)(y + 34), 200, C_BRIGHT, 0, lines);
  lg_text(told, &LG_FONT_TEXT, t(T_TOUR_HOW), 28, (int16_t)(y + height - 8), C_DIM);
}

/* The screen of the ways to learn */

static void item_box(uint8_t item, int16_t *x, int16_t *y, int16_t *width, int16_t *height) {
  *x = (int16_t)(6 + (item % 2) * 124);
  *y = (int16_t)(26 + (item / 2) * 55);
  *width = 120;
  *height = 51;
}

static uint16_t stars_earned(void) {
  uint16_t stars = 0;
  uint8_t stage;
  for (stage = 0; stage < lg_learn_stages(); stage++) stars = (uint16_t)(stars + lg_learn_stage_stars(stage));
  return stars;
}

static uint8_t practices_done(void) {
  uint8_t done = 0;
  uint8_t i;
  for (i = 0; i < lg_learn_practices(); i++) done = (uint8_t)(done + (lg_learn_practice_done(i) ? 1 : 0));
  return done;
}

/* What each way to learn says under its name: how far the player went in it, or what it is. */
static void write_item(char *out, uint8_t item) {
  if (item == ITEM_LESSONS) {
    out = write_number(out, stars_earned());
    *out++ = ' ';
    out = write_text(out, t(T_OF));
    *out++ = ' ';
    out = write_number(out, (uint16_t)(lg_learn_exercises() * LG_STARS_MAX));
    *out++ = ' ';
    write_text(out, t(T_STARS));
  } else if (item == ITEM_PRACTICE) {
    out = write_number(out, practices_done());
    *out++ = ' ';
    out = write_text(out, t(T_OF));
    *out++ = ' ';
    out = write_number(out, lg_learn_practices());
    *out++ = ' ';
    write_text(out, t(T_DONE_MANY));
  } else if (item == ITEM_COORDS) {
    out = write_text(out, t(T_BEST));
    *out++ = ' ';
    write_number(out, lg_learn_coords_best(LG_COORDS_FIND) > lg_learn_coords_best(LG_COORDS_NAME) ? lg_learn_coords_best(LG_COORDS_FIND) : lg_learn_coords_best(LG_COORDS_NAME));
  } else {
    write_text(out, t(item == ITEM_RULES ? T_RULES_ABOUT : item == ITEM_PIECES ? T_PIECE_MOVES_ABOUT : T_TOUR_ABOUT));
  }
}

static void draw_items(const lg_canvas *top, const lg_canvas *bottom) {
  static const uint8_t titles[ITEMS] = {T_LESSONS, T_PRACTICE, T_RULES, T_PIECE_MOVES, T_COORDS, T_TOUR};
  char line[96];
  uint8_t item;
  int16_t x;
  int16_t y;
  int16_t width;
  int16_t height;
  bool primary;
  draw_page(top, bottom);
  draw_bar(top, t(T_LEARN));
  draw_edged(top, 8, 28, 240, 156, 6, C_BORDER, C_BOX, C_BOX);
  lg_text(top, &LG_FONT_HEAD, site("learn.title"), 18, 50, C_BRIGHT);
  draw_text_lines(top, &LG_FONT_TEXT, site("lessons.intro"), 18, 68, 220, C_FONT, 0, 5);
  for (item = 0; item < 2; item++) {
    y = (int16_t)(154 + item * 18);
    lg_text(top, &LG_FONT_BOLD, t(item ? T_PRACTICE : T_LESSONS), 18, y, C_CLEAR);
    write_item(line, item);
    lg_text(top, &LG_FONT_TEXT, line, (int16_t)(238 - lg_text_width(&LG_FONT_TEXT, line)), y, C_BRIGHT);
  }
  draw_back_bar(bottom, t(T_LEARN), ui.keys && ui.focus == ITEM_BACK);
  for (item = 0; item < ITEMS; item++) {
    item_box(item, &x, &y, &width, &height);
    /* The lessons are where someone new starts, until every star is earned. */
    primary = item == ITEM_LESSONS && stars_earned() < lg_learn_exercises() * LG_STARS_MAX;
    if (primary) draw_edged(bottom, x, y, width, height, 5, C_PRIMARY_EDGE, C_PRIMARY_TOP, C_PRIMARY_BOTTOM);
    else draw_edged(bottom, x, y, width, height, 5, C_BORDER, C_METAL_TOP, C_METAL_BOTTOM);
    if (ui.keys && ui.focus == item) draw_focus(bottom, x, y, width, height);
    lg_text(bottom, &LG_FONT_BOLD, t(titles[item]), (int16_t)(x + 8), (int16_t)(y + 16), primary ? C_BRIGHT : C_CLEAR);
    write_item(line, item);
    draw_text_lines(bottom, &LG_FONT_TEXT, line, (int16_t)(x + 8), (int16_t)(y + 30), (int16_t)(width - 14), primary ? C_BRIGHT : C_DIM, 0, 2);
    if (item == ITEM_TOUR && lg_learn_toured()) draw_star(bottom, (int16_t)(x + width - 12), (int16_t)(y + 11), C_GOLD);
  }
}

static void choose_learn(uint8_t item) {
  uint8_t stage;
  uint8_t row;
  ui.focus = item;
  if (item == ITEM_LESSONS) {
    /* The first stage with a star still to earn. */
    for (stage = 0; stage + 1 < lg_learn_stages() && lg_learn_stage_stars(stage) == lg_learn_stage_size(stage) * LG_STARS_MAX; stage++) {}
    open_list(LIST_STAGES, stage);
  } else if (item == ITEM_PRACTICE) {
    for (row = 0; row + 1 < lg_learn_practices() && lg_learn_practice_done(row); row++) {}
    open_list(LIST_PRACTICE, row);
  } else if (item == ITEM_RULES) {
    open_list(LIST_RULES, 0);
  } else if (item == ITEM_PIECES) {
    open_piece(le.role);
  } else if (item == ITEM_COORDS) {
    open_coords();
  } else if (item == ITEM_TOUR) {
    open_tour();
  } else {
    go_home(HOME_LEARN);
  }
}

void learn_draw(const lg_canvas *top, const lg_canvas *bottom) {
  if (ui.screen == LG_SCREEN_LEARN) draw_items(top, bottom);
  else if (ui.screen == LG_SCREEN_LIST) draw_list(top, bottom);
  else if (ui.screen == LG_SCREEN_LESSON) draw_lesson(top, bottom);
  else if (ui.screen == LG_SCREEN_PIECE) draw_alone(top, bottom);
  else draw_coords(top, bottom);
}

/* Input */

static void choose_row(uint8_t row) {
  if (le.list == LIST_STAGES) {
    le.row = row;
    open_exercise(lg_learn_resume(row));
  } else if (le.list == LIST_PRACTICE) {
    le.row = row;
    open_practice(row);
  } else if (row == le.row) {
    /* The part being read goes on to its next page, and from the last back to the first. */
    le.read_page = (uint8_t)((le.read_page + 1) % part_pages(row));
  } else {
    le.row = row;
    le.read_page = 0;
  }
}

static void turn_page(bool forwards) {
  uint8_t page = list_page();
  if (forwards ? page + 1 >= list_pages() : !page) return;
  le.row = (uint8_t)((forwards ? page + 1 : page - 1) * ROWS);
  le.read_page = 0;
}

static void leave_list(void) { open_hub(le.list == LIST_STAGES ? ITEM_LESSONS : le.list == LIST_PRACTICE ? ITEM_PRACTICE : ITEM_RULES); }

static void step_piece(bool forwards) {
  le.role = (uint8_t)((le.role + (forwards ? 1 : LG_ROLES - 1)) % LG_ROLES);
  set_piece();
}

static void set_tier(uint8_t tier) {
  le.tier = tier;
  set_piece();
}

bool learn_touch(int16_t x, int16_t y) {
  int16_t left;
  int16_t top;
  int16_t width;
  int16_t height;
  uint8_t item;
  uint8_t option;
  uint8_t square;
  if (le.touring && ui.screen == LG_SCREEN_GAME) {
    tour_step(true);
    return true;
  }
  if (!learn_screen() || ui.overlay != OVER_NONE) return false;
  if (ui.screen == LG_SCREEN_LEARN || ui.screen == LG_SCREEN_LIST) {
    back_box(&left, &top, &width, &height);
    if (inside(x, y, left, top, width, height)) {
      if (ui.screen == LG_SCREEN_LEARN) go_home(HOME_LEARN);
      else leave_list();
      return true;
    }
  }
  if (ui.screen == LG_SCREEN_LEARN) {
    for (item = 0; item < ITEMS; item++) {
      item_box(item, &left, &top, &width, &height);
      if (inside(x, y, left, top, width, height)) choose_learn(item);
    }
    return true;
  }
  if (ui.screen == LG_SCREEN_LIST) {
    for (item = (uint8_t)(list_page() * ROWS); item < list_count() && item < (list_page() + 1) * ROWS; item++) {
      row_box(item, &left, &top, &width, &height);
      if (inside(x, y, left, top, width, height)) {
        choose_row(item);
        return true;
      }
    }
    for (option = 0; option < 2 && list_pages() > 1; option++) {
      turn_box(option, &left, &top, &width, &height);
      if (inside(x, y, left, top, width, height)) turn_page(option);
    }
    return true;
  }
  if (ui.screen == LG_SCREEN_PIECE) {
    for (item = 1; item <= LG_MAX_HEIGHT; item++) {
      tier_box(item, &left, &top, &width, &height);
      if (!inside(x, y, left, top, width, height)) continue;
      set_tier(item);
      return true;
    }
    others_box(&left, &top, &width, &height);
    if (inside(x, y, left, top, width, height)) {
      le.others = !le.others;
      set_piece();
      return true;
    }
    for (option = 0; option < 2; option++) {
      piece_box(option, &left, &top, &width, &height);
      if (!inside(x, y, left, top, width, height)) continue;
      step_piece(option);
      return true;
    }
    return false;
  }
  if (ui.screen == LG_SCREEN_COORDS) {
    if (!le.running) {
      for (item = 0; item < ASKS; item++) {
        for (option = 0; option < ask_options(item); option++) {
          ask_box(item, option, &left, &top, &width, &height);
          if (!inside(x, y, left, top, width, height)) continue;
          ui.focus = item;
          if (item == ASK_WAY) le.way = option;
          else if (item == ASK_SIDE) le.side = option;
          else start_round();
          return true;
        }
      }
      /* Beside the board, the menu is still there to leave by. */
      return x < HAND_X;
    }
    square = square_at(x, y);
    if (square != LG_NO_SQUARE) {
      if (le.way == LG_COORDS_FIND) answer(square);
      return true;
    }
    if (le.way == LG_COORDS_NAME) {
      for (item = 1; item <= LG_BOARD_SIZE; item++) {
        for (option = 0; option < 2; option++) {
          digit_box(option, item, &left, &top, &width, &height);
          if (!inside(x, y, left, top, width, height)) continue;
          name_digit(option, item);
          return true;
        }
      }
    }
    return false;
  }
  return false;
}

static void items_key(uint8_t key) {
  if (key == LG_KEY_B || key == LG_KEY_START) {
    go_home(HOME_LEARN);
  } else if (key == LG_KEY_A) {
    choose_learn(ui.focus);
  } else if (ui.focus == ITEM_BACK) {
    if (key == LG_KEY_DOWN) ui.focus = 0;
    else if (key == LG_KEY_UP) ui.focus = ITEMS - 2;
  } else if (key == LG_KEY_LEFT || key == LG_KEY_RIGHT) {
    ui.focus ^= 1;
  } else if (key == LG_KEY_DOWN) {
    ui.focus = ui.focus + 2 < ITEMS ? (uint8_t)(ui.focus + 2) : ITEM_BACK;
  } else if (key == LG_KEY_UP) {
    ui.focus = ui.focus >= 2 ? (uint8_t)(ui.focus - 2) : ITEM_BACK;
  }
}

static void list_key(uint8_t key) {
  uint8_t count = list_count();
  if (key == LG_KEY_B || key == LG_KEY_START) {
    leave_list();
  } else if (key == LG_KEY_A) {
    if (le.row == ROW_BACK) leave_list();
    else choose_row(le.row);
  } else if (key == LG_KEY_DOWN) {
    le.row = le.row == ROW_BACK ? 0 : le.row + 1 < count ? (uint8_t)(le.row + 1) : ROW_BACK;
    le.read_page = 0;
  } else if (key == LG_KEY_UP) {
    le.row = le.row == ROW_BACK ? (uint8_t)(count - 1) : le.row ? (uint8_t)(le.row - 1) : ROW_BACK;
    le.read_page = 0;
  } else if (key == LG_KEY_L || key == LG_KEY_R || key == LG_KEY_LEFT || key == LG_KEY_RIGHT) {
    /* The pages of what is read, and otherwise those of the list. */
    if (le.list == LIST_RULES && le.row != ROW_BACK && part_pages(le.row) > 1) {
      le.read_page = (uint8_t)((le.read_page + (key == LG_KEY_R || key == LG_KEY_RIGHT ? 1 : part_pages(le.row) - 1)) % part_pages(le.row));
    } else if (le.row != ROW_BACK) {
      turn_page(key == LG_KEY_R || key == LG_KEY_RIGHT);
    }
  }
}

static void coords_key(uint8_t key) {
  int8_t file;
  int8_t rank;
  int8_t turn = ui.bottom == LG_BLACK ? -1 : 1;
  if (!le.running) {
    if (key == LG_KEY_B) open_hub(ITEM_COORDS);
    else if (key == LG_KEY_DOWN) ui.focus = (uint8_t)((ui.focus + 1) % ASKS);
    else if (key == LG_KEY_UP) ui.focus = (uint8_t)((ui.focus + ASKS - 1) % ASKS);
    else if (ui.focus == ASK_START && key == LG_KEY_A) start_round();
    else if (ui.focus == ASK_WAY && (key == LG_KEY_LEFT || key == LG_KEY_RIGHT || key == LG_KEY_A)) le.way = (uint8_t)((le.way + 1) % LG_COORDS_WAYS);
    else if (ui.focus == ASK_SIDE && (key == LG_KEY_RIGHT || key == LG_KEY_A)) le.side = (uint8_t)((le.side + 1) % 3);
    else if (ui.focus == ASK_SIDE && key == LG_KEY_LEFT) le.side = (uint8_t)((le.side + 2) % 3);
    return;
  }
  if (le.way == LG_COORDS_FIND) {
    file = (int8_t)lg_file_of[ui.cursor];
    rank = (int8_t)lg_rank_of[ui.cursor];
    if (key == LG_KEY_UP) rank = (int8_t)(rank + turn);
    if (key == LG_KEY_DOWN) rank = (int8_t)(rank - turn);
    if (key == LG_KEY_RIGHT) file = (int8_t)(file + turn);
    if (key == LG_KEY_LEFT) file = (int8_t)(file - turn);
    if (file >= 0 && rank >= 0 && file < LG_BOARD_SIZE && rank < LG_BOARD_SIZE) ui.cursor = LG_SQUARE(file, rank);
    if (key == LG_KEY_A) answer(ui.cursor);
    return;
  }
  /* The pad writes the name: across for the column, up and down for the row, and A gives it. */
  if (key == LG_KEY_LEFT) le.guess_column = le.guess_column < LG_BOARD_SIZE ? (uint8_t)(le.guess_column + 1) : 1;
  if (key == LG_KEY_RIGHT) le.guess_column = le.guess_column > 1 ? (uint8_t)(le.guess_column - 1) : LG_BOARD_SIZE;
  if (key == LG_KEY_DOWN) le.guess_row = le.guess_row < LG_BOARD_SIZE ? (uint8_t)(le.guess_row + 1) : 1;
  if (key == LG_KEY_UP) le.guess_row = le.guess_row > 1 ? (uint8_t)(le.guess_row - 1) : LG_BOARD_SIZE;
  if (key == LG_KEY_A) answer(LG_SQUARE(LG_BOARD_SIZE - le.guess_column, LG_BOARD_SIZE - le.guess_row));
}

bool learn_key(uint8_t key) {
  if (le.touring && ui.screen == LG_SCREEN_GAME) {
    if (key == LG_KEY_START) open_hub(ITEM_TOUR);
    else if (key == LG_KEY_B) tour_step(false);
    else if (key == LG_KEY_A) tour_step(true);
    return true;
  }
  if (!learn_screen() || ui.overlay != OVER_NONE) return false;
  if (ui.screen == LG_SCREEN_LEARN) {
    items_key(key);
    return true;
  }
  if (ui.screen == LG_SCREEN_LIST) {
    list_key(key);
    return true;
  }
  if (ui.screen == LG_SCREEN_COORDS) {
    if (key == LG_KEY_START || key == LG_KEY_SELECT) return false;
    coords_key(key);
    return true;
  }
  if (ui.screen == LG_SCREEN_PIECE) {
    if (key == LG_KEY_L || key == LG_KEY_R) {
      step_piece(key == LG_KEY_R);
    } else if (key == LG_KEY_SELECT) {
      set_tier((uint8_t)(le.tier % LG_MAX_HEIGHT + 1));
    } else if (key == LG_KEY_X) {
      le.others = !le.others;
      set_piece();
    } else {
      return false;
    }
    return true;
  }
  return false;
}

bool learn_frame(void) {
  if (ui.screen == LG_SCREEN_LESSON) return lesson_frame();
  if (ui.screen == LG_SCREEN_COORDS) return coords_frame();
  return false;
}

bool learn_moves(void) {
  if (ui.screen == LG_SCREEN_LESSON) return le.phase == PLAYING;
  if (ui.screen == LG_SCREEN_COORDS) return false;
  if (ui.screen == LG_SCREEN_GAME && le.touring) return false;
  if (ui.screen == LG_SCREEN_GAME && le.practising) return le.result == LG_PRACTICE_PLAYING;
  return true;
}

void learn_moved(void) {
  if (ui.screen == LG_SCREEN_LESSON) {
    lesson_moved();
  } else if (ui.screen == LG_SCREEN_PIECE) {
    /* The piece is alone in moving: the turn comes back to it. */
    move_sound();
    memcpy(&placed, &ui.play->game.position, sizeof placed);
    placed.turn = LG_WHITE;
    lg_play_set(ui.play, &placed);
  }
}

uint8_t learn_action(uint8_t *kind) {
  *kind = PRIMARY;
  if (ui.screen == LG_SCREEN_LESSON) {
    if (le.phase == FINISHED) return T_NEXT;
    if (le.phase == STOPPED) return T_RESTART;
    if (le.phase != PLAYING) return T_COUNT;
    if (lg_lesson_offers_done(&le.exercise) && lg_can_declare_done(&ui.play->game.position)) return T_DONE;
    *kind = METAL;
    return le.hint ? T_RESTART : T_HINT;
  }
  if (ui.screen == LG_SCREEN_PIECE) {
    *kind = METAL;
    return T_RESTART;
  }
  if (ui.screen == LG_SCREEN_GAME && le.practising && le.result != LG_PRACTICE_PLAYING) return le.result == LG_PRACTICE_WON ? T_NEXT : T_RESTART;
  return T_COUNT;
}

bool learn_act(void) {
  uint8_t kind;
  uint8_t action = learn_action(&kind);
  if (ui.screen == LG_SCREEN_LESSON) {
    if (action == T_NEXT) next_exercise();
    else if (action == T_RESTART) open_exercise(le.index);
    else if (action == T_HINT) le.hint = true;
    else if (action == T_DONE && lg_play_declare_done(ui.play)) lesson_moved();
    return true;
  }
  if (ui.screen == LG_SCREEN_PIECE) {
    set_piece();
    return true;
  }
  if (ui.screen == LG_SCREEN_COORDS) return true;
  if (ui.screen != LG_SCREEN_GAME || !(le.practising || le.touring)) return false;
  if (action == T_RESTART) {
    open_practice(le.practice_index);
  } else if (action == T_NEXT) {
    if (le.practice_index + 1 < lg_learn_practices()) open_practice((uint8_t)(le.practice_index + 1));
    else open_list(LIST_PRACTICE, le.practice_index);
  }
  return true;
}

bool learn_menu(void) {
  bool ours = learn_board() || (ui.screen == LG_SCREEN_GAME && (le.practising || le.touring));
  if (!ours) return false;
  ui.menu_count = 0;
  if (le.touring && ui.screen == LG_SCREEN_GAME) return true;
  ui.menu[ui.menu_count++] = T_RESUME;
  if (ui.screen == LG_SCREEN_LESSON) {
    ui.menu[ui.menu_count++] = T_START_OVER;
    if (le.index > lg_learn_stage_first(stage_of(le.index))) ui.menu[ui.menu_count++] = T_PREVIOUS_EXERCISE;
    if (!last_of_stage()) ui.menu[ui.menu_count++] = T_NEXT_EXERCISE;
    ui.menu[ui.menu_count++] = T_ALL_STAGES;
  } else if (ui.screen == LG_SCREEN_GAME) {
    ui.menu[ui.menu_count++] = T_START_OVER;
    ui.menu[ui.menu_count++] = T_ALL_POSITIONS;
  } else {
    ui.menu[ui.menu_count++] = T_LEAVE;
  }
  ui.overlay = OVER_LEARN;
  ui.item = 0;
  return true;
}

void learn_choose(uint8_t chosen) {
  if (chosen == T_START_OVER) {
    if (ui.screen == LG_SCREEN_LESSON) open_exercise(le.index);
    else open_practice(le.practice_index);
  } else if (chosen == T_PREVIOUS_EXERCISE) {
    open_exercise((uint8_t)(le.index - 1));
  } else if (chosen == T_NEXT_EXERCISE) {
    open_exercise((uint8_t)(le.index + 1));
  } else if (chosen == T_ALL_STAGES) {
    open_list(LIST_STAGES, stage_of(le.index));
  } else if (chosen == T_ALL_POSITIONS) {
    open_list(LIST_PRACTICE, le.practice_index);
  } else if (chosen == T_LEAVE) {
    open_hub(ui.screen == LG_SCREEN_PIECE ? ITEM_PIECES : ITEM_COORDS);
  }
}

/* For the tests */

const lg_exercise *lg_ui_exercise(void) { return &le.exercise; }
const lg_lesson *lg_ui_lesson(void) { return &le.lesson; }
uint8_t lg_ui_practice(void) { return le.practising ? le.result : 0xFF; }
uint8_t lg_ui_coords(uint16_t *score) {
  *score = le.score;
  return le.running ? le.target : LG_NO_SQUARE;
}

void lg_ui_where_learn(uint8_t item, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  item_box(item, x, y, &width, &height);
  *x = (int16_t)(*x + width / 2);
  *y = (int16_t)(*y + height / 2);
}

void lg_ui_where_row(uint8_t row, int16_t *x, int16_t *y) {
  int16_t width;
  int16_t height;
  row_box(row, x, y, &width, &height);
  *x = (int16_t)(*x + width / 2);
  *y = (int16_t)(*y + height / 2);
}

bool learn_fits(void) {
  static const uint8_t titles[ITEMS] = {T_LESSONS, T_PRACTICE, T_RULES, T_PIECE_MOVES, T_COORDS, T_TOUR};
  static const uint8_t abouts[] = {T_RULES_ABOUT, T_PIECE_MOVES_ABOUT, T_TOUR_ABOUT};
  static const uint8_t in_menu[] = {T_START_OVER, T_PREVIOUS_EXERCISE, T_NEXT_EXERCISE, T_ALL_STAGES, T_ALL_POSITIONS, T_LEAVE};
  static const char *const says[] = {"lessons.done", "lessons.stuck", "lessons.trapMissed", "lessons.mateDefends", "lessons.mateWrong", "lessons.mateNotCheck"};
  lg_exercise exercise;
  lg_practice practice;
  char line[96];
  uint16_t said_lines[6];
  uint16_t lines;
  uint16_t under;
  uint16_t most;
  uint8_t said_at;
  uint8_t i;
  bool fit = true;
  for (i = 0; i < ITEMS; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(titles[i])) <= 104;
  for (i = 0; i < sizeof abouts; i++) fit = fit && draw_text_lines(0, &LG_FONT_TEXT, t(abouts[i]), 0, 0, 106, 0, 0, 0) <= 2;
  for (i = 0; i < sizeof in_menu; i++) fit = fit && lg_text_width(&LG_FONT_BOLD, t(in_menu[i])) <= MENU_WIDTH - 24;
  fit = fit && lg_text_width(&LG_FONT_BOLD, t(T_HINT)) <= BUTTON_WIDTH - 2 && lg_text_width(&LG_FONT_BOLD, t(T_RESTART)) <= BUTTON_WIDTH - 2;
  fit = fit && draw_text_lines(0, &LG_FONT_TEXT, t(T_OTHER_PIECES), 0, 0, 58, 0, 0, 0) <= 2 && lg_text_width(&LG_FONT_TEXT, t(T_TIER)) <= 56;
  fit = fit && lg_text_width(&LG_FONT_TEXT, t(T_COLUMN)) <= 28 && lg_text_width(&LG_FONT_TEXT, t(T_ROW)) <= 28;
  fit = fit && lg_text_width(&LG_FONT_TEXT, site("coordinates.find")) <= 150 && lg_text_width(&LG_FONT_TEXT, site("coordinates.name")) <= 150;
  for (i = 0; i <= TOUR_STEPS; i++) fit = fit && draw_text_lines(0, &LG_FONT_TEXT, t((uint8_t)(T_TOUR_STEP + i)), 0, 0, 200, 0, 0, 0) <= 8;
  fit = fit && lg_text_width(&LG_FONT_TEXT, t(T_TOUR_HOW)) <= 200;
  /* What the site says of each of its own things has to be there and to fit where it goes. */
  for (i = 0; i < sizeof says / sizeof says[0]; i++) {
    said_lines[i] = draw_text_lines(0, &LG_FONT_TEXT, site(says[i]), 0, 0, LESSON_WIDTH, 0, 0, 0);
    fit = fit && said_lines[i] > 0;
  }
  for (i = 0; i < lg_learn_exercises(); i++) {
    if (!lg_learn_exercise(i, &exercise)) return false;
    lines = draw_text_lines(0, &LG_FONT_TEXT, site_of("lessons.exercises.", exercise.id, exercise.id_length, ".instruction"), 0, 0, LESSON_WIDTH, 0, 0, 0);
    under = draw_text_lines(0, &LG_FONT_TEXT, site_of("lessons.exercises.", exercise.id, exercise.id_length, ".hint"), 0, 0, LESSON_WIDTH, 0, 0, 0);
    /* Under an instruction goes its hint, or what is said of a move: of a mate in a mate, of a trap in a trap. */
    most = said_lines[0];
    for (said_at = 1; said_at < sizeof says / sizeof says[0]; said_at++) {
      if ((said_at >= 3) != (exercise.goal == LG_GOAL_MATE) || (said_at == 2 && exercise.goal != LG_GOAL_TRAP)) continue;
      if (said_lines[said_at] > most) most = said_lines[said_at];
    }
    fit = fit && lines > 0 && under > 0 && lines + (under > most ? under : most) <= LESSON_LINES;
    fit = fit && lg_text_width(&LG_FONT_BOLD, site_of("lessons.stages.", exercise.stage, exercise.stage_length, ".title")) <= 168;
    fit = fit && draw_text_lines(0, &LG_FONT_TEXT, site_of("lessons.stages.", exercise.stage, exercise.stage_length, ".intro"), 0, 0, 238, 0, 0, 0) <= 7;
  }
  for (i = 0; i < lg_learn_practices(); i++) {
    if (!lg_learn_practice(i, &practice)) return false;
    lines = draw_text_lines(0, &LG_FONT_BOLD, site_of("practice.positions.", practice.id, practice.id_length, ""), 0, 0, 210, 0, 0, 0);
    fit = fit && lines > 0 && lines <= 2;
    fit = fit && draw_text_lines(0, &LG_FONT_TEXT, site_of("practice.sections.", practice.section, practice.section_length, ".intro"), 0, 0, 238, 0, 0, 0) <= 4;
    write_goal(line, &practice);
    fit = fit && lg_text_width(&LG_FONT_BOLD, line) <= 226;
  }
  for (i = 0; i < PARTS; i++) fit = fit && lg_text_width(&LG_FONT_HEAD, site(PART_TITLES[i])) <= 238 && lg_text_width(&LG_FONT_HEAD, site(PART_TITLES[i])) > 0 && part_pages(i) <= 9;
  for (i = 0; i < LG_ROLES; i++) {
    lines = draw_text_lines(0, &LG_FONT_TEXT, site_of("learn.notes.", ROLE_KEYS[i], (uint8_t)strlen(ROLE_KEYS[i]), ""), 0, 0, 238, 0, 0, 0);
    fit = fit && lines > 0 && lines <= 4;
  }
  fit = fit && draw_text_lines(0, &LG_FONT_TEXT, site("practice.failed"), 0, 0, 236, 0, 0, 0) <= 2 && draw_text_lines(0, &LG_FONT_TEXT, site("coordinates.intro"), 0, 0, 238, 0, 0, 0) <= 4;
  fit = fit && draw_text_lines(0, &LG_FONT_TEXT, site("coordinates.findHelp"), 0, 0, 238, 0, 0, 0) <= 2 && draw_text_lines(0, &LG_FONT_TEXT, site("coordinates.nameHelp"), 0, 0, 238, 0, 0, 0) <= 2;
  fit = fit && lg_text_width(&LG_FONT_TEXT, site("lessons.mateStars")) <= 244 && lg_text_width(&LG_FONT_HEAD, site("learn.title")) <= 220;
  lines = draw_text_lines(0, &LG_FONT_TEXT, site("lessons.intro"), 0, 0, 220, 0, 0, 0);
  fit = fit && lines > 0 && lines <= 5;
  return fit;
}
