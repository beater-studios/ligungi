/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_ai.h"

#include <string.h>

#define OTHER(color) ((uint8_t)((color) ^ 1))
#define RANK_OF(square) lg_rank_of[square]
#define FILE_OF(square) lg_file_of[square]

/* Piece values of the site's shallow levels, in the order of the roles. The Marshal counts for nothing: losing it ends the game. */
static const uint16_t VALUE[LG_ROLES] = {0, 900, 600, 400, 280, 250, 230, 220, 210, 120, 300, 270, 260, 350};

/*
 * The evaluation counts in halves of the site's units, so its fractions are whole numbers: a piece on the board is
 * worth twice VALUE, a top piece gains 15% of its value per level below it (three tenths of VALUE), and a piece in hand
 * is worth 90% of one on the board (nine fifths of VALUE). Written out as tables, since an 8-bit processor multiplies
 * and divides in software.
 */
static const int16_t ON_BOARD[LG_ROLES] = {0, 1800, 1200, 800, 560, 500, 460, 440, 420, 240, 600, 540, 520, 700};
static const int16_t PER_LEVEL[LG_ROLES] = {0, 270, 180, 120, 84, 75, 69, 66, 63, 36, 90, 81, 78, 105};
static const int16_t IN_HAND[LG_ROLES] = {0, 1620, 1080, 720, 504, 450, 414, 396, 378, 216, 540, 486, 468, 630};
/* Eight per rank a top piece has advanced, as a shift. */
#define PER_RANK_SHIFT 3
#define ATTACKING_MARSHAL 80
#define MARSHAL_ATTACKED_AFTER_REPLY 300
#define WON 32767

/* Level 2 and 3 weigh every move on the board but only some placements, drawn at random. */
#define PLACEMENTS_WEIGHED 24

/*
 * How often players place each piece in a draft, in hundredths per piece of the kind (Advanced games on the site,
 * December 2026): the Generals mostly stay in hand, the Soldiers and Fortresses mostly go down.
 */
static const uint8_t ARMY[LG_ROLES] = {0, 20, 19, 23, 64, 36, 51, 47, 77, 91, 45, 30, 33, 39};

/* The rank of its own three a piece is placed on by preference: 2 is the front. */
static const uint8_t DRAFT_RANK[LG_ROLES] = {0, 1, 1, 1, 2, 2, 0, 0, 2, 2, 1, 1, 1, 0};

/* The draft ends once between this many pieces are down, the Marshal included, drawn again at each turn. */
#define PLACED_LEAST 14
#define PLACED_MOST 19
/* What the side moving first after the draft may win at once, at most, for the draft to be ended. */
#define EXPOSURE_LIMIT 150
#define MARSHAL_AT_RISK 5000
#define REPAIRS_TRIED 30

/* What a move comes from: the roles in hand, the squares of the board, then a declared done. */
#define SOURCES (LG_ROLES + LG_SQUARES + 1)

static lg_move moves[LG_AI_MOVES];
static lg_move replies[LG_AI_MOVES];
static lg_position after;
static lg_position leaf;
static uint16_t random_state = 0xACE1;

void lg_ai_seed(uint16_t seed) { random_state = seed ? seed : 0xACE1; }

static uint16_t next_random(void) {
  random_state ^= (uint16_t)(random_state << 7);
  random_state ^= (uint16_t)(random_state >> 9);
  random_state ^= (uint16_t)(random_state << 8);
  return random_state;
}

static uint16_t random_below(uint16_t limit) { return limit ? (uint16_t)(next_random() % limit) : 0; }

static void copy_move(lg_move *to, const lg_move *from) {
  to->kind = from->kind;
  to->from = from->from;
  to->to = from->to;
  to->detail = from->detail;
}

/* The legal moves of one source, at most LG_AI_MOVES of them. */
static uint16_t moves_of(const lg_position *position, uint8_t source, lg_move *out) {
  uint16_t count;
  if (source < LG_ROLES) {
    count = lg_drops(position, source, out, LG_AI_MOVES);
  } else if (source < LG_ROLES + LG_SQUARES) {
    count = lg_moves_from(position, (uint8_t)(source - LG_ROLES), out, LG_AI_MOVES);
  } else {
    if (!lg_can_declare_done(position)) return 0;
    out[0].kind = LG_DONE;
    out[0].from = 0;
    out[0].to = 0;
    out[0].detail = 0;
    return 1;
  }
  return count > LG_AI_MOVES ? LG_AI_MOVES : count;
}

