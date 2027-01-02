/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi.h"

#include <string.h>

#define OTHER(color) ((uint8_t)((color) ^ 1))
#define DONE_BIT(color) ((uint8_t)(1 << (color)))
#define BOTH_DONE 0x03

#define FILE_OF lg_file_of
#define RANK_OF lg_rank_of

const uint8_t lg_file_of[LG_SQUARES] = {
    0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4,
    5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8};
const uint8_t lg_rank_of[LG_SQUARES] = {
    0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4,
    4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8};

/* How many pieces of each role a player has. */
static const uint8_t ROLE_COUNT[LG_ROLES] = {1, 1, 1, 2, 2, 3, 2, 2, 2, 4, 1, 2, 1, 1};

/* Directions from the mover's point of view, forward first: N, S, E, W, NE, NW, SE, SW. */
#define DIRECTIONS 8
static const int8_t DIRECTION_FILE[DIRECTIONS] = {0, 0, 1, -1, 1, -1, 1, -1};
static const int8_t DIRECTION_RANK[DIRECTIONS] = {1, -1, 0, 0, 1, 1, -1, -1};

/*
 * How far each role slides in each direction on the first tier, one more square per tier above it: 0 for a direction
 * it does not have, ANY for any distance. docs/rules.md section 4.
 */
#define ANY 9
static const uint8_t SLIDE[LG_ROLES][DIRECTIONS] = {
    /* marshal    */ {1, 1, 1, 1, 1, 1, 1, 1},
    /* general    */ {ANY, ANY, ANY, ANY, 1, 1, 1, 1},
    /* lieutenant */ {1, 1, 1, 1, ANY, ANY, ANY, ANY},
    /* major      */ {1, 1, 1, 1, 1, 1, 0, 0},
    /* samurai    */ {1, 1, 0, 0, 1, 1, 0, 0},
    /* lancer     */ {2, 1, 0, 0, 1, 1, 0, 0},
    /* rider      */ {2, 2, 1, 1, 0, 0, 0, 0},
    /* spy        */ {0, 0, 0, 0, 2, 2, 2, 2},
    /* fortress   */ {1, 0, 1, 1, 0, 0, 1, 1},
    /* soldier    */ {1, 1, 0, 0, 0, 0, 0, 0},
    /* cannon     */ {0, 1, 1, 1, 0, 0, 0, 0},
    /* archer     */ {0, 1, 0, 0, 0, 0, 0, 0},
    /* musketeer  */ {0, 0, 0, 0, 0, 0, 1, 1},
    /* tactician  */ {0, 1, 0, 0, 1, 1, 0, 0},
};

/*
 * The pieces that jump straight ahead over towers no taller than themselves: the nearest square they land on, which
 * is also the furthest on the first tier. 0 for the roles that do not jump.
 */
static const uint8_t JUMP[LG_ROLES] = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 2, 2, 0};

/* The most squares one piece reaches: a General or a Lieutenant General on the third tier. */
#define REACH_MAX LG_REACH_MAX

#define ACTION_MOVE 0x01
#define ACTION_STACK 0x02
#define ACTION_CAPTURE 0x04

static uint8_t max_height(const lg_position *position) { return position->mode == LG_ADVANCED ? 3 : 2; }
static bool marshal_stacks(const lg_position *position) { return position->mode >= LG_INTERMEDIATE; }
static bool has_draft(uint8_t mode) { return mode >= LG_INTERMEDIATE; }

static uint8_t top_of(const lg_position *position, uint8_t square) {
  uint8_t height = position->height[square];
  return height ? position->board[square][height - 1] : LG_NO_PIECE;
}

static uint8_t relative_rank(uint8_t square, uint8_t color) {
  return color == LG_WHITE ? RANK_OF[square] : (uint8_t)(LG_BOARD_SIZE - 1 - RANK_OF[square]);
}

static uint8_t hand_size(const uint8_t *hand) {
  uint8_t role;
  uint8_t size = 0;
  for (role = 0; role < LG_ROLES; role++) size = (uint8_t)(size + hand[role]);
  return size;
}

/* The first square with a color's Marshal as the top of a tower, as it always is in a game. */
static uint8_t scan_for_marshal(const lg_position *position, uint8_t color) {
  uint8_t square;
  uint8_t marshal = LG_PIECE(LG_MARSHAL, color);
  for (square = 0; square < LG_SQUARES; square++) {
    if (top_of(position, square) == marshal) return square;
  }
  return LG_NO_SQUARE;
}

void lg_find_marshals(lg_position *position) {
  position->marshal[LG_WHITE] = scan_for_marshal(position, LG_WHITE);
  position->marshal[LG_BLACK] = scan_for_marshal(position, LG_BLACK);
}

#define find_marshal(position, color) ((position)->marshal[color])

/* A top piece that came or went: when it is a Marshal, that color's is looked for again. */
static void marshal_changed(lg_position *position, uint8_t piece) {
  if (piece != LG_NO_PIECE && LG_ROLE_OF(piece) == LG_MARSHAL) position->marshal[LG_COLOR_OF(piece)] = scan_for_marshal(position, LG_COLOR_OF(piece));
}

/*
 * The order a piece's ways of moving are gone through: the eight directions it may slide in, its jump, and the
 * Archer's arrows. The rules list them in the order of the directions. A search that has to look at the moves in the
 * very order the site's does (ligungi_search.c) asks for the site's, which is each role's own (MOVE_RULES of roles.ts).
 */
enum { WAY_JUMP = DIRECTIONS, WAY_VOLLEY, WAY_END };
static const uint8_t PLAIN_WAYS[] = {0, 1, 2, 3, 4, 5, 6, 7, WAY_JUMP, WAY_VOLLEY, WAY_END};
static const uint8_t SITE_WAYS[LG_ROLES][DIRECTIONS + 1] = {
    /* marshal    */ {0, 1, 2, 3, 4, 5, 6, 7, WAY_END},
    /* general    */ {0, 1, 2, 3, 4, 5, 6, 7, WAY_END},
    /* lieutenant */ {4, 5, 6, 7, 0, 1, 2, 3, WAY_END},
    /* major      */ {0, 4, 5, 2, 3, 1, WAY_END},
    /* samurai    */ {0, 4, 5, 1, WAY_END},
    /* lancer     */ {0, 4, 5, 1, WAY_END},
    /* rider      */ {0, 1, 2, 3, WAY_END},
    /* spy        */ {4, 5, 6, 7, WAY_END},
    /* fortress   */ {0, 2, 3, 6, 7, WAY_END},
    /* soldier    */ {0, 1, WAY_END},
    /* cannon     */ {WAY_JUMP, 2, 3, 1, WAY_END},
    /* archer     */ {WAY_JUMP, WAY_VOLLEY, 1, WAY_END},
    /* musketeer  */ {WAY_JUMP, 6, 7, WAY_END},
    /* tactician  */ {4, 5, 1, WAY_END},
};

