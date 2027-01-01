/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks a game as a player handles it (ligungi_play.h):
 *
 *   play <vectors folder> [set ...]
 *
 * Every game of the vectors is played again by picking, as a player would: the tower or the piece in hand, then the
 * square, then one of the moves offered when several go there. Along the way the marks must be the squares the legal
 * moves go to, and taking every move back must lead to the start by the same positions. Then the computer plays both
 * a person and itself.
 */
#include "../ligungi_ai.h"
#include "../ligungi_play.h"

#include <stdio.h>
#include <string.h>

#define LINE_LENGTH 16384
#define MOVES_MAX 1024
#define PLIES_MAX 600

static char line[LINE_LENGTH];
static char fens[PLIES_MAX][LG_FEN_MAX];
static lg_play play;
static lg_play other;
static uint8_t saved[LG_PLAY_SAVED_MAX];
static unsigned long saved_games;
static unsigned long failures;

static void fail(const char *what, const char *where) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s\n  %s\n", what, where);
}

static bool same_move(const lg_move *a, const lg_move *b) {
  return a->kind == b->kind && a->from == b->from && a->to == b->to && a->detail == b->detail;
}

/* Whether a game starts as lg_setup has it, which is what can be written as bytes. */
static bool fits_setup(const lg_position *start) {
  lg_position setup;
  if (start->mode > LG_ADVANCED) return false;
  lg_setup(&setup, start->mode, start->first, start->options, start->after);
  return memcmp(&setup, start, sizeof setup) == 0;
}

/* With each tower and each role in hand picked in turn, the marks must be where the legal moves of that pick go. */
static void check_marks(const char *where) {
  static lg_move moves[MOVES_MAX];
  static uint8_t expected[LG_SQUARES];
  uint16_t count = lg_moves(&play.game.position, moves, MOVES_MAX);
  uint16_t i;
  uint8_t source;
  uint8_t square;
  bool from_hand;
  for (source = 0; source < LG_SQUARES + LG_ROLES; source++) {
    from_hand = source >= LG_SQUARES;
    memset(expected, 0, sizeof expected);
    for (i = 0; i < count && i < MOVES_MAX; i++) {
      if (moves[i].kind == (from_hand ? LG_DROP : LG_MOVE) && moves[i].from == (from_hand ? source - LG_SQUARES : source)) expected[moves[i].to] = 1;
    }
    lg_play_unpick(&play);
    if (from_hand) lg_play_pick_hand(&play, (uint8_t)(source - LG_SQUARES));
    else lg_play_pick_square(&play, source);
    for (square = 0; square < LG_SQUARES; square++) {
      if ((play.marks[square] != 0) != (expected[square] != 0)) {
        fail("a pick marks other squares than its legal moves go to", where);
        lg_play_unpick(&play);
        return;
      }
    }
  }
  lg_play_unpick(&play);
}

/*
 * Plays a move by picking, and says whether it was played as asked: at once when it is the only move from the pick to
 * the square, and otherwise after a choice among exactly the moves that go there.
 */
static bool pick_move(const lg_move *move) {
  static lg_move moves[MOVES_MAX];
  uint16_t count;
  uint16_t i;
  uint8_t alike = 0;
  uint8_t result;
  if (move->kind == LG_DONE) return lg_play_declare_done(&play);
  count = lg_moves(&play.game.position, moves, MOVES_MAX);
  for (i = 0; i < count && i < MOVES_MAX; i++) {
    if (moves[i].kind == move->kind && moves[i].from == move->from && moves[i].to == move->to) alike++;
  }
  result = move->kind == LG_DROP ? lg_play_pick_hand(&play, move->from) : lg_play_pick_square(&play, move->from);
  if (result != LG_PLAY_PICKED) return false;
  result = lg_play_pick_square(&play, move->to);
  if (alike == 1) return result == LG_PLAY_MOVED && same_move(&play.last, move);
  if (result != LG_PLAY_CHOICE || play.choice_count != alike || play.target != move->to) return false;
  for (i = 0; i < play.choice_count; i++) {
    if (play.choices[i].kind != move->kind || play.choices[i].from != move->from || play.choices[i].to != move->to) return false;
  }
  for (i = 0; i < play.choice_count; i++) {
    if (same_move(&play.choices[i], move)) return lg_play_choose(&play, (uint8_t)i) && same_move(&play.last, move);
  }
  return false;
}