static uint8_t top_of(const lg_position *position, uint8_t square) {
  uint8_t height = position->height[square];
  return height ? position->board[square][height - 1] : LG_NO_PIECE;
}

static uint8_t relative_rank(uint8_t square, uint8_t color) {
  return color == LG_WHITE ? RANK_OF(square) : (uint8_t)(LG_BOARD_SIZE - 1 - RANK_OF(square));
}

int16_t lg_ai_evaluate(const lg_position *position, uint8_t color) {
  int16_t score = 0;
  int16_t value;
  uint8_t square;
  uint8_t level;
  uint8_t piece;
  uint8_t role;
  uint8_t side;
  uint8_t held;
  for (square = 0; square < LG_SQUARES; square++) {
    for (level = 0; level < position->height[square]; level++) {
      piece = position->board[square][level];
      role = LG_ROLE_OF(piece);
      value = ON_BOARD[role];
      /* Only the top piece acts: height gives it reach, and it is worth more the further it has advanced. */
      if (level == position->height[square] - 1) {
        if (level) value = (int16_t)(value + PER_LEVEL[role]);
        if (level > 1) value = (int16_t)(value + PER_LEVEL[role]);
        if (role != LG_MARSHAL) value = (int16_t)(value + (relative_rank(square, LG_COLOR_OF(piece)) << PER_RANK_SHIFT));
      }
      score = (int16_t)(LG_COLOR_OF(piece) == color ? score + value : score - value);
    }
  }
  for (side = LG_WHITE; side <= LG_BLACK; side++) {
    for (role = 0; role < LG_ROLES; role++) {
      for (held = position->hands[side][role]; held; held--) score = (int16_t)(side == color ? score + IN_HAND[role] : score - IN_HAND[role]);
    }
  }
  if (position->phase == LG_PLAY && lg_marshal_attacked(position, OTHER(color))) score = (int16_t)(score + ATTACKING_MARSHAL);
  return score;
}

static bool takes_marshal(const lg_position *position, const lg_move *move) {
  return move->kind == LG_MOVE && LG_ACTION_OF(move) == LG_ACT_CAPTURE && LG_ROLE_OF(top_of(position, move->to)) == LG_MARSHAL;
}

static void play_on(lg_position *board, const lg_position *position, const lg_move *move) {
  memcpy(board, position, sizeof *board);
  lg_apply(board, move);
}

/*
 * One walk over every legal move for what all the levels need first: a Marshal to capture, a move that mates, one move
 * drawn at random, and how many placements there are. Returns how many moves there are.
 */
static uint16_t first_look(const lg_position *position, uint8_t level, lg_move *out, bool *decided, uint16_t *placements) {
  uint8_t enemy = OTHER(position->turn);
  uint8_t source;
  uint16_t count;
  uint16_t i;
  uint16_t total = 0;
  *decided = false;
  *placements = 0;
  for (source = 0; source < SOURCES; source++) {
    count = moves_of(position, source, moves);
    if (source < LG_ROLES) *placements = (uint16_t)(*placements + count);
    for (i = 0; i < count; i++) {
      total++;
      if (takes_marshal(position, &moves[i])) {
        copy_move(out, &moves[i]);
        *decided = true;
        return total;
      }
      if (level > 1 && !*decided) {
        play_on(&after, position, &moves[i]);
        if (lg_marshal_attacked(&after, enemy) && !lg_has_move(&after)) {
          copy_move(out, &moves[i]);
          *decided = true;
          continue;
        }
      }
      /* Each move replaces the one kept with a chance of one in how many were seen: every move is as likely. */
      if (!*decided && random_below(total) == 0) copy_move(out, &moves[i]);
    }
  }
  return total;
}

/* Whether a placement is among those weighed this turn. */
static bool weighed(const lg_move *move, uint16_t placements) {
  return move->kind != LG_DROP || placements <= PLACEMENTS_WEIGHED || random_below(placements) < PLACEMENTS_WEIGHED;
}

/*
 * About how many placements there are, without making them: the free squares and own towers up to the furthest own
 * piece, for every role in hand. Only used to weigh about PLACEMENTS_WEIGHED of them.
 */