/* The squares the top piece of `from` reaches, before what it may do there, its ways of moving in the order given. */
static uint8_t reachable_by(const lg_position *position, uint8_t from, uint8_t *out, const uint8_t *ways) {
  uint8_t tier = position->height[from];
  uint8_t piece;
  uint8_t role;
  int8_t sign;
  int8_t file;
  int8_t rank;
  int8_t at_file;
  int8_t at_rank;
  uint8_t count = 0;
  uint8_t direction;
  uint8_t distance;
  uint8_t reach;
  uint8_t square;
  uint8_t k;
  uint8_t i;
  int8_t side;
  bool clear;

  if (!tier) return 0;
  piece = position->board[from][tier - 1];
  role = LG_ROLE_OF(piece);
  sign = LG_COLOR_OF(piece) == LG_WHITE ? 1 : -1;
  file = (int8_t)FILE_OF[from];
  rank = (int8_t)RANK_OF[from];

  for (; *ways != WAY_END; ways++) {
    if (*ways < DIRECTIONS) {
      direction = *ways;
      reach = SLIDE[role][direction];
      if (!reach) continue;
      reach = (uint8_t)(reach == ANY ? LG_BOARD_SIZE - 1 : reach + tier - 1);
      at_file = file;
      at_rank = rank;
      for (distance = 1; distance <= reach; distance++) {
        at_file = (int8_t)(at_file + DIRECTION_FILE[direction] * sign);
        at_rank = (int8_t)(at_rank + DIRECTION_RANK[direction] * sign);
        if (at_file < 0 || at_file >= LG_BOARD_SIZE || at_rank < 0 || at_rank >= LG_BOARD_SIZE) break;
        square = LG_SQUARE(at_file, at_rank);
        out[count++] = square;
        if (position->height[square]) break;
      }
    } else if (*ways == WAY_JUMP) {
      if (!JUMP[role]) continue;
      reach = (uint8_t)(JUMP[role] + tier - 1);
      at_rank = rank;
      for (distance = 1; distance <= reach; distance++) {
        at_rank = (int8_t)(at_rank + sign);
        if (at_rank < 0 || at_rank >= LG_BOARD_SIZE) break;
        square = LG_SQUARE(file, at_rank);
        if (distance >= JUMP[role]) out[count++] = square;
        if (position->height[square] > tier) break;
      }
    } else if (role == LG_ARCHER) {
      /*
       * The Archer's arrows land k files aside and k + 1 ranks ahead, for k up to its tier, when no tower on the way
       * is taller than the Archer. The squares on the way are those the straight line between the two centers crosses.
       */
      for (k = 1; k <= tier; k++) {
        for (side = -1; side <= 1; side = (int8_t)(side + 2)) {
          at_file = (int8_t)(file + side * (int8_t)k * sign);
          at_rank = (int8_t)(rank + ((int8_t)k + 1) * sign);
          if (at_file < 0 || at_file >= LG_BOARD_SIZE || at_rank < 0 || at_rank >= LG_BOARD_SIZE) continue;
          clear = true;
          for (i = 0; i < k && clear; i++) {
            square = LG_SQUARE(file + side * (int8_t)i * sign, rank + ((int8_t)i + 1) * sign);
            if (position->height[square] > tier) clear = false;
            square = LG_SQUARE(file + side * ((int8_t)i + 1) * sign, rank + ((int8_t)i + 1) * sign);
            if (position->height[square] > tier) clear = false;
          }
          if (clear) out[count++] = LG_SQUARE(at_file, at_rank);
        }
      }
    }
  }
  return count;
}

static uint8_t reachable(const lg_position *position, uint8_t from, uint8_t *out) { return reachable_by(position, from, out, PLAIN_WAYS); }

/* What a piece standing on a tower of `tier` pieces may do on `to`, as ACTION_ bits. */
static uint8_t actions_on(const lg_position *position, uint8_t mover, uint8_t tier, uint8_t to) {
  uint8_t height = position->height[to];
  uint8_t top;
  bool can_stack;
  if (!height) return ACTION_MOVE;
  if (height > tier) return 0;
  top = position->board[to][height - 1];
  if (LG_ROLE_OF(top) == LG_MARSHAL) return LG_COLOR_OF(top) == LG_COLOR_OF(mover) ? 0 : ACTION_CAPTURE;
  can_stack = height + 1 <= max_height(position) && (LG_ROLE_OF(mover) != LG_MARSHAL || marshal_stacks(position));
  if (LG_COLOR_OF(top) == LG_COLOR_OF(mover)) return can_stack ? ACTION_STACK : 0;
  return can_stack ? ACTION_CAPTURE | ACTION_STACK : ACTION_CAPTURE;
}

/*
 * Whether the top piece of `from` reaches `target`: the answer of looking for it among `reachable`, found from where
 * the two squares stand to each other, since the Marshal's safety asks it of every enemy piece after every move tried.
 */
static bool reaches(const lg_position *position, uint8_t from, uint8_t target) {
  uint8_t tier = position->height[from];
  uint8_t piece = position->board[from][tier - 1];
  uint8_t role = LG_ROLE_OF(piece);
  int8_t sign = LG_COLOR_OF(piece) == LG_WHITE ? 1 : -1;
  int8_t files = (int8_t)(((int8_t)FILE_OF[target] - (int8_t)FILE_OF[from]) * sign);
  int8_t ranks = (int8_t)(((int8_t)RANK_OF[target] - (int8_t)RANK_OF[from]) * sign);
  uint8_t aside = (uint8_t)(files < 0 ? -files : files);
  uint8_t ahead = (uint8_t)(ranks < 0 ? -ranks : ranks);
  uint8_t distance = aside > ahead ? aside : ahead;
  uint8_t direction;
  uint8_t reach;
  uint8_t square;
  uint8_t i;
  int8_t step;
  int8_t side;

  if (!distance) return false;
  if (!files || !ranks || aside == ahead) {
    if (!files) direction = ranks > 0 ? 0 : 1;
    else if (!ranks) direction = files > 0 ? 2 : 3;
    else direction = (uint8_t)((ranks > 0 ? 4 : 6) + (files > 0 ? 0 : 1));
    step = (int8_t)((DIRECTION_FILE[direction] + DIRECTION_RANK[direction] * LG_BOARD_SIZE) * sign);
    reach = SLIDE[role][direction];
    if (reach && (reach == ANY || distance <= (uint8_t)(reach + tier - 1))) {
      square = from;
      for (i = 1; i < distance; i++) {
        square = (uint8_t)(square + step);
        if (position->height[square]) break;
      }
      if (i >= distance) return true;
    }
    if (direction == 0 && JUMP[role] && distance >= JUMP[role] && distance <= (uint8_t)(JUMP[role] + tier - 1)) {
      square = from;
      for (i = 1; i < distance; i++) {
        square = (uint8_t)(square + step);
        if (position->height[square] > tier) return false;
      }
      return true;
    }
    return false;
  }
  if (role != LG_ARCHER || ranks != (int8_t)(aside + 1) || aside > tier) return false;
  side = (int8_t)(files > 0 ? sign : -sign);
  step = (int8_t)(LG_BOARD_SIZE * sign);
  square = from;
  for (i = 0; i < aside; i++) {
    square = (uint8_t)(square + step);
    if (position->height[square] > tier) return false;
    square = (uint8_t)(square + side);
    if (position->height[square] > tier) return false;
  }
  return true;
}

#ifdef LG_TEST
/* For the tests: whether `reaches` and `reachable` agree on every pair of squares of a position. */
bool lg_test_reach_agrees(const lg_position *position) {
  uint8_t squares[REACH_MAX];
  uint8_t from;
  uint8_t target;
  uint8_t count;
  uint8_t i;
  bool listed;
  for (from = 0; from < LG_SQUARES; from++) {
    if (!position->height[from]) continue;
    count = reachable(position, from, squares);
    for (target = 0; target < LG_SQUARES; target++) {
      listed = false;
      for (i = 0; i < count; i++) listed = listed || squares[i] == target;
      if (listed != reaches(position, from, target)) return false;
    }
  }
  return true;
}
#endif

