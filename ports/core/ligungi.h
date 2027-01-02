/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

/*
 * The rules of Gungi for the ports, following docs/rules.md like the site's engine (packages/@ligungi/engine), and
 * checked against it with the vectors of ports/conformance.
 *
 * Written for the weakest machine a port targets, an 8-bit console with a few kilobytes of memory: C99 with no
 * recursion, no dynamic memory, no floating point, nothing wider than 32 bits, and structures passed by pointer only.
 */
#ifndef LIGUNGI_H
#define LIGUNGI_H

#include <stdbool.h>
#include <stdint.h>

#define LG_BOARD_SIZE 9
#define LG_SQUARES 81
#define LG_MAX_HEIGHT 3
#define LG_ROLES 14
#define LG_NO_SQUARE 0xFF

enum { LG_WHITE, LG_BLACK };

enum {
  LG_MARSHAL,
  LG_GENERAL,
  LG_LIEUTENANT,
  LG_MAJOR,
  LG_SAMURAI,
  LG_LANCER,
  LG_RIDER,
  LG_SPY,
  LG_FORTRESS,
  LG_SOLDIER,
  LG_CANNON,
  LG_ARCHER,
  LG_MUSKETEER,
  LG_TACTICIAN
};

enum { LG_INTRO, LG_BEGINNER, LG_INTERMEDIATE, LG_ADVANCED };
enum { LG_DRAFT, LG_PLAY };

/* Who moves first once a draft is over. The rulebook's is LG_AFTER_FIRST; the others are options of casual games. */
enum { LG_AFTER_FIRST, LG_AFTER_SECOND, LG_AFTER_FINISHED_FIRST, LG_AFTER_FINISHED_LAST };

/* Rule options of casual games, none of them in the rulebook (lg_position.options). */
#define LG_FREE_DRAFT 0x01
#define LG_FULL_DRAFT 0x02
#define LG_DONE_WITH_LAST 0x04
#define LG_PARTIAL_BETRAYAL 0x08

/* A piece is one byte: 0 for none, otherwise its role plus one, with the color in bit 4. */
#define LG_NO_PIECE 0
#define LG_PIECE(role, color) ((uint8_t)(((role) + 1) | ((color) << 4)))
#define LG_ROLE_OF(piece) ((uint8_t)(((piece) & 0x0F) - 1))
#define LG_COLOR_OF(piece) ((uint8_t)((piece) >> 4))

/* Squares are 0 to 80, rank * 9 + file: file 0 is White's left, rank 0 is White's back rank. */
#define LG_SQUARE(file, rank) ((uint8_t)((rank) * LG_BOARD_SIZE + (file)))

/* The file and the rank of a square, as tables: an 8-bit processor has to divide by 9 in software. */
extern const uint8_t lg_file_of[LG_SQUARES];
extern const uint8_t lg_rank_of[LG_SQUARES];

typedef struct {
  /* Towers from bottom to top; the levels above a tower's height hold LG_NO_PIECE. */
  uint8_t board[LG_SQUARES][LG_MAX_HEIGHT];
  uint8_t height[LG_SQUARES];
  uint8_t hands[2][LG_ROLES];
  /*
   * Where each color's Marshal stands as the top of a tower, or LG_NO_SQUARE: kept by lg_setup, lg_parse_fen and
   * lg_apply, so that asking does not mean looking at the whole board. Code that edits `board` by hand calls
   * lg_find_marshals after it.
   */
  uint8_t marshal[2];
  uint8_t mode;
  uint8_t phase;
  uint8_t turn;
  /* Who places first in the draft and, in the rulebook, moves first in play. */
  uint8_t first;
  uint8_t options;
  uint8_t after;
  /* Who declared done in the draft: bit 0 White, bit 1 Black. Both are set in the play phase. */
  uint8_t done;
} lg_position;

enum { LG_MOVE, LG_DROP, LG_DONE };
enum { LG_ACT_MOVE, LG_ACT_STACK, LG_ACT_CAPTURE };

/*
 * `from` is the square a piece leaves, or the role of a piece placed from the hand. `detail` packs what else the move
 * says: the action in bits 0 and 1, the levels a Tactician's betrayal swaps in bits 2 to 4 (bit 2 is the bottom of the
 * tower it lands on), and bit 5 for a placement that declares done with it.
 */
typedef struct {
  uint8_t kind;
  uint8_t from;
  uint8_t to;
  uint8_t detail;
} lg_move;

#define LG_ACTION_OF(move) ((uint8_t)((move)->detail & 0x03))
#define LG_BETRAYS_OF(move) ((uint8_t)(((move)->detail >> 2) & 0x07))
#define LG_WITH_DONE(move) ((bool)(((move)->detail >> 5) & 0x01))
#define LG_DETAIL(action, betrays, with_done) ((uint8_t)((action) | ((betrays) << 2) | ((with_done) ? 0x20 : 0)))