static uint16_t placements_about(const lg_position *position) {
  uint8_t color = position->turn;
  uint8_t roles = 0;
  uint8_t squares = 0;
  uint8_t frontier = 0;
  uint8_t square;
  uint8_t role;
  uint8_t top;
  for (role = 0; role < LG_ROLES; role++) roles = (uint8_t)(roles + (position->hands[color][role] ? 1 : 0));
  if (!roles) return 0;
  for (square = 0; square < LG_SQUARES; square++) {
    top = top_of(position, square);
    if (top != LG_NO_PIECE && LG_COLOR_OF(top) == color && relative_rank(square, color) > frontier) frontier = relative_rank(square, color);
  }
  for (square = 0; square < LG_SQUARES; square++) {
    top = top_of(position, square);
    if (relative_rank(square, color) <= frontier && (top == LG_NO_PIECE || LG_COLOR_OF(top) == color)) squares++;
  }
  return (uint16_t)(roles * squares);
}

/*
 * Level 2 in one walk over the moves: a Marshal to capture is taken at once, a move that mates is kept unless a
 * Marshal turns up, and otherwise the move that leaves the best position, with a little chance in it.
 */
static bool choose_greedy(const lg_position *position, lg_move *out) {
  uint8_t color = position->turn;
  uint8_t enemy = OTHER(color);
  uint16_t placements = placements_about(position);
  int16_t best = -WON;
  int16_t score;
  uint8_t source;
  uint16_t count;
  uint16_t i;
  bool any = false;
  bool mates = false;
  for (source = 0; source < SOURCES; source++) {
    count = moves_of(position, source, moves);
    for (i = 0; i < count; i++) {
      if (takes_marshal(position, &moves[i])) {
        copy_move(out, &moves[i]);
        return true;
      }
      if (mates) continue;
      if (!any) copy_move(out, &moves[i]);
      any = true;
      play_on(&after, position, &moves[i]);
      if (lg_marshal_attacked(&after, enemy) && !lg_has_move(&after)) {
        copy_move(out, &moves[i]);
        mates = true;
        continue;
      }
      if (!weighed(&moves[i], placements)) continue;
      score = lg_has_move(&after) ? (int16_t)(lg_ai_evaluate(&after, color) + (int16_t)random_below(40)) : WON;
      if (score > best) {
        best = score;
        copy_move(out, &moves[i]);
      }
    }
  }
  return any;
}

/* The worst the opponent's answer leaves a move, stopping once it is no better than `floor`, which is already had. */
static int16_t worst_after(uint8_t color, int16_t floor) {
  int16_t worst = WON;
  int16_t score;
  uint8_t pass;
  uint8_t source;
  uint8_t ordering;
  uint16_t count;
  uint16_t i;
  bool any = false;
  /* The opponent's moves on the board are weighed, and its placements only when it has no other move. */
  for (pass = 0; pass < 2 && !any; pass++) {
    for (source = pass ? 0 : LG_ROLES; source < (pass ? LG_ROLES : LG_ROLES + LG_SQUARES); source++) {
      count = moves_of(&after, source, replies);
      /* Captures first: they are the answers most likely to settle the question early. */
      for (ordering = 0; ordering < 2; ordering++) {
        for (i = 0; i < count; i++) {
          if ((replies[i].kind == LG_MOVE && LG_ACTION_OF(&replies[i]) == LG_ACT_CAPTURE) == (ordering != 0)) continue;
          any = true;
          play_on(&leaf, &after, &replies[i]);
          score = lg_ai_evaluate(&leaf, color);
          if (lg_marshal_attacked(&leaf, color)) score = (int16_t)(score - MARSHAL_ATTACKED_AFTER_REPLY);
          if (score < worst) worst = score;
          if (worst <= floor) return worst;
        }
      }
    }
  }
  return worst;
}

static void choose_two_deep(const lg_position *position, uint16_t placements, lg_move *out) {
  uint8_t color = position->turn;
  int16_t best = -WON;
  int16_t score;
  uint8_t source;
  uint16_t count;
  uint16_t i;
  for (source = 0; source < SOURCES; source++) {
    count = moves_of(position, source, moves);
    for (i = 0; i < count; i++) {
      if (!weighed(&moves[i], placements)) continue;
      play_on(&after, position, &moves[i]);
      if (!lg_has_move(&after)) {
        copy_move(out, &moves[i]);
        return;
      }
      score = worst_after(color, best);
      if (score < WON - 20) score = (int16_t)(score + (int16_t)random_below(20));
      if (score > best) {
        best = score;
        copy_move(out, &moves[i]);
      }
    }
  }
}