/* Whether the top piece of `from` is the attacker's and could capture on `target`: only on a tower no taller than its own. */
static bool attacks(const lg_position *position, uint8_t from, uint8_t target, uint8_t attacker) {
  uint8_t height = position->height[from];
  if (!height || height < position->height[target]) return false;
  if (LG_COLOR_OF(position->board[from][height - 1]) != attacker) return false;
  return reaches(position, from, target);
}

/* The furthest a piece jumps: a Cannon on the third tier. */
#define JUMP_MAX 5

/*
 * Whether a piece of the attacker's could capture on `target`. Rather than ask every piece on the board, it looks at
 * the only squares one can come from: the first piece met in each of the eight directions, since a slide stops at any
 * piece; the squares straight behind the target, as the attacker sees the board, for the pieces that jump over
 * others; and the six squares an Archer's arrow comes from.
 */
static bool attacked_by(const lg_position *position, uint8_t target, uint8_t attacker) {
  int8_t sign = attacker == LG_WHITE ? 1 : -1;
  int8_t file = (int8_t)FILE_OF[target];
  int8_t rank = (int8_t)RANK_OF[target];
  int8_t at_file;
  int8_t at_rank;
  int8_t side;
  uint8_t direction;
  uint8_t distance;
  uint8_t square;

  for (direction = 0; direction < DIRECTIONS; direction++) {
    at_file = file;
    at_rank = rank;
    for (;;) {
      at_file = (int8_t)(at_file + DIRECTION_FILE[direction]);
      at_rank = (int8_t)(at_rank + DIRECTION_RANK[direction]);
      if (at_file < 0 || at_file >= LG_BOARD_SIZE || at_rank < 0 || at_rank >= LG_BOARD_SIZE) break;
      square = LG_SQUARE(at_file, at_rank);
      if (!position->height[square]) continue;
      if (attacks(position, square, target, attacker)) return true;
      break;
    }
  }
  at_rank = rank;
  for (distance = 1; distance <= JUMP_MAX; distance++) {
    at_rank = (int8_t)(at_rank - sign);
    if (at_rank < 0 || at_rank >= LG_BOARD_SIZE) break;
    square = LG_SQUARE(file, at_rank);
    if (position->height[square] && JUMP[LG_ROLE_OF(position->board[square][position->height[square] - 1])] && attacks(position, square, target, attacker)) return true;
  }
  for (distance = 1; distance <= LG_MAX_HEIGHT; distance++) {
    at_rank = (int8_t)(rank - ((int8_t)distance + 1) * sign);
    if (at_rank < 0 || at_rank >= LG_BOARD_SIZE) break;
    for (side = -1; side <= 1; side = (int8_t)(side + 2)) {
      at_file = (int8_t)(file + side * (int8_t)distance);
      if (at_file < 0 || at_file >= LG_BOARD_SIZE) continue;
      square = LG_SQUARE(at_file, at_rank);
      if (position->height[square] && LG_ROLE_OF(position->board[square][position->height[square] - 1]) == LG_ARCHER && attacks(position, square, target, attacker)) return true;
    }
  }
  return false;
}

#ifdef LG_TEST
/* For the tests: whether `attacked_by` gives, for every square and both colors, the answer of asking every piece. */
bool lg_test_attack_agrees(const lg_position *position) {
  uint8_t target;
  uint8_t from;
  uint8_t attacker;
  bool found;
  for (target = 0; target < LG_SQUARES; target++) {
    for (attacker = LG_WHITE; attacker <= LG_BLACK; attacker++) {
      found = false;
      for (from = 0; from < LG_SQUARES; from++) found = found || (from != target && attacks(position, from, target, attacker));
      if (found != attacked_by(position, target, attacker)) return false;
    }
  }
  return true;
}
#endif

bool lg_marshal_attacked(const lg_position *position, uint8_t color) {
  uint8_t target = find_marshal(position, color);
  return target != LG_NO_SQUARE && attacked_by(position, target, OTHER(color));
}

static void land(lg_position *position, uint8_t to, uint8_t piece, uint8_t betrays) {
  uint8_t color = LG_COLOR_OF(piece);
  uint8_t level;
  uint8_t role;
  for (level = 0; level < position->height[to]; level++) {
    if (!(betrays & (1 << level))) continue;
    role = LG_ROLE_OF(position->board[to][level]);
    position->hands[color][role]--;
    position->board[to][level] = LG_PIECE(role, color);
  }
  if (position->height[to] < LG_MAX_HEIGHT) position->board[to][position->height[to]++] = piece;
}

void lg_apply(lg_position *position, const lg_move *move) {
  uint8_t color = position->turn;
  uint8_t other = OTHER(color);
  bool other_was_done = (position->done & DONE_BIT(other)) != 0;
  uint8_t piece;
  uint8_t level;
  uint8_t kept;
  uint8_t second;
  uint8_t finished_first;
  uint8_t taken = LG_NO_PIECE;
  uint8_t mover = LG_NO_PIECE;
  bool finished;

  /* Nothing here checks that the move is legal, but a move that names no square or role of the game changes nothing. */
  if (move->kind != LG_DONE && (move->to >= LG_SQUARES || move->from >= (move->kind == LG_DROP ? LG_ROLES : LG_SQUARES))) return;
  if (move->kind != LG_DONE) taken = top_of(position, move->to);

  if (move->kind == LG_MOVE && position->height[move->from]) {
    mover = top_of(position, move->from);
    piece = position->board[move->from][--position->height[move->from]];
    position->board[move->from][position->height[move->from]] = LG_NO_PIECE;
    if (LG_ACTION_OF(move) == LG_ACT_STACK) {
      land(position, move->to, piece, LG_BETRAYS_OF(move));
    } else {
      /* A capture removes the enemy pieces of the tower and keeps the mover's own below it. */
      kept = 0;
      for (level = 0; level < position->height[move->to]; level++) {
        uint8_t below = position->board[move->to][level];
        position->board[move->to][level] = LG_NO_PIECE;
        if (LG_ACTION_OF(move) == LG_ACT_CAPTURE && LG_COLOR_OF(below) == color) position->board[move->to][kept++] = below;
      }
      if (kept < LG_MAX_HEIGHT) position->board[move->to][kept++] = piece;
      position->height[move->to] = kept;
    }
  } else if (move->kind == LG_DROP) {
    position->hands[color][move->from]--;
    land(position, move->to, LG_PIECE(move->from, color), LG_BETRAYS_OF(move));
    if (LG_WITH_DONE(move)) position->done |= DONE_BIT(color);
  } else if (move->kind == LG_DONE) {
    position->done |= DONE_BIT(color);
  }

  /* The tops of two squares at most changed: the one left and the one landed on, before and after. */
  if (move->kind != LG_DONE) {
    marshal_changed(position, taken);
    marshal_changed(position, top_of(position, move->to));
    if (move->kind == LG_MOVE) {
      marshal_changed(position, mover);
      marshal_changed(position, top_of(position, move->from));
    }
  }

  if (position->phase == LG_PLAY) {
    position->turn = other;
    return;
  }

  if (hand_size(position->hands[color]) == 0) position->done |= DONE_BIT(color);
  second = OTHER(position->first);
  finished = position->options & (LG_FREE_DRAFT | LG_FULL_DRAFT) ? position->done == BOTH_DONE : (position->done & DONE_BIT(second)) != 0;
  if (!finished) {
    /* A player who declared done places no more: the other goes on alone. */
    position->turn = position->done & DONE_BIT(other) ? color : other;
    return;
  }
  finished_first = other_was_done ? other : color;
  position->phase = LG_PLAY;
  position->done = BOTH_DONE;
  if (position->after == LG_AFTER_SECOND) position->turn = second;
  else if (position->after == LG_AFTER_FINISHED_FIRST) position->turn = finished_first;
  else if (position->after == LG_AFTER_FINISHED_LAST) position->turn = OTHER(finished_first);
  else position->turn = position->first;
}