/* The position a game starts from. Options that a mode does not have are dropped, as the site does. */
void lg_setup(lg_position *position, uint8_t mode, uint8_t first, uint8_t options, uint8_t after);

/*
 * Legal moves. Each one writes at most `capacity` moves and returns how many there are, which can be more.
 * lg_moves_from and lg_drops are the same list in parts, for a machine without room for all of it at once: the moves of
 * the piece on a square, and the placements of one role from the hand.
 */
uint16_t lg_moves(const lg_position *position, lg_move *out, uint16_t capacity);
uint16_t lg_moves_from(const lg_position *position, uint8_t from, lg_move *out, uint16_t capacity);
uint16_t lg_drops(const lg_position *position, uint8_t role, lg_move *out, uint16_t capacity);
bool lg_can_declare_done(const lg_position *position);
bool lg_has_move(const lg_position *position);
bool lg_is_legal(const lg_position *position, const lg_move *move);

/* Applies a move without checking it: ask lg_is_legal first, or play through lg_game_play. */
void lg_apply(lg_position *position, const lg_move *move);

/* Looks for the Marshals again, after the board was changed by anything but lg_apply. */
void lg_find_marshals(lg_position *position);

/*
 * For a search that looks many moves ahead (ligungi_search.c). The squares the top piece of `from` reaches, whatever
 * stands there: at most LG_REACH_MAX, and how many. The moves of a tower and the placements of a role as lg_moves_from
 * and lg_drops list them, but without asking whether each leaves the mover's own Marshal to be captured, which costs a
 * copy of the position a move: the search finds that out from the reply that captures it. They come in the order the
 * site's own search meets them, which is each role's own order of its ways of moving and not that of lg_moves_from.
 * And the number a repetition is told by: the board, the hands and the side to move.
 */
#define LG_REACH_MAX 32
uint8_t lg_reach(const lg_position *position, uint8_t from, uint8_t *out);
uint16_t lg_loose_moves_from(const lg_position *position, uint8_t from, lg_move *out, uint16_t capacity);
uint16_t lg_loose_drops(const lg_position *position, uint8_t role, lg_move *out, uint16_t capacity);
uint32_t lg_position_key(const lg_position *position);

#ifdef LG_TEST
bool lg_test_reach_agrees(const lg_position *position);
bool lg_test_attack_agrees(const lg_position *position);
#endif

/* Whether the color's Marshal could be captured if its opponent were to move now. */
bool lg_marshal_attacked(const lg_position *position, uint8_t color);

/* How many positions a game remembers to tell a repetition, counted since the last capture or placement. */
#ifndef LG_HISTORY
#define LG_HISTORY 256
#endif

enum { LG_ONGOING, LG_MATE, LG_CAPTURE, LG_REPETITION, LG_INSUFFICIENT };

typedef struct {
  lg_position position;
  uint32_t seen[LG_HISTORY];
  uint16_t seen_count;
  uint8_t outcome;
  /* The winner of LG_MATE or LG_CAPTURE; the other outcomes are draws. */
  uint8_t winner;
} lg_game;

void lg_game_start(lg_game *game, const lg_position *start);
/* Plays a move if the game is not over and the move is legal, and says whether it did. */
bool lg_game_play(lg_game *game, const lg_move *move);

/* Text, for the ports that read or show positions and moves: define LG_NO_TEXT to leave it out. */
#ifndef LG_NO_TEXT

#define LG_FEN_MAX 560
#define LG_MOVE_TEXT_MAX 12
#define LG_RULEBOOK_TEXT_MAX 32

bool lg_parse_fen(lg_position *position, const char *fen);
void lg_write_fen(const lg_position *position, char *out);

/* Machine notation, as the site sends moves: `e3e4`, `e3e4=`, `e3e4x`, `Y*e3`, `e3e4=^12`, `P*e1!`, `done`. */
bool lg_parse_move(lg_move *move, const char *text);
void lg_write_move(const lg_move *move, char *out);

/* Rulebook notation in UTF-8, `4-7-2 侍`, of a legal move, from the position before it. */
void lg_write_rulebook(const lg_position *position, const lg_move *move, char *out);

#endif

/*
 * The parts of a move in rulebook notation, for a port that draws it its own way. `level` is 0 for a declared done,
 * which has no square.
 */
typedef struct {
  uint8_t column;
  uint8_t row;
  uint8_t level;
  uint8_t role;
  bool drop;
  bool capture;
  bool betray;
  bool with_done;
} lg_rulebook;

void lg_rulebook_parts(const lg_position *position, const lg_move *move, lg_rulebook *out);

#endif
