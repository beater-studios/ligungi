/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_analysis.h"

#include <string.h>

#define OTHER(color) ((uint8_t)((color) ^ 1))

static bool has_draft(uint8_t mode) { return mode >= LG_INTERMEDIATE; }

/* Positions set up by hand */

static lg_position scratch;

void lg_piece_limits(uint8_t mode, uint8_t *limits) {
  uint8_t square;
  uint8_t level;
  uint8_t piece;
  lg_setup(&scratch, mode, LG_WHITE, 0, LG_AFTER_FIRST);
  memcpy(limits, scratch.hands[LG_WHITE], LG_ROLES);
  for (square = 0; square < LG_SQUARES; square++) {
    for (level = 0; level < scratch.height[square]; level++) {
      piece = scratch.board[square][level];
      if (LG_COLOR_OF(piece) == LG_WHITE) limits[LG_ROLE_OF(piece)]++;
    }
  }
}

uint8_t lg_position_problems(const lg_position *position) {
  uint8_t limits[LG_ROLES];
  uint8_t counts[2][LG_ROLES];
  uint8_t marshals[2] = {0, 0};
  uint8_t problems = 0;
  uint8_t max_height = position->mode == LG_ADVANCED ? 3 : 2;
  uint8_t waiting = OTHER(position->turn);
  uint8_t square;
  uint8_t level;
  uint8_t height;
  uint8_t piece;
  uint8_t color;
  uint8_t role;
  uint8_t rank;
  /* Whether play can have just started here, which is the one way a Marshal is attacked out of its turn. */
  bool after_draft = has_draft(position->mode);

  lg_piece_limits(position->mode, limits);
  memcpy(counts, position->hands, sizeof counts);
  for (square = 0; square < LG_SQUARES; square++) {
    height = position->height[square];
    if (height > max_height) problems |= LG_PROBLEM_TOO_HIGH;
    for (level = 0; level < height && level < LG_MAX_HEIGHT; level++) {
      piece = position->board[square][level];
      color = LG_COLOR_OF(piece);
      counts[color][LG_ROLE_OF(piece)]++;
      rank = color == LG_WHITE ? lg_rank_of[square] : (uint8_t)(LG_BOARD_SIZE - 1 - lg_rank_of[square]);
      if (rank > 2) after_draft = false;
      if (LG_ROLE_OF(piece) != LG_MARSHAL) continue;
      marshals[color]++;
      if (level + 1 < height) problems |= LG_PROBLEM_MARSHAL_COVERED;
      if (level > 0 && position->mode < LG_INTERMEDIATE) problems |= LG_PROBLEM_MARSHAL_STACKED;
    }
  }
  for (color = 0; color < 2; color++) {
    if (marshals[color] != 1) problems |= LG_PROBLEM_MARSHAL_COUNT;
    if (position->hands[color][LG_MARSHAL]) problems |= LG_PROBLEM_MARSHAL_IN_HAND;
    for (role = 0; role < LG_ROLES; role++) {
      if (counts[color][role] > limits[role]) problems |= LG_PROBLEM_TOO_MANY;
      if (counts[color][role] != limits[role]) after_draft = false;
    }
  }
  if (marshals[LG_WHITE] == 1 && marshals[LG_BLACK] == 1 && !after_draft) {
    memcpy(&scratch, position, sizeof scratch);
    lg_find_marshals(&scratch);
    if (lg_marshal_attacked(&scratch, waiting)) problems |= LG_PROBLEM_WAITING_IN_CHECK;
  }
  return problems;
}

/* The mate search */

#define LIST_MAX 1024

/*
 * A position on the way, with its moves in the order the site lists them, whether or not each leaves the mover's own
 * Marshal safe: that is asked as each is tried. The attacker has `left` moves to mate in, this one included, and the
 * defender as many to hold out against.
 */
typedef struct {
  lg_position position;
  lg_move moves[LIST_MAX];
  uint16_t count;
  uint16_t at;
  uint8_t left;
  bool attacker;
} node;

static node nodes[2 * LG_MATE_DEPTH + 1];
static uint8_t open;
static bool answer;
static lg_position tried;