/* Where the moves being made go: into a list, or to answer whether one move, or any at all, is legal. */
enum { SINK_LIST, SINK_FIND, SINK_ANY };

static struct {
  const lg_position *position;
  lg_move *out;
  uint16_t capacity;
  uint16_t count;
  lg_move wanted;
  uint8_t mode;
  bool found;
  /* Set for a search: the moves are listed without asking about the mover's own Marshal. */
  bool loose;
} sink;

/* The question asked has its answer: whoever is making moves stops, instead of walking the rest of the board. */
#define SETTLED (sink.mode != SINK_LIST && sink.found)

/* One position to try moves on, kept out of the stack. */
static lg_position scratch;

/*
 * A move may not leave the mover's own Marshal to be captured (docs/rules.md section 9). Capturing the opposing Marshal
 * ends the game, so it is allowed whatever still attacks the mover's.
 */
static bool keeps_marshal_safe(const lg_position *position, const lg_move *move) {
  uint8_t color = position->turn;
  bool enemy_marshal = find_marshal(position, OTHER(color)) != LG_NO_SQUARE;
  memcpy(&scratch, position, sizeof scratch);
  lg_apply(&scratch, move);
  if (enemy_marshal && find_marshal(&scratch, OTHER(color)) == LG_NO_SQUARE) return true;
  return !lg_marshal_attacked(&scratch, color);
}

static void emit(uint8_t kind, uint8_t from, uint8_t to, uint8_t detail) {
  lg_move move;
  if (SETTLED) return;
  if (sink.mode == SINK_FIND && (kind != sink.wanted.kind || from != sink.wanted.from || to != sink.wanted.to || detail != sink.wanted.detail)) return;
  move.kind = kind;
  move.from = from;
  move.to = to;
  move.detail = detail;
  if (sink.position->phase == LG_PLAY && !sink.loose && !keeps_marshal_safe(sink.position, &move)) return;
  if (sink.mode != SINK_LIST) {
    sink.found = true;
    return;
  }
  if (sink.count < sink.capacity) {
    sink.out[sink.count].kind = kind;
    sink.out[sink.count].from = from;
    sink.out[sink.count].to = to;
    sink.out[sink.count].detail = detail;
  }
  sink.count++;
}

/*
 * A Tactician landing on a tower may swap its enemy pieces for the same pieces from the mover's hand: all of them or
 * none in the rulebook (docs/rules.md section 6), any of them with the casual option. A Tactician placed from the hand
 * is no longer in it to pay for an enemy Tactician.
 */
static void emit_betrayals(const lg_position *position, uint8_t kind, uint8_t from, uint8_t to, uint8_t action) {
  uint8_t color = position->turn;
  const uint8_t *hand = position->hands[color];
  uint8_t levels[LG_MAX_HEIGHT];
  uint8_t enemies = 0;
  uint8_t level;
  uint8_t subset;
  uint8_t all;
  uint8_t betrays;
  uint8_t i;
  uint8_t j;
  uint8_t role;
  uint8_t needed;
  uint8_t held;
  bool affordable;

  for (level = 0; level < position->height[to]; level++) {
    if (LG_COLOR_OF(position->board[to][level]) != color) levels[enemies++] = level;
  }
  if (!enemies) return;
  all = (uint8_t)((1 << enemies) - 1);
  for (subset = position->options & LG_PARTIAL_BETRAYAL ? 1 : all; subset <= all; subset++) {
    betrays = 0;
    affordable = true;
    for (i = 0; i < enemies; i++) {
      if (!(subset & (1 << i))) continue;
      betrays |= (uint8_t)(1 << levels[i]);
      role = LG_ROLE_OF(position->board[to][levels[i]]);
      needed = 0;
      for (j = 0; j < enemies; j++) {
        if ((subset & (1 << j)) && LG_ROLE_OF(position->board[to][levels[j]]) == role) needed++;
      }
      held = hand[role];
      if (kind == LG_DROP && role == LG_TACTICIAN && held) held--;
      if (held < needed) affordable = false;
    }
    if (affordable) emit(kind, from, to, LG_DETAIL(action, betrays, false));
  }
}

static void make_moves_from(const lg_position *position, uint8_t from) {
  uint8_t squares[REACH_MAX];
  uint8_t tier = position->height[from];
  uint8_t piece = top_of(position, from);
  uint8_t count;
  uint8_t i;
  uint8_t actions;
  if (position->phase != LG_PLAY || piece == LG_NO_PIECE || LG_COLOR_OF(piece) != position->turn) return;
  count = sink.loose ? reachable_by(position, from, squares, SITE_WAYS[LG_ROLE_OF(piece)]) : reachable(position, from, squares);
  for (i = 0; i < count && !SETTLED; i++) {
    actions = actions_on(position, piece, tier, squares[i]);
    if (actions & ACTION_MOVE) emit(LG_MOVE, from, squares[i], LG_DETAIL(LG_ACT_MOVE, 0, false));
    if (actions & ACTION_CAPTURE) emit(LG_MOVE, from, squares[i], LG_DETAIL(LG_ACT_CAPTURE, 0, false));
    if (actions & ACTION_STACK) {
      emit(LG_MOVE, from, squares[i], LG_DETAIL(LG_ACT_STACK, 0, false));
      if (LG_ROLE_OF(piece) == LG_TACTICIAN) emit_betrayals(position, LG_MOVE, from, squares[i], LG_ACT_STACK);
    }
  }
}

/*
 * The furthest rank, counted from the color's own back rank, with one of its pieces on top of a tower (FAQ Q25), or -1
 * with none. Looked for from the far side of the board, so it is found early.
 */
static int8_t drop_frontier(const lg_position *position, uint8_t color) {
  uint8_t square;
  uint8_t at;
  uint8_t top;
  for (square = 0; square < LG_SQUARES; square++) {
    at = color == LG_WHITE ? (uint8_t)(LG_SQUARES - 1 - square) : square;
    top = top_of(position, at);
    if (top != LG_NO_PIECE && LG_COLOR_OF(top) == color) return (int8_t)relative_rank(at, color);
  }
  return -1;
}

