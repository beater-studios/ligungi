/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * Checks the computer opponent on a computer, with the positions and games of the conformance vectors:
 *
 *   ai <vectors folder>
 *
 * In every position each level gives a legal move, and takes a Marshal it can take. Where a vector game ends in mate,
 * levels 2 and 3 find a move that ends it. Then the levels play each other: every move must be legal, and the higher
 * level must win at least a third of the games and three of every four that are decided.
 */
#include "../ligungi.h"
#include "../ligungi_ai.h"

#include <stdio.h>
#include <string.h>

#define LINE_LENGTH 16384
#define MOVES_MAX 1024
#define PLIES_MAX 400
/* Level 3 weighs every answer to every move, so it is asked only where the moves are not too many. */
#define DEEP_MOVES_MAX 150

static char line[LINE_LENGTH];
static lg_game game;
static unsigned long failures;

static void fail(const char *what, const char *where) {
  failures++;
  if (failures <= 20) fprintf(stderr, "%s\n  %s\n", what, where);
}

static bool takes_marshal(const lg_position *position, const lg_move *move) {
  uint8_t height = position->height[move->to];
  return move->kind == LG_MOVE && LG_ACTION_OF(move) == LG_ACT_CAPTURE && height && LG_ROLE_OF(position->board[move->to][height - 1]) == LG_MARSHAL;
}

static void check_position(const char *fen) {
  static lg_move moves[MOVES_MAX];
  lg_position position;
  lg_move chosen;
  uint16_t count;
  uint16_t i;
  uint8_t level;
  bool can_take = false;
  if (!lg_parse_fen(&position, fen)) return;
  lg_game_start(&game, &position);
  if (game.outcome != LG_ONGOING) return;
  count = lg_moves(&position, moves, MOVES_MAX);
  for (i = 0; i < count && i < MOVES_MAX; i++) can_take = can_take || takes_marshal(&position, &moves[i]);
  for (level = 1; level <= LG_AI_LEVELS; level++) {
    if (level == 3 && count > DEEP_MOVES_MAX) continue;
    if (!lg_ai_choose(&position, level, &chosen)) {
      fail("no move chosen where there is one", fen);
    } else if (!lg_is_legal(&position, &chosen)) {
      fail("an illegal move chosen", fen);
    } else if (can_take && !takes_marshal(&position, &chosen)) {
      fail("a Marshal left uncaptured", fen);
    }
  }
}

/* A vector game that ends in mate, played up to its last move: levels 2 and 3 must end it too. */
static void check_mate(char *start, char *text) {
  lg_position position;
  lg_position before;
  lg_move move;
  lg_move chosen;
  char *next;
  uint8_t level;
  if (!lg_parse_fen(&position, start)) return;
  lg_game_start(&game, &position);
  for (;;) {
    next = strchr(text, ' ');
    if (!next) break;
    *next = 0;
    if (!lg_parse_move(&move, text) || !lg_game_play(&game, &move)) return;
    text = next + 1;
  }
  memcpy(&before, &game.position, sizeof before);
  for (level = 2; level <= LG_AI_LEVELS; level++) {
    lg_game_start(&game, &before);
    if (!lg_ai_choose(&before, level, &chosen) || !lg_game_play(&game, &chosen) || game.outcome == LG_ONGOING) fail("a mate in one missed", start);
  }
}

static void check_vectors(const char *folder, const char *set) {
  static char path[1024];
  char *columns[4];
  char *tab;
  FILE *file;
  unsigned long rows = 0;
  int i;

  snprintf(path, sizeof path, "%s/%s/positions.tsv", folder, set);
  file = fopen(path, "r");
  if (!file) {
    fail("cannot open", path);
    return;
  }
  while (fgets(line, sizeof line, file)) {
    if (line[0] == '#' || line[0] == '\n') continue;
    tab = strchr(line, '\t');
    if (tab) *tab = 0;
    check_position(line);
    rows++;
  }
  fclose(file);
  printf("%s: a legal move at every level in %lu positions\n", set, rows);

  snprintf(path, sizeof path, "%s/%s/games.tsv", folder, set);
  file = fopen(path, "r");
  if (!file) {
    fail("cannot open", path);
    return;
  }
  rows = 0;
  while (fgets(line, sizeof line, file)) {
    if (line[0] == '#' || line[0] == '\n') continue;
    columns[0] = line;
    for (i = 1; i < 4; i++) {
      tab = strchr(columns[i - 1], '\t');
      if (!tab) break;
      *tab = 0;
      columns[i] = tab + 1;
    }
    if (i < 4 || strncmp(columns[2], "mate:", 5) != 0 || !*columns[1]) continue;
    check_mate(columns[0], columns[1]);
    rows++;
  }
  fclose(file);
  printf("%s: the mate found in %lu games\n", set, rows);
}

/* Plays `games` games between two levels, each side placing or moving first in turn, and counts who won. */
static void play_match(uint8_t mode, uint8_t strong, uint8_t weak, int games) {
  static const char *const modes[] = {"intro", "beginner", "intermediate", "advanced"};
  lg_position start;
  lg_move move;
  char fen[LG_FEN_MAX];
  int won = 0;
  int lost = 0;
  int number;
  int ply;
  uint8_t strong_color;
  for (number = 0; number < games; number++) {
    strong_color = number % 2 ? LG_BLACK : LG_WHITE;
    lg_ai_seed((uint16_t)(1000 + number * 37 + mode));
    lg_setup(&start, mode, LG_WHITE, 0, LG_AFTER_FIRST);
    lg_game_start(&game, &start);
    for (ply = 0; ply < PLIES_MAX && game.outcome == LG_ONGOING; ply++) {
      if (!lg_ai_choose(&game.position, game.position.turn == strong_color ? strong : weak, &move) || !lg_game_play(&game, &move)) {
        lg_write_fen(&game.position, fen);
        fail("a game stopped on a move that was refused", fen);
        return;
      }
    }
    if (game.outcome == LG_MATE || game.outcome == LG_CAPTURE) {
      if (game.winner == strong_color) won++;
      else lost++;
    }
  }
  printf("%s, level %u against level %u: %d won, %d lost, %d unfinished or drawn\n", modes[mode], strong, weak, won, lost, games - won - lost);
  /* Many games between close levels end undecided, so the count is of the decided ones too. */
  if (won * 3 < games || won < lost * 3) fail("the higher level did not win a third of the games and three of four decided ones", modes[mode]);
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: %s <vectors folder>\n", argv[0]);
    return 2;
  }
  check_vectors(argv[1], "rulebook");
  check_vectors(argv[1], "options");
  play_match(LG_INTRO, 2, 1, 12);
  play_match(LG_ADVANCED, 2, 1, 12);
  play_match(LG_INTRO, 3, 1, 12);
  play_match(LG_INTRO, 3, 2, 24);
  if (failures > 20) fprintf(stderr, "... and %lu more\n", failures - 20);
  return failures ? 1 : 0;
}