/* The squares the top piece of `from` could capture on, by asking the rules for its moves as if it were its turn. */
static uint16_t captures_from(lg_position *board, uint8_t from, uint8_t color, lg_move *out) {
  uint16_t count;
  uint16_t kept = 0;
  uint16_t i;
  board->turn = color;
  count = lg_moves_from(board, from, out, LG_AI_MOVES);
  if (count > LG_AI_MOVES) count = LG_AI_MOVES;
  for (i = 0; i < count; i++) {
    if (LG_ACTION_OF(&out[i]) == LG_ACT_CAPTURE) copy_move(&out[kept++], &out[i]);
  }
  return kept;
}

/*
 * What the side moving first after the draft wins at once if `color` ended the draft with this board: its best single
 * capture, or more than any army when the Marshal can be captured. Nothing when `color` moves first itself, as it
 * answers what is open.
 */
static uint16_t exposure(const lg_position *position, uint8_t color) {
  uint8_t enemy = OTHER(color);
  uint8_t finished_first = position->done & (1 << enemy) ? enemy : color;
  uint8_t starter = position->first;
  uint16_t best = 0;
  uint16_t gain;
  uint16_t count;
  uint16_t i;
  uint8_t from;
  uint8_t level;
  uint8_t target;
  uint8_t attacker;
  if (position->after == LG_AFTER_SECOND) starter = OTHER(position->first);
  if (position->after == LG_AFTER_FINISHED_FIRST) starter = finished_first;
  if (position->after == LG_AFTER_FINISHED_LAST) starter = OTHER(finished_first);
  if (starter == color) return 0;

  memcpy(&leaf, position, sizeof leaf);
  leaf.phase = LG_PLAY;
  leaf.done = 0x03;
  if (lg_marshal_attacked(&leaf, color)) return MARSHAL_AT_RISK;
  for (from = 0; from < LG_SQUARES; from++) {
    attacker = top_of(&leaf, from);
    if (attacker == LG_NO_PIECE || LG_COLOR_OF(attacker) != enemy) continue;
    count = captures_from(&leaf, from, enemy, replies);
    for (i = 0; i < count; i++) {
      target = replies[i].to;
      gain = 0;
      for (level = 0; level < leaf.height[target]; level++) {
        if (LG_COLOR_OF(leaf.board[target][level]) == color) gain = (uint16_t)(gain + VALUE[LG_ROLE_OF(leaf.board[target][level])]);
      }
      if (gain > best) best = gain;
    }
  }
  return best;
}

/* A square of the player's own three ranks with nothing on it, on `rank` by preference; LG_NO_SQUARE when all are taken. */
static uint8_t empty_square(const lg_position *position, uint8_t color, uint8_t rank) {
  uint8_t chosen = LG_NO_SQUARE;
  uint8_t seen = 0;
  uint8_t pass;
  uint8_t square;
  for (pass = 0; pass < 2 && chosen == LG_NO_SQUARE; pass++) {
    for (square = 0; square < LG_SQUARES; square++) {
      if (position->height[square] || relative_rank(square, color) > 2) continue;
      if (!pass && relative_rank(square, color) != rank) continue;
      seen++;
      if (random_below(seen) == 0) chosen = square;
    }
  }
  return chosen;
}

/* A piece drawn by how often players place it and how many of it are in hand, on a free square of its preferred rank. */
static bool placement(const lg_position *position, lg_move *out) {
  uint8_t color = position->turn;
  const uint8_t *hand = position->hands[color];
  uint16_t total = 0;
  uint16_t draw;
  uint8_t role;
  uint8_t square;
  for (role = 0; role < LG_ROLES; role++) total = (uint16_t)(total + ARMY[role] * hand[role]);
  if (!total) return false;
  draw = random_below(total);
  for (role = 0; role < LG_ROLES; role++) {
    if (draw < (uint16_t)(ARMY[role] * hand[role])) break;
    draw = (uint16_t)(draw - ARMY[role] * hand[role]);
  }
  square = empty_square(position, color, DRAFT_RANK[role]);
  if (square == LG_NO_SQUARE) return false;
  out->kind = LG_DROP;
  out->from = role;
  out->to = square;
  out->detail = LG_DETAIL(LG_ACT_MOVE, 0, false);
  return true;
}