/* The placements of one role, or of every role in hand when `only` is LG_ROLES: one walk over the squares for all. */
static void make_drops(const lg_position *position, uint8_t only) {
  uint8_t color = position->turn;
  const uint8_t *hand = position->hands[color];
  bool drafting = position->phase == LG_DRAFT;
  /* The Marshal is the first piece placed in a draft. */
  bool marshal_first = drafting && hand[LG_MARSHAL];
  bool with_done;
  int8_t limit;
  uint8_t first;
  uint8_t last;
  uint8_t square;
  uint8_t role;
  uint8_t height;
  uint8_t top;
  if (only > LG_ROLES || (only < LG_ROLES && !hand[only])) return;
  /* In a draft the pieces go on the player's own three ranks; in play, no further than the frontier. */
  limit = drafting ? 2 : drop_frontier(position, color);
  if (limit < 0) return;
  /* With that option, done is declared together with a placement, except the last one, which ends the draft anyway. */
  with_done = drafting && !(position->options & LG_FULL_DRAFT) && (position->options & LG_DONE_WITH_LAST) && hand_size(hand) != 1;
  first = color == LG_WHITE ? 0 : (uint8_t)((LG_BOARD_SIZE - 1 - limit) * LG_BOARD_SIZE);
  last = color == LG_WHITE ? (uint8_t)((limit + 1) * LG_BOARD_SIZE - 1) : LG_SQUARES - 1;
  for (square = first; square <= last && !SETTLED; square++) {
    height = position->height[square];
    if (height) {
      top = position->board[square][height - 1];
      if (LG_COLOR_OF(top) != color || LG_ROLE_OF(top) == LG_MARSHAL || height + 1 > max_height(position)) continue;
    }
    for (role = only < LG_ROLES ? only : 0; role <= (only < LG_ROLES ? only : LG_ROLES - 1); role++) {
      if (!hand[role] || (marshal_first && role != LG_MARSHAL)) continue;
      emit(LG_DROP, role, square, LG_DETAIL(LG_ACT_MOVE, 0, false));
      if (with_done) emit(LG_DROP, role, square, LG_DETAIL(LG_ACT_MOVE, 0, true));
      if (role == LG_TACTICIAN && !drafting) emit_betrayals(position, LG_DROP, role, square, LG_ACT_MOVE);
    }
  }
}

bool lg_can_declare_done(const lg_position *position) {
  return position->phase == LG_DRAFT && !(position->options & (LG_FULL_DRAFT | LG_DONE_WITH_LAST)) && !position->hands[position->turn][LG_MARSHAL];
}

static void make_all(const lg_position *position) {
  uint8_t i;
  make_drops(position, LG_ROLES);
  if (lg_can_declare_done(position)) emit(LG_DONE, 0, 0, 0);
  if (position->phase != LG_PLAY) return;
  for (i = 0; i < LG_SQUARES && !SETTLED; i++) make_moves_from(position, i);
}

static void list_into(const lg_position *position, lg_move *out, uint16_t capacity) {
  sink.position = position;
  sink.out = out;
  sink.capacity = capacity;
  sink.count = 0;
  sink.mode = SINK_LIST;
  sink.found = false;
  sink.loose = false;
}

uint16_t lg_moves(const lg_position *position, lg_move *out, uint16_t capacity) {
  list_into(position, out, capacity);
  make_all(position);
  return sink.count;
}

uint16_t lg_moves_from(const lg_position *position, uint8_t from, lg_move *out, uint16_t capacity) {
  list_into(position, out, capacity);
  if (from < LG_SQUARES) make_moves_from(position, from);
  return sink.count;
}

uint16_t lg_drops(const lg_position *position, uint8_t role, lg_move *out, uint16_t capacity) {
  list_into(position, out, capacity);
  if (role < LG_ROLES) make_drops(position, role);
  return sink.count;
}

uint8_t lg_reach(const lg_position *position, uint8_t from, uint8_t *out) { return from < LG_SQUARES ? reachable(position, from, out) : 0; }

uint16_t lg_loose_moves_from(const lg_position *position, uint8_t from, lg_move *out, uint16_t capacity) {
  list_into(position, out, capacity);
  sink.loose = true;
  if (from < LG_SQUARES) make_moves_from(position, from);
  sink.loose = false;
  return sink.count;
}

uint16_t lg_loose_drops(const lg_position *position, uint8_t role, lg_move *out, uint16_t capacity) {
  list_into(position, out, capacity);
  sink.loose = true;
  if (role < LG_ROLES) make_drops(position, role);
  sink.loose = false;
  return sink.count;
}

bool lg_has_move(const lg_position *position) {
  list_into(position, 0, 0);
  sink.mode = SINK_ANY;
  make_all(position);
  return sink.found;
}

bool lg_is_legal(const lg_position *position, const lg_move *move) {
  list_into(position, 0, 0);
  sink.mode = SINK_FIND;
  sink.wanted.kind = move->kind;
  sink.wanted.from = move->from;
  sink.wanted.to = move->to;
  sink.wanted.detail = move->detail;
  if (move->kind == LG_DROP) {
    if (move->from < LG_ROLES) make_drops(position, move->from);
  } else if (move->kind == LG_MOVE) {
    if (move->from < LG_SQUARES) make_moves_from(position, move->from);
  } else if (move->kind == LG_DONE && lg_can_declare_done(position)) {
    emit(LG_DONE, 0, 0, 0);
  }
  return sink.found;
}

/* Rulebook coordinates, as the fixed setups are given: column 9 to 1 from White's left, row 9 on White's back rank. */
#define RULEBOOK(column, row) LG_SQUARE(LG_BOARD_SIZE - (column), LG_BOARD_SIZE - (row))

typedef struct {
  uint8_t square;
  uint8_t role;
} placed;

static const placed SHARED_LAYOUT[] = {
    {RULEBOOK(9, 7), LG_SOLDIER},  {RULEBOOK(7, 7), LG_FORTRESS}, {RULEBOOK(6, 7), LG_SAMURAI}, {RULEBOOK(5, 7), LG_SOLDIER},    {RULEBOOK(4, 7), LG_SAMURAI},
    {RULEBOOK(3, 7), LG_FORTRESS}, {RULEBOOK(1, 7), LG_SOLDIER},  {RULEBOOK(6, 9), LG_GENERAL}, {RULEBOOK(5, 9), LG_MARSHAL},    {RULEBOOK(4, 9), LG_LIEUTENANT},
    {RULEBOOK(8, 8), LG_SPY},      {RULEBOOK(5, 8), LG_LANCER},
};
static const placed INTRO_LAYOUT[] = {{RULEBOOK(2, 8), LG_SPY}};
static const placed BEGINNER_LAYOUT[] = {{RULEBOOK(7, 8), LG_ARCHER}, {RULEBOOK(3, 8), LG_ARCHER}, {RULEBOOK(2, 8), LG_RIDER}};

/* Major General, Lancer, Rider, Spy and Soldier, in the order of the roles. */
static const uint8_t INTRO_HAND[LG_ROLES] = {0, 0, 0, 2, 0, 2, 2, 0, 0, 1, 0, 0, 0, 0};
static const uint8_t BEGINNER_HAND[LG_ROLES] = {0, 0, 0, 2, 0, 2, 1, 1, 0, 1, 0, 0, 0, 0};

/* Black's side is White's turned half a turn around the center of the board. */
static void place_both(lg_position *position, const placed *layout, uint8_t count) {
  uint8_t i;
  for (i = 0; i < count; i++) {
    uint8_t mirrored = (uint8_t)(LG_SQUARES - 1 - layout[i].square);
    position->board[layout[i].square][0] = LG_PIECE(layout[i].role, LG_WHITE);
    position->height[layout[i].square] = 1;
    position->board[mirrored][0] = LG_PIECE(layout[i].role, LG_BLACK);
    position->height[mirrored] = 1;
  }
}