static uint16_t list_all(const lg_position *position, lg_move *out) {
  uint16_t count = 0;
  uint16_t more;
  uint8_t role;
  uint8_t square;
  uint8_t top;
  for (role = 0; role < LG_ROLES && count < LIST_MAX; role++) {
    if (!position->hands[position->turn][role]) continue;
    more = lg_loose_drops(position, role, out + count, (uint16_t)(LIST_MAX - count));
    count = (uint16_t)(more > LIST_MAX - count ? LIST_MAX : count + more);
  }
  for (square = 0; square < LG_SQUARES && count < LIST_MAX; square++) {
    if (!position->height[square]) continue;
    top = position->board[square][position->height[square] - 1];
    if (LG_COLOR_OF(top) != position->turn) continue;
    more = lg_loose_moves_from(position, square, out + count, (uint16_t)(LIST_MAX - count));
    count = (uint16_t)(more > LIST_MAX - count ? LIST_MAX : count + more);
  }
  return count;
}

static void push(const lg_position *position, bool attacker, uint8_t left) {
  node *next = &nodes[open++];
  memcpy(&next->position, position, sizeof next->position);
  next->count = list_all(position, next->moves);
  next->at = 0;
  next->left = left;
  next->attacker = attacker;
}

/*
 * One question: with the attacker to move, whether some attack on the Marshal forces mate within `left` moves; with the
 * defender to move, whether every reply it has loses to one. A side with no legal move has lost (docs/rules.md,
 * section 9), so the defender is mated once it has no reply.
 */
static void ask(const lg_position *position, bool attacker, uint8_t left) {
  open = 0;
  push(position, attacker, left);
}

/* Goes on answering the question asked, through at most `budget` positions, and says whether `answer` has it. */
static bool think(uint32_t *budget) {
  node *at;
  uint8_t mover;
  bool settled;
  bool value;
  bool deeper;
  while (open) {
    at = &nodes[open - 1];
    mover = at->position.turn;
    settled = at->attacker && !at->left;
    value = false;
    deeper = false;
    while (!settled && at->at < at->count) {
      if (!*budget) return false;
      (*budget)--;
      memcpy(&tried, &at->position, sizeof tried);
      lg_apply(&tried, &at->moves[at->at++]);
      if (lg_marshal_attacked(&tried, mover)) continue;
      if (at->attacker) {
        if (!lg_marshal_attacked(&tried, OTHER(mover))) continue;
        push(&tried, false, (uint8_t)(at->left - 1));
        deeper = true;
        break;
      }
      /* The defender has a reply: with no move left to the attacker, it holds. */
      if (!at->left) {
        settled = true;
        break;
      }
      push(&tried, true, at->left);
      deeper = true;
      break;
    }
    if (deeper) continue;
    /* Out of moves: the attacker found no mate, and the defender no reply that holds. */
    if (!settled) value = !at->attacker;
    open--;
    /* An attacker needs one move that works and a defender one that holds: such an answer settles the one above too. */
    while (open && nodes[open - 1].attacker == value) open--;
    if (!open) answer = value;
  }
  return true;
}

enum { FINDING, ATTACKING, DEFENDING, OVER };

static struct {
  lg_position root;
  lg_position at;
  lg_position next;
  lg_move list[LIST_MAX];
  lg_move line[LG_MATE_LINE];
  lg_move best;
  uint16_t count;
  uint16_t index;
  uint8_t length;
  uint8_t best_distance;
  uint8_t stage;
  uint8_t depth;
  uint8_t moves;
  uint8_t left;
  uint8_t within;
  uint8_t result;
  bool asked;
} mate;

/* The legal moves of the position the line has reached, in the site's order; for the attacker, only the attacks. */
static void list_legal(bool attacks) {
  uint16_t count = list_all(&mate.at, mate.list);
  uint16_t kept = 0;
  uint16_t i;
  uint8_t mover = mate.at.turn;
  for (i = 0; i < count; i++) {
    memcpy(&tried, &mate.at, sizeof tried);
    lg_apply(&tried, &mate.list[i]);
    if (lg_marshal_attacked(&tried, mover)) continue;
    if (attacks && !lg_marshal_attacked(&tried, OTHER(mover))) continue;
    mate.list[kept++] = mate.list[i];
  }
  mate.count = kept;
  mate.index = 0;
}