/*
 * The game just played, written as bytes and read back: it is the same game, and bytes that were cut short or changed
 * are refused or give a game the rules allow, never anything else.
 */
static void check_saved(const char *where, const char *end) {
  char written[LG_FEN_MAX];
  uint16_t size = lg_play_save(&play, saved);
  uint16_t at;
  uint8_t kept;
  if (!size) {
    if (!play.record_lost && fits_setup(&play.start)) fail("a game from a set start is not written as bytes", where);
    return;
  }
  saved_games++;
  if (size > LG_PLAY_SAVED_MAX || !lg_play_load(&other, saved, size)) {
    fail("a game written as bytes is not read back", where);
    return;
  }
  lg_write_fen(&other.game.position, written);
  if (strcmp(written, end) != 0 || other.recorded != play.recorded || other.game.outcome != play.game.outcome || other.game.winner != play.game.winner) {
    fail("a game read back from bytes is another game", where);
  }
  if (other.moved != play.moved || (play.moved && (!same_move(&other.last, &play.last) || other.last_color != play.last_color))) {
    fail("a game read back from bytes has another last move", where);
  }
  if (lg_play_can_take_back(&other) != lg_play_can_take_back(&play)) fail("a game read back from bytes is taken back otherwise", where);
  if (size > 9 && lg_play_load(&other, saved, (uint16_t)(size - 1))) fail("a game cut short is read", where);
  /* Every byte of one game in sixteen, changed: the rules decide, and the sanitizers watch. */
  if (saved_games % 16 != 1) return;
  for (at = 0; at < size; at++) {
    kept = saved[at];
    saved[at] = (uint8_t)(kept ^ (1 << (at % 8)));
    if (lg_play_load(&other, saved, size) && other.recorded != play.recorded) fail("changed bytes give a game of another length", where);
    saved[at] = (uint8_t)(kept + 97);
    lg_play_load(&other, saved, size);
    saved[at] = kept;
  }
}

static void check_game(char **columns) {
  lg_position start;
  lg_move move;
  char written[LG_FEN_MAX];
  char *text = columns[1];
  char *next;
  unsigned plies = 0;
  bool whole = true;

  if (!lg_parse_fen(&start, columns[0])) {
    fail("the start of a game is not read", columns[0]);
    return;
  }
  lg_play_start(&play, &start, 0, 0);
  lg_write_fen(&play.game.position, fens[0]);
  while (*text) {
    next = strchr(text, ' ');
    if (next) *next = 0;
    if (plies % 8 == 0) check_marks(columns[0]);
    if (!lg_parse_move(&move, text) || !pick_move(&move)) {
      fail("a move of a game cannot be played by picking", text);
      return;
    }
    plies++;
    if (plies < PLIES_MAX) lg_write_fen(&play.game.position, fens[plies]);
    else whole = false;
    if (!next) break;
    text = next + 1;
  }
  lg_write_fen(&play.game.position, written);
  if (strcmp(written, columns[3]) != 0) fail("a game played by picking ends elsewhere", columns[3]);
  if (play.recorded != plies && plies <= LG_PLAY_RECORD) fail("the record has another count of moves than the game", columns[0]);
  check_saved(columns[0], written);

  while (whole && plies && lg_play_can_take_back(&play)) {
    if (!lg_play_take_back(&play)) {
      fail("a move that can be taken back is not", columns[0]);
      return;
    }
    plies--;
    lg_write_fen(&play.game.position, written);
    if (strcmp(written, fens[plies]) != 0 || play.recorded != plies || play.moved != (plies != 0)) {
      fail("taking a move back leads elsewhere", fens[plies]);
      return;
    }
  }
  if (whole && plies && !play.record_lost) fail("a game cannot be taken back to its start", columns[0]);
}