void lg_setup(lg_position *position, uint8_t mode, uint8_t first, uint8_t options, uint8_t after) {
  bool draft = has_draft(mode);
  uint8_t role;
  memset(position, 0, sizeof *position);
  position->mode = mode;
  position->turn = first;
  position->first = first;
  if (draft) {
    /* A full draft has no done to declare, so the other draft options mean nothing with it. */
    if (options & LG_FULL_DRAFT) position->options = LG_FULL_DRAFT;
    else position->options = options & (LG_FREE_DRAFT | LG_DONE_WITH_LAST);
    /* Only a tower of three holds two enemy pieces to choose between. */
    if (mode == LG_ADVANCED) position->options |= options & LG_PARTIAL_BETRAYAL;
    position->after = after;
    position->phase = LG_DRAFT;
    for (role = 0; role < LG_ROLES; role++) {
      position->hands[LG_WHITE][role] = ROLE_COUNT[role];
      position->hands[LG_BLACK][role] = ROLE_COUNT[role];
    }
    lg_find_marshals(position);
    return;
  }
  position->after = LG_AFTER_FIRST;
  position->phase = LG_PLAY;
  position->done = BOTH_DONE;
  place_both(position, SHARED_LAYOUT, sizeof SHARED_LAYOUT / sizeof SHARED_LAYOUT[0]);
  if (mode == LG_INTRO) place_both(position, INTRO_LAYOUT, sizeof INTRO_LAYOUT / sizeof INTRO_LAYOUT[0]);
  else place_both(position, BEGINNER_LAYOUT, sizeof BEGINNER_LAYOUT / sizeof BEGINNER_LAYOUT[0]);
  memcpy(position->hands[LG_WHITE], mode == LG_INTRO ? INTRO_HAND : BEGINNER_HAND, LG_ROLES);
  memcpy(position->hands[LG_BLACK], mode == LG_INTRO ? INTRO_HAND : BEGINNER_HAND, LG_ROLES);
  lg_find_marshals(position);
}

/* CRC-32 four bits at a time: shifts and a table of 16 numbers, where an 8-bit processor would multiply in software. */
static const uint32_t CRC_TABLE[16] = {
    0x00000000UL, 0x1DB71064UL, 0x3B6E20C8UL, 0x26D930ACUL, 0x76DC4190UL, 0x6B6B51F4UL, 0x4DB26158UL, 0x5005713CUL,
    0xEDB88320UL, 0xF00F9344UL, 0xD6D6A3E8UL, 0xCB61B38CUL, 0x9B64C2B0UL, 0x86D3D2D4UL, 0xA00AE278UL, 0xBDBDF21CUL,
};

static uint32_t crc_of(uint32_t crc, const uint8_t *bytes, uint16_t length) {
  for (; length; length--) {
    crc ^= *bytes++;
    crc = (crc >> 4) ^ CRC_TABLE[crc & 0x0F];
    crc = (crc >> 4) ^ CRC_TABLE[crc & 0x0F];
  }
  return crc;
}

/* Board, hands and side to move, which is what a repetition compares, as one 32-bit number. */
static uint32_t repetition_key(const lg_position *position) {
  uint32_t crc = crc_of(0xFFFFFFFFUL, (const uint8_t *)position->board, LG_SQUARES * LG_MAX_HEIGHT);
  crc = crc_of(crc, (const uint8_t *)position->hands, 2 * LG_ROLES);
  return crc_of(crc, &position->turn, 1);
}

uint32_t lg_position_key(const lg_position *position) { return repetition_key(position); }

static void remember(lg_game *game) {
  if (game->position.phase != LG_PLAY) return;
  if (game->seen_count == LG_HISTORY) {
    memmove(game->seen, game->seen + 1, (LG_HISTORY - 1) * sizeof game->seen[0]);
    game->seen_count--;
  }
  game->seen[game->seen_count++] = repetition_key(&game->position);
}

static bool has_marshal(const lg_position *position, uint8_t color) {
  uint8_t square;
  uint8_t level;
  /* It is on top of a tower in any game; the look inside the towers is for positions set up by hand. */
  if (find_marshal(position, color) != LG_NO_SQUARE) return true;
  for (square = 0; square < LG_SQUARES; square++) {
    for (level = 0; level < position->height[square]; level++) {
      if (position->board[square][level] == LG_PIECE(LG_MARSHAL, color)) return true;
    }
  }
  return false;
}

/*
 * Only the two Marshals on the board, nothing in hand, and not on neighbouring squares, where the side to move would
 * capture (docs/rules.md section 9).
 */
static bool insufficient_material(const lg_position *position) {
  uint8_t square;
  uint8_t level;
  uint8_t white;
  uint8_t black;
  int8_t files;
  int8_t ranks;
  if (hand_size(position->hands[LG_WHITE]) || hand_size(position->hands[LG_BLACK])) return false;
  for (square = 0; square < LG_SQUARES; square++) {
    for (level = 0; level < position->height[square]; level++) {
      if (LG_ROLE_OF(position->board[square][level]) != LG_MARSHAL) return false;
    }
  }
  white = find_marshal(position, LG_WHITE);
  black = find_marshal(position, LG_BLACK);
  if (white == LG_NO_SQUARE || black == LG_NO_SQUARE) return true;
  files = (int8_t)(FILE_OF[white] - FILE_OF[black]);
  ranks = (int8_t)(RANK_OF[white] - RANK_OF[black]);
  return files < -1 || files > 1 || ranks < -1 || ranks > 1;
}

static void evaluate(lg_game *game) {
  const lg_position *position = &game->position;
  uint32_t key;
  uint16_t i;
  uint16_t times = 0;
  if (position->phase != LG_PLAY) return;
  /* A draft does not look at the Marshals' safety, so the first move of the play phase may capture one. */
  if (!has_marshal(position, position->turn)) {
    game->outcome = LG_CAPTURE;
    game->winner = OTHER(position->turn);
    return;
  }
  /* The position was just remembered, so its key is the last one. */
  key = game->seen[game->seen_count - 1];
  for (i = 0; i < game->seen_count; i++) {
    if (game->seen[i] == key) times++;
  }
  if (times >= 4) {
    game->outcome = LG_REPETITION;
  } else if (insufficient_material(position)) {
    game->outcome = LG_INSUFFICIENT;
  } else if (!lg_has_move(position)) {
    game->outcome = LG_MATE;
    game->winner = OTHER(position->turn);
  }
}

void lg_game_start(lg_game *game, const lg_position *start) {
  memcpy(&game->position, start, sizeof game->position);
  game->seen_count = 0;
  game->outcome = LG_ONGOING;
  game->winner = LG_WHITE;
  remember(game);
  evaluate(game);
}

bool lg_game_play(lg_game *game, const lg_move *move) {
  bool lasting;
  if (game->outcome != LG_ONGOING || !lg_is_legal(&game->position, move)) return false;
  /*
   * A capture, a placement and a betrayal cannot be undone: a hand never grows and captured pieces never come back, so
   * no position from before one of them can come again, and the game stops remembering them.
   */
  lasting = game->position.phase == LG_DRAFT || move->kind == LG_DROP || LG_ACTION_OF(move) == LG_ACT_CAPTURE || LG_BETRAYS_OF(move);
  lg_apply(&game->position, move);
  if (lasting) game->seen_count = 0;
  remember(game);
  evaluate(game);
  return true;
}