/* The placement that leaves the least open, of a few drawn at random, when one leaves less than `open`. */
static bool repair(const lg_position *position, uint16_t open, lg_move *out) {
  uint8_t color = position->turn;
  lg_move tried;
  uint16_t left;
  uint8_t i;
  bool found = false;
  for (i = 0; i < REPAIRS_TRIED; i++) {
    if (!placement(position, &tried)) break;
    play_on(&after, position, &tried);
    left = exposure(&after, color);
    if (left >= open) continue;
    open = left;
    copy_move(out, &tried);
    found = true;
    if (open <= EXPOSURE_LIMIT) break;
  }
  return found;
}

static bool choose_placement(const lg_position *position, lg_move *out) {
  uint8_t color = position->turn;
  const uint8_t *hand = position->hands[color];
  uint8_t placed = 0;
  uint8_t in_hand = 0;
  uint8_t square;
  uint8_t level;
  uint8_t role;
  uint8_t seen = 0;
  uint16_t open;
  bool ready;
  bool with_last = (position->options & LG_DONE_WITH_LAST) && !(position->options & LG_FULL_DRAFT);

  if (hand[LG_MARSHAL]) {
    /* The Marshal goes on the back rank, on one of the three central files. */
    out->kind = LG_DROP;
    out->from = LG_MARSHAL;
    out->to = LG_NO_SQUARE;
    out->detail = LG_DETAIL(LG_ACT_MOVE, 0, false);
    for (square = 0; square < LG_SQUARES; square++) {
      if (relative_rank(square, color) != 0 || FILE_OF(square) < 3 || FILE_OF(square) > 5 || position->height[square]) continue;
      seen++;
      if (random_below(seen) == 0) out->to = square;
    }
    if (out->to == LG_NO_SQUARE) out->to = empty_square(position, color, 0);
    return out->to != LG_NO_SQUARE;
  }

  for (square = 0; square < LG_SQUARES; square++) {
    for (level = 0; level < position->height[square]; level++) {
      if (LG_COLOR_OF(position->board[square][level]) == color) placed++;
    }
  }
  for (role = 0; role < LG_ROLES; role++) in_hand = (uint8_t)(in_hand + hand[role]);
  /* With done declared on a placement, that placement counts as down too. */
  ready = placed + (with_last ? 1 : 0) >= PLACED_LEAST + random_below(PLACED_MOST - PLACED_LEAST + 1);

  if (ready && lg_can_declare_done(position)) {
    /* Done waits until little is left open; a placement that closes it comes first. */
    open = exposure(position, color);
    if (in_hand && open > EXPOSURE_LIMIT && repair(position, open, out)) return true;
    out->kind = LG_DONE;
    out->from = 0;
    out->to = 0;
    out->detail = 0;
    return true;
  }
  if (!placement(position, out)) return false;
  /* The placement that empties the hand ends the draft by itself and takes no done. */
  if (ready && with_last && in_hand > 1) out->detail = LG_DETAIL(LG_ACT_MOVE, 0, true);
  return true;
}

bool lg_ai_wins(const lg_position *position, lg_move *out) {
  uint16_t placements;
  bool decided;
  return position->phase == LG_PLAY && first_look(position, 2, out, &decided, &placements) && decided;
}

uint16_t lg_ai_chance(void) { return next_random(); }

bool lg_ai_choose(const lg_position *position, uint8_t level, lg_move *out) {
  uint16_t placements;
  uint16_t total;
  bool decided;
  if (position->phase == LG_DRAFT && choose_placement(position, out) && lg_is_legal(position, out)) return true;
  if (level == 2 && position->phase == LG_PLAY) return choose_greedy(position, out);
  total = first_look(position, position->phase == LG_DRAFT ? 1 : level, out, &decided, &placements);
  if (!total) return false;
  if (decided || level <= 1 || position->phase == LG_DRAFT) return true;
  choose_two_deep(position, placements, out);
  return true;
}