static void finish(uint8_t result) {
  mate.result = result;
  mate.stage = OVER;
}

uint8_t lg_mate_reach(const lg_position *position) {
  uint8_t held = 0;
  uint8_t color;
  uint8_t role;
  if (position->phase != LG_PLAY) return 0;
  for (color = 0; color < 2; color++) {
    for (role = 0; role < LG_ROLES; role++) held = (uint8_t)(held + position->hands[color][role]);
  }
  return held <= 4 ? 3 : held <= 10 ? 2 : 1;
}

void lg_mate_start(const lg_position *position, uint8_t depth) {
  memcpy(&mate.root, position, sizeof mate.root);
  mate.depth = depth > LG_MATE_DEPTH ? LG_MATE_DEPTH : depth;
  mate.length = 0;
  mate.moves = 0;
  mate.within = 1;
  mate.asked = false;
  mate.result = LG_MATE_LOOKING;
  mate.stage = FINDING;
  if (position->phase != LG_PLAY || !mate.depth) finish(LG_MATE_NONE);
}

uint8_t lg_mate_step(uint32_t positions) {
  uint8_t distance;
  while (mate.stage != OVER) {
    if (!mate.asked) {
      /* The next question: a mate within so many moves, whether an attack still forces it, or how long a reply holds. */
      if (mate.stage == FINDING) {
        ask(&mate.root, true, mate.within);
      } else if (mate.index >= mate.count) {
        /* Every reply was looked at: the one that holds out longest goes into the line, and the attacker moves again. */
        if (mate.stage == ATTACKING) {
          finish(LG_MATE_FOUND);
          continue;
        }
        mate.line[mate.length++] = mate.best;
        lg_apply(&mate.at, &mate.best);
        mate.left--;
        mate.stage = ATTACKING;
        list_legal(true);
        continue;
      } else {
        memcpy(&mate.next, &mate.at, sizeof mate.next);
        lg_apply(&mate.next, &mate.list[mate.index]);
        if (mate.stage == ATTACKING) ask(&mate.next, false, (uint8_t)(mate.left - 1));
        else ask(&mate.next, true, mate.within);
      }
      mate.asked = true;
    }
    if (!think(&positions)) return LG_MATE_LOOKING;
    mate.asked = false;
    if (mate.stage == FINDING) {
      if (answer) {
        mate.moves = mate.within;
        mate.left = mate.within;
        memcpy(&mate.at, &mate.root, sizeof mate.at);
        mate.stage = ATTACKING;
        list_legal(true);
      } else if (++mate.within > mate.depth) {
        finish(LG_MATE_NONE);
      }
    } else if (mate.stage == ATTACKING) {
      if (!answer) {
        mate.index++;
        continue;
      }
      mate.line[mate.length++] = mate.list[mate.index];
      memcpy(&mate.at, &mate.next, sizeof mate.at);
      if (mate.left > 1 && lg_has_move(&mate.at)) {
        mate.stage = DEFENDING;
        mate.within = 1;
        mate.best_distance = 0;
        list_legal(false);
      } else {
        finish(LG_MATE_FOUND);
      }
    } else if (answer || ++mate.within >= mate.left) {
      /* A reply holds for as many moves as the shortest mate after it takes, or past the moves that are left. */
      distance = answer ? mate.within : mate.left;
      if (distance > mate.best_distance) {
        mate.best = mate.list[mate.index];
        mate.best_distance = distance;
      }
      mate.index++;
      mate.within = 1;
    }
  }
  return mate.result;
}

uint8_t lg_mate_line(lg_move *line, uint8_t *moves) {
  if (mate.result != LG_MATE_FOUND) return 0;
  memcpy(line, mate.line, sizeof mate.line[0] * mate.length);
  *moves = mate.moves;
  return mate.length;
}