void lg_rulebook_parts(const lg_position *position, const lg_move *move, lg_rulebook *out) {
  uint8_t color = position->turn;
  uint8_t height;
  uint8_t level;
  uint8_t own = 0;
  memset(out, 0, sizeof *out);
  if (move->kind == LG_DONE) return;
  height = position->height[move->to];
  out->column = (uint8_t)(LG_BOARD_SIZE - FILE_OF[move->to]);
  out->row = (uint8_t)(LG_BOARD_SIZE - RANK_OF[move->to]);
  out->betray = LG_BETRAYS_OF(move) != 0;
  if (move->kind == LG_DROP) {
    out->level = (uint8_t)(height + 1);
    out->role = move->from;
    out->drop = true;
    out->with_done = LG_WITH_DONE(move);
    return;
  }
  for (level = 0; level < height; level++) {
    if (LG_COLOR_OF(position->board[move->to][level]) == color) own++;
  }
  out->role = LG_ROLE_OF(top_of(position, move->from));
  out->capture = LG_ACTION_OF(move) == LG_ACT_CAPTURE;
  /* The tier the piece ends on: a capture leaves only the mover's own pieces below it. */
  if (LG_ACTION_OF(move) == LG_ACT_MOVE) out->level = 1;
  else out->level = (uint8_t)((out->capture ? own : height) + 1);
}

#ifndef LG_NO_TEXT

static const char ROLE_LETTERS[LG_ROLES + 1] = "MGLJSNRYFPCAKT";
static const char *const MODE_NAMES[] = {"intro", "beginner", "intermediate", "advanced"};
static const char AFTER_LETTERS[] = {0, 's', 'f', 'l'};

/* 帥 大 中 小 侍 槍 馬 忍 砦 兵 砲 弓 筒 謀, written as bytes: outside the comments, no compiler has to read anything but ASCII. */
static const char *const ROLE_KANJI[LG_ROLES] = {
    "\xE5\xB8\xA5", "\xE5\xA4\xA7", "\xE4\xB8\xAD", "\xE5\xB0\x8F", "\xE4\xBE\x8D", "\xE6\xA7\x8D", "\xE9\xA6\xAC",
    "\xE5\xBF\x8D", "\xE7\xA0\xA6", "\xE5\x85\xB5", "\xE7\xA0\xB2", "\xE5\xBC\x93", "\xE7\xAD\x92", "\xE8\xAC\x80",
};
/* 新 (from the hand), 取 (capture), 返 (betrayal) and 済み (done). */
#define KANJI_NEW "\xE6\x96\xB0"
#define KANJI_TAKE "\xE5\x8F\x96"
#define KANJI_RETURN "\xE8\xBF\x94"
#define KANJI_DONE "\xE6\xB8\x88\xE3\x81\xBF"

static char *append(char *out, const char *text) {
  while (*text) *out++ = *text++;
  return out;
}

static char piece_letter(uint8_t piece) {
  char letter = ROLE_LETTERS[LG_ROLE_OF(piece)];
  return LG_COLOR_OF(piece) == LG_WHITE ? letter : (char)(letter + ('a' - 'A'));
}

/* Returns LG_NO_PIECE for anything that is not one of the fourteen letters. */
static uint8_t piece_from_letter(char letter) {
  uint8_t color = LG_WHITE;
  uint8_t role;
  if (letter >= 'a' && letter <= 'z') {
    color = LG_BLACK;
    letter = (char)(letter - ('a' - 'A'));
  }
  for (role = 0; role < LG_ROLES; role++) {
    if (ROLE_LETTERS[role] == letter) return LG_PIECE(role, color);
  }
  return LG_NO_PIECE;
}

void lg_write_fen(const lg_position *position, char *out) {
  int8_t rank;
  uint8_t file;
  uint8_t empty;
  uint8_t level;
  uint8_t color;
  uint8_t role;
  uint8_t square;
  uint8_t count;
  char *hands;

  for (rank = LG_BOARD_SIZE - 1; rank >= 0; rank--) {
    empty = 0;
    for (file = 0; file < LG_BOARD_SIZE; file++) {
      square = LG_SQUARE(file, rank);
      if (!position->height[square]) {
        empty++;
        continue;
      }
      if (empty) *out++ = (char)('0' + empty);
      empty = 0;
      if (position->height[square] > 1) *out++ = '(';
      for (level = 0; level < position->height[square]; level++) *out++ = piece_letter(position->board[square][level]);
      if (position->height[square] > 1) *out++ = ')';
    }
    if (empty) *out++ = (char)('0' + empty);
    if (rank) *out++ = '/';
  }
  *out++ = ' ';
  *out++ = position->turn == LG_WHITE ? 'w' : 'b';
  *out++ = ' ';
  hands = out;
  for (color = LG_WHITE; color <= LG_BLACK; color++) {
    for (role = 0; role < LG_ROLES; role++) {
      count = position->hands[color][role];
      if (!count) continue;
      if (count >= 10) *out++ = (char)('0' + count / 10);
      if (count > 1) *out++ = (char)('0' + count % 10);
      *out++ = piece_letter(LG_PIECE(role, color));
    }
  }
  if (out == hands) *out++ = '-';
  *out++ = ' ';
  out = append(out, MODE_NAMES[position->mode]);
  *out++ = ' ';
  if (position->phase == LG_PLAY) {
    *out++ = 'p';
  } else {
    *out++ = 'd';
    if (position->done & DONE_BIT(LG_WHITE)) *out++ = 'w';
    if (position->done & DONE_BIT(LG_BLACK)) *out++ = 'b';
  }
  if (position->options & LG_FREE_DRAFT) *out++ = '+';
  if (position->options & LG_FULL_DRAFT) *out++ = '*';
  if (position->options & LG_DONE_WITH_LAST) *out++ = '!';
  if (position->options & LG_PARTIAL_BETRAYAL) *out++ = '^';
  if (position->after != LG_AFTER_FIRST) *out++ = AFTER_LETTERS[position->after];
  *out++ = ' ';
  *out++ = position->first == LG_WHITE ? 'w' : 'b';
  *out = 0;
}

static const char *skip_spaces(const char *text) {
  while (*text == ' ' || *text == '\t') text++;
  return text;
}

static bool take(const char **text, char wanted) {
  if (**text != wanted) return false;
  (*text)++;
  return true;
}