static void check_vectors(const char *folder, const char *set) {
  static char path[1024];
  char *columns[4];
  char *tab;
  FILE *file;
  unsigned long rows = 0;
  size_t size;
  int i;

  snprintf(path, sizeof path, "%s/%s/games.tsv", folder, set);
  file = fopen(path, "r");
  if (!file) {
    fail("cannot open", path);
    return;
  }
  while (fgets(line, sizeof line, file)) {
    size = strlen(line);
    if (size && line[size - 1] == '\n') line[--size] = 0;
    if (!size || line[0] == '#') continue;
    columns[0] = line;
    for (i = 1; i < 4; i++) {
      tab = strchr(columns[i - 1], '\t');
      if (!tab) break;
      *tab = 0;
      columns[i] = tab + 1;
    }
    if (i < 4) continue;
    check_game(columns);
    rows++;
  }
  fclose(file);
  printf("%s: %lu games played by picking and taken back, %lu so far written as bytes and read back\n", set, rows, saved_games);
}

/* A person against the computer: the person's moves here are the computer's own at level 1, played by picking. */
static void check_against_computer(uint8_t mode, uint8_t person) {
  static const char *const modes[] = {"intro", "beginner", "intermediate", "advanced"};
  lg_position start;
  lg_move move;
  char written[LG_FEN_MAX];
  unsigned plies = 0;
  unsigned taken = 0;
  uint16_t before;

  lg_setup(&start, mode, LG_WHITE, 0, LG_AFTER_FIRST);
  lg_play_start(&play, &start, person == LG_WHITE ? 0 : 2, person == LG_WHITE ? 2 : 0);
  while (play.game.outcome == LG_ONGOING && plies < 200) {
    if (lg_play_computer_to_move(&play)) {
      if (lg_play_person_to_move(&play) || !lg_play_computer_move(&play)) {
        fail("the computer does not move on its turn", modes[mode]);
        return;
      }
    } else {
      if (lg_play_computer_move(&play)) {
        fail("the computer moves on the person's turn", modes[mode]);
        return;
      }
      /* Now and then the person takes back, which undoes the computer's answer too: it must be their turn again. */
      if (plies % 7 == 3 && lg_play_can_take_back(&play)) {
        before = play.recorded;
        if (!lg_play_take_back(&play) || play.recorded >= before || (play.recorded && !lg_play_person_to_move(&play))) {
          fail("taking back against the computer does not return to the person's turn", modes[mode]);
          return;
        }
        taken++;
        if (!lg_play_person_to_move(&play)) continue;
      }
      if (!lg_ai_choose(&play.game.position, 1, &move) || !pick_move(&move)) {
        fail("a person's move against the computer cannot be played by picking", modes[mode]);
        return;
      }
    }
    plies++;
  }
  lg_write_fen(&play.game.position, written);
  check_saved(modes[mode], written);
  if (other.computer[person] || other.computer[person == LG_WHITE ? LG_BLACK : LG_WHITE] != 2) fail("a game read back from bytes has the computer elsewhere", modes[mode]);
  printf("%s, a person as %s against the computer: %u turns, %u taken back\n", modes[mode], person == LG_WHITE ? "White" : "Black", plies, taken);
}

int main(int argc, char **argv) {
  static const char *const all[] = {"rulebook", "options"};
  const char *const *sets = all;
  int count = 2;
  int i;
  if (argc < 2) {
    fprintf(stderr, "usage: %s <vectors folder> [set ...]\n", argv[0]);
    return 2;
  }
  if (argc > 2) {
    sets = (const char *const *)(argv + 2);
    count = argc - 2;
  }
  lg_ai_seed(0x2B1D);
  for (i = 0; i < count; i++) check_vectors(argv[1], sets[i]);
  check_against_computer(LG_INTRO, LG_WHITE);
  check_against_computer(LG_BEGINNER, LG_BLACK);
  check_against_computer(LG_ADVANCED, LG_WHITE);
  check_against_computer(LG_INTERMEDIATE, LG_BLACK);
  if (!saved_games) fail("no game of the vectors was written as bytes", argv[1]);
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  return failures ? 1 : 0;
}