bool lg_parse_fen(lg_position *position, const char *fen) {
  int8_t rank = LG_BOARD_SIZE - 1;
  uint8_t file = 0;
  uint8_t square;
  uint8_t piece;
  uint8_t count;
  uint8_t mode;
  uint8_t i;
  bool tower = false;

  memset(position, 0, sizeof *position);
  fen = skip_spaces(fen);
  for (; *fen && *fen != ' '; fen++) {
    if (*fen == '/') {
      if (tower || file != LG_BOARD_SIZE || rank == 0) return false;
      rank--;
      file = 0;
    } else if (*fen >= '1' && *fen <= '9') {
      if (tower) return false;
      file = (uint8_t)(file + (*fen - '0'));
    } else if (*fen == '(') {
      if (tower || file >= LG_BOARD_SIZE) return false;
      tower = true;
    } else if (*fen == ')') {
      /* Parentheses hold a tower: two pieces or more. */
      if (!tower || position->height[LG_SQUARE(file, rank)] < 2) return false;
      tower = false;
      file++;
    } else {
      piece = piece_from_letter(*fen);
      if (piece == LG_NO_PIECE || file >= LG_BOARD_SIZE) return false;
      square = LG_SQUARE(file, rank);
      if (position->height[square] >= LG_MAX_HEIGHT) return false;
      position->board[square][position->height[square]++] = piece;
      if (!tower) file++;
    }
    if (file > LG_BOARD_SIZE) return false;
  }
  if (tower || rank != 0 || file != LG_BOARD_SIZE) return false;
  lg_find_marshals(position);

  fen = skip_spaces(fen);
  if (*fen != 'w' && *fen != 'b') return false;
  position->turn = *fen++ == 'w' ? LG_WHITE : LG_BLACK;
  if (*fen != ' ') return false;

  fen = skip_spaces(fen);
  if (*fen == '-') {
    fen++;
  } else {
    while (*fen && *fen != ' ') {
      count = 0;
      for (i = 0; i < 2 && *fen >= '0' && *fen <= '9'; i++) count = (uint8_t)(count * 10 + (*fen++ - '0'));
      piece = piece_from_letter(*fen);
      if (piece == LG_NO_PIECE) return false;
      fen++;
      /* A letter alone is one piece; a hand is written with two digits at most. */
      count = (uint8_t)(position->hands[LG_COLOR_OF(piece)][LG_ROLE_OF(piece)] + (i ? count : 1));
      if (count > 99) return false;
      position->hands[LG_COLOR_OF(piece)][LG_ROLE_OF(piece)] = count;
    }
  }
  if (*fen != ' ') return false;

  fen = skip_spaces(fen);
  for (mode = 0; mode < 4; mode++) {
    size_t length = strlen(MODE_NAMES[mode]);
    if (strncmp(fen, MODE_NAMES[mode], length) == 0 && fen[length] == ' ') {
      fen += length;
      break;
    }
  }
  if (mode == 4) return false;
  position->mode = mode;

  fen = skip_spaces(fen);
  if (*fen == 'p') {
    position->phase = LG_PLAY;
    position->done = BOTH_DONE;
    fen++;
  } else if (*fen == 'd') {
    position->phase = LG_DRAFT;
    fen++;
    if (take(&fen, 'w')) position->done |= DONE_BIT(LG_WHITE);
    if (take(&fen, 'b')) position->done |= DONE_BIT(LG_BLACK);
  } else {
    return false;
  }
  if (take(&fen, '+')) position->options |= LG_FREE_DRAFT;
  if (take(&fen, '*')) position->options |= LG_FULL_DRAFT;
  if (take(&fen, '!')) position->options |= LG_DONE_WITH_LAST;
  if (take(&fen, '^')) position->options |= LG_PARTIAL_BETRAYAL;
  if (take(&fen, 's')) position->after = LG_AFTER_SECOND;
  else if (take(&fen, 'f')) position->after = LG_AFTER_FINISHED_FIRST;
  else if (take(&fen, 'l')) position->after = LG_AFTER_FINISHED_LAST;
  if (*fen != ' ') return false;

  fen = skip_spaces(fen);
  if (*fen != 'w' && *fen != 'b') return false;
  position->first = *fen++ == 'w' ? LG_WHITE : LG_BLACK;
  fen = skip_spaces(fen);
  return *fen == 0;
}

static char *append_square(char *out, uint8_t square) {
  *out++ = (char)('a' + FILE_OF[square]);
  *out++ = (char)('1' + RANK_OF[square]);
  return out;
}

static bool parse_square(const char *text, uint8_t *square) {
  if (text[0] < 'a' || text[0] > 'i' || text[1] < '1' || text[1] > '9') return false;
  *square = LG_SQUARE(text[0] - 'a', text[1] - '1');
  return true;
}

void lg_write_move(const lg_move *move, char *out) {
  uint8_t level;
  if (move->kind == LG_DONE) {
    *append(out, "done") = 0;
    return;
  }
  if (move->kind == LG_DROP) {
    *out++ = ROLE_LETTERS[move->from];
    *out++ = '*';
    out = append_square(out, move->to);
  } else {
    out = append_square(out, move->from);
    out = append_square(out, move->to);
    if (LG_ACTION_OF(move) == LG_ACT_STACK) *out++ = '=';
    if (LG_ACTION_OF(move) == LG_ACT_CAPTURE) *out++ = 'x';
  }
  if (LG_BETRAYS_OF(move)) {
    *out++ = '^';
    for (level = 0; level < LG_MAX_HEIGHT; level++) {
      if (LG_BETRAYS_OF(move) & (1 << level)) *out++ = (char)('1' + level);
    }
  }
  if (LG_WITH_DONE(move)) *out++ = '!';
  *out = 0;
}

bool lg_parse_move(lg_move *move, const char *text) {
  uint8_t action = LG_ACT_MOVE;
  uint8_t betrays = 0;
  uint8_t piece;
  uint8_t level;
  bool with_done = false;

  move->kind = LG_DONE;
  move->from = 0;
  move->to = 0;
  move->detail = 0;
  if (strcmp(text, "done") == 0) return true;

  if (text[0] >= 'A' && text[0] <= 'Z' && text[1] == '*') {
    piece = piece_from_letter(text[0]);
    if (piece == LG_NO_PIECE || !parse_square(text + 2, &move->to)) return false;
    move->kind = LG_DROP;
    move->from = LG_ROLE_OF(piece);
    text += 4;
  } else {
    if (!parse_square(text, &move->from) || !parse_square(text + 2, &move->to)) return false;
    move->kind = LG_MOVE;
    text += 4;
    if (take(&text, '=')) action = LG_ACT_STACK;
    else if (take(&text, 'x')) action = LG_ACT_CAPTURE;
  }
  if (take(&text, '^')) {
    /* The levels are written bottom first, each once, as lg_write_move writes them. */
    for (level = 0; *text >= '1' && *text <= '3'; text++) {
      if (*text - '1' < level) return false;
      level = (uint8_t)(*text - '1' + 1);
      betrays |= (uint8_t)(1 << (level - 1));
    }
    if (!betrays) return false;
  }
  if (take(&text, '!')) {
    if (move->kind != LG_DROP) return false;
    with_done = true;
  }
  move->detail = LG_DETAIL(action, betrays, with_done);
  return *text == 0;
}

void lg_write_rulebook(const lg_position *position, const lg_move *move, char *out) {
  lg_rulebook parts;
  lg_rulebook_parts(position, move, &parts);
  if (move->kind == LG_DONE) {
    *append(out, KANJI_DONE) = 0;
    return;
  }
  *out++ = (char)('0' + parts.column);
  *out++ = '-';
  *out++ = (char)('0' + parts.row);
  *out++ = '-';
  *out++ = (char)('0' + parts.level);
  *out++ = ' ';
  /* A move that is not of this position may name a square with no piece on it. */
  if (parts.role < LG_ROLES) out = append(out, ROLE_KANJI[parts.role]);
  if (parts.drop) out = append(out, KANJI_NEW);
  if (parts.capture) out = append(out, KANJI_TAKE);
  if (parts.betray) out = append(out, KANJI_RETURN);
  if (parts.with_done) out = append(out, " " KANJI_DONE);
  *out = 0;
}

#endif
