/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_search.h"

#include <string.h>

#define OTHER(color) ((uint8_t)((color) ^ 1))

/* More than any score, and still a number that can be turned around. */
#define INFINITE INT32_C(0x3FFFFFFF)
#define WIN LG_SEARCH_WIN
/* Captures and betrayals keep being looked at past the depth asked for, up to this many moves. */
#define QUIESCENCE_DEPTH 3
/* A capture is left out there when even winning the piece outright would stay this far below what is already had. */
#define DELTA_MARGIN INT32_C(200000)
/* What a Marshal still under attack where the look ends costs. */
#define STILL_ATTACKED INT32_C(300000)
/* The placements kept at each position below the first when the Marshal is safe. */
#define INNER_DROPS 10

/* The moves of a position one after another: the deepest look, the captures after it, and the one that ends them. */
#define PLIES (LG_SEARCH_DEPTH + QUIESCENCE_DEPTH + 1)
/* The most moves kept of a position below the first, of the first one, and of any position before they are chosen. */
#define LIST_MAX 320
#define ROOT_MAX 768
#define ALL_MAX 1024

/* The site's values of the pieces (VALUE of eval.ts), which order the moves, in the order of the roles. */
static const int16_t VALUE[LG_ROLES] = {0, 900, 600, 400, 280, 250, 230, 220, 210, 120, 300, 270, 260, 350};
/* Its tuned weights (DEFAULT_WEIGHTS), which weigh a position: a piece on the board and one in hand. */
static const int16_t ON_BOARD[LG_ROLES] = {0, 576, 477, 310, 229, 186, 218, 232, 257, 107, 210, 194, 143, 207};
static const int16_t IN_HAND[LG_ROLES] = {0, 1147, 531, 616, 361, 291, 247, 460, 379, 163, 400, 595, 361, 72};
/* A top piece is worth this many thousandths more of itself a level it stands above the first. */
#define HEIGHT 337
#define ADVANCE (-INT32_C(1000))
#define FRONTIER (-INT32_C(31000))
#define STEPPING (-INT32_C(14000))
#define ESCAPES INT32_C(39000)
#define ZONE (-INT32_C(32000))
#define MOBILITY INT32_C(17000)

typedef struct {
  lg_position position;
  lg_move moves[LIST_MAX];
  uint16_t count;
  uint16_t next;
  int32_t alpha;
  int32_t beta;
  int32_t best;
  int32_t stand;
  int8_t depth;
  uint8_t qdepth;
  /* Past the depth asked for, where only captures and betrayals are looked at. */
  bool quiet;
  bool danger;
  /* The position after the move being looked at was put among the seen ones, and comes out of them after it. */
  bool keyed;
} frame;

static frame stack[PLIES + 1];

static struct {
  lg_position position;
  lg_move moves[ROOT_MAX];
  int32_t scores[ROOT_MAX];
  uint16_t count;
  uint16_t next;
  uint16_t leading;
  int32_t alpha;
  bool keyed;
  uint8_t depth;
  uint8_t max_depth;
  uint32_t nodes;
  uint32_t max_nodes;
  /* Where the look is: 0 at the first position, choosing its next move, and above it the position being looked at. */
  uint8_t ply;
  /* The position one move further was weighed: `value` is what it is worth to whoever moves there. */
  bool have;
  int32_t value;
  bool out;
  bool done;
  bool known;
  lg_move best;
  int32_t best_score;
  uint8_t best_depth;
  /* The positions of the game so far and of the line being looked at, by their keys. */
  uint32_t seen[LG_HISTORY + PLIES + 1];
  uint16_t seen_count;
  lg_move killers[PLIES + 1][2];
  uint8_t killer_count[PLIES + 1];
} search;

/* Where moves are listed and put in order before a position keeps the ones it will look at. */
static lg_move all[ALL_MAX];
static lg_move ordered[ALL_MAX];
static int32_t keys[ALL_MAX];
static lg_move dropped[ALL_MAX];
static int32_t drop_keys[ALL_MAX];
static lg_position scratch;

static uint8_t top_of(const lg_position *position, uint8_t square) {
  return position->height[square] ? position->board[square][position->height[square] - 1] : LG_NO_PIECE;
}

static uint8_t relative_rank(uint8_t square, uint8_t color) {
  return color == LG_WHITE ? lg_rank_of[square] : (uint8_t)(LG_BOARD_SIZE - 1 - lg_rank_of[square]);
}

int32_t lg_search_evaluate(const lg_position *position) {
  uint8_t squares[LG_REACH_MAX];
  uint8_t marshal_reach[2][LG_REACH_MAX];
  uint8_t marshal_reached[2] = {0, 0};
  static uint8_t reached[2][LG_SQUARES];
  int32_t mobility[2] = {0, 0};
  int32_t zone[2] = {0, 0};
  int32_t escapes[2] = {0, 0};
  int32_t frontier[2] = {-1, -1};
  int32_t score = 0;
  int32_t value;
  uint8_t mover = position->turn;
  uint8_t other = OTHER(mover);
  uint8_t square;
  uint8_t level;
  uint8_t height;
  uint8_t piece;
  uint8_t color;
  uint8_t role;
  uint8_t rank;
  uint8_t count;
  uint8_t front;
  uint8_t enemy_marshal;
  uint8_t i;
  int8_t files;
  int8_t ranks;
  memset(reached, 0, sizeof reached);
  for (square = 0; square < LG_SQUARES; square++) {
    height = position->height[square];
    if (!height) continue;
    for (level = 0; level < height; level++) {
      piece = position->board[square][level];
      color = LG_COLOR_OF(piece);
      role = LG_ROLE_OF(piece);
      value = ON_BOARD[role] * INT32_C(1000);
      if (level == height - 1) {
        /* Only the top piece acts: height makes it stronger, and its rank, its tower and what is ahead of it count. */
        value += (int32_t)ON_BOARD[role] * HEIGHT * level;
        rank = relative_rank(square, color);
        if (role != LG_MARSHAL) value += rank * ADVANCE;
        if (rank > frontier[color]) frontier[color] = rank;
        if (color == LG_WHITE ? square + LG_BOARD_SIZE < LG_SQUARES : square >= LG_BOARD_SIZE) {
          front = color == LG_WHITE ? (uint8_t)(square + LG_BOARD_SIZE) : (uint8_t)(square - LG_BOARD_SIZE);
          if (position->height[front] && position->height[front] < height && LG_COLOR_OF(top_of(position, front)) == color) value += STEPPING;
        }
      }
      score += color == mover ? value : -value;
    }
    /* What the top piece reaches, whatever stands there: how much its side moves, and how near the other Marshal. */
    piece = position->board[square][height - 1];
    color = LG_COLOR_OF(piece);
    count = lg_reach(position, square, squares);
    mobility[color] += count;
    enemy_marshal = position->marshal[OTHER(color)];
    for (i = 0; i < count; i++) {
      reached[color][squares[i]] = 1;
      if (enemy_marshal == LG_NO_SQUARE) continue;
      files = (int8_t)((int8_t)lg_file_of[squares[i]] - (int8_t)lg_file_of[enemy_marshal]);
      ranks = (int8_t)((int8_t)lg_rank_of[squares[i]] - (int8_t)lg_rank_of[enemy_marshal]);
      if (files >= -1 && files <= 1 && ranks >= -1 && ranks <= 1) zone[OTHER(color)]++;
    }
    if (LG_ROLE_OF(piece) == LG_MARSHAL) {
      memcpy(marshal_reach[color], squares, count);
      marshal_reached[color] = count;
    }
  }
  /* The squares a Marshal can step to that nothing of the other side reaches. With no Marshal on top, none is counted. */
  for (color = 0; color < 2; color++) {
    if (position->marshal[color] == LG_NO_SQUARE) {
      zone[color] = 0;
      continue;
    }
    for (i = 0; i < marshal_reached[color]; i++) {
      square = marshal_reach[color][i];
      if (!reached[OTHER(color)][square] && (!position->height[square] || LG_COLOR_OF(top_of(position, square)) == color)) escapes[color]++;
    }
  }
  score += FRONTIER * (frontier[mover] - frontier[other]);
  for (role = 0; role < LG_ROLES; role++) score += ((int32_t)position->hands[mover][role] - position->hands[other][role]) * IN_HAND[role] * INT32_C(1000);
  score += ESCAPES * (escapes[mover] - escapes[other]) + ZONE * (zone[mover] - zone[other]) + MOBILITY * (mobility[mover] - mobility[other]);
  return score;
}

static bool same_move(const lg_move *a, const lg_move *b) { return a->kind == b->kind && a->from == b->from && a->to == b->to && a->detail == b->detail; }

static bool is_capture(const lg_move *move) { return move->kind == LG_MOVE && LG_ACTION_OF(move) == LG_ACT_CAPTURE; }

static uint8_t betrayed(const lg_move *move) {
  uint8_t levels = move->kind == LG_DONE ? 0 : LG_BETRAYS_OF(move);
  return (uint8_t)((levels & 1) + ((levels >> 1) & 1) + ((levels >> 2) & 1));
}

/* A move after which no earlier position can come back is not one of these: only moving and stacking are. */
static bool is_reversible(const lg_move *move) { return move->kind == LG_MOVE && LG_ACTION_OF(move) != LG_ACT_CAPTURE && !betrayed(move); }

static bool captures_marshal(const lg_position *position, const lg_move *move) {
  return is_capture(move) && LG_ROLE_OF(top_of(position, move->to)) == LG_MARSHAL;
}

/* What a capture of a tower takes: every piece of the other side there, not only the top one. */
static int32_t captured(const lg_position *position, uint8_t square, const int16_t *values) {
  int32_t value = 0;
  uint8_t level;
  for (level = 0; level < position->height[square]; level++) {
    if (LG_COLOR_OF(position->board[square][level]) != position->turn) value += values[LG_ROLE_OF(position->board[square][level])];
  }
  return value;
}

/* The material a capture or a betrayal wins at once, the betrayed pieces counted roughly. */
static int32_t gain(const lg_position *position, const lg_move *move) {
  int32_t value = 0;
  uint8_t levels = move->kind == LG_DONE ? 0 : LG_BETRAYS_OF(move);
  uint8_t level;
  if (is_capture(move)) value += captured(position, move->to, ON_BOARD);
  for (level = 0; level < LG_MAX_HEIGHT; level++) {
    if (levels & (1 << level)) value += 2 * ON_BOARD[LG_ROLE_OF(position->board[move->to][level])];
  }
  return value * INT32_C(1000);
}

/* Higher first: captures of valuable pieces by cheap ones, then betrayals. Nothing for any other move. */
static int32_t tactical_score(const lg_position *position, const lg_move *move) {
  int32_t score = 0;
  if (is_capture(move)) score += 10 * captured(position, move->to, VALUE) - VALUE[LG_ROLE_OF(top_of(position, move->from))] + INT32_C(100000);
  if (betrayed(move)) score += INT32_C(50000) + INT32_C(200) * betrayed(move);
  return score;
}

/* Placements that reach further and build higher towers first, cheap pieces before valuable ones: in hundredths. */
static int32_t drop_score(const lg_position *position, const lg_move *move) {
  return relative_rank(move->to, position->turn) * INT32_C(1000) + position->height[move->to] * INT32_C(1500) - VALUE[move->from];
}

/*
 * The moves of the side to move into `all`, whether or not they leave its Marshal safe, in the order the site lists
 * them: the placements role by role, then the moves of each tower. With `every` unset the plain placements are left
 * out, and only those that betray are kept: most positions look at ten placements or none, and listing hundreds of
 * them to keep those would be most of the work (best_drops finds the ten without the list).
 */
static uint16_t generate(const lg_position *position, bool every) {
  uint16_t count = 0;
  uint16_t more;
  uint16_t i;
  uint16_t kept;
  uint8_t role;
  uint8_t square;
  for (role = every ? 0 : LG_TACTICIAN; role < LG_ROLES && count < ALL_MAX; role++) {
    if (!position->hands[position->turn][role]) continue;
    more = lg_loose_drops(position, role, all + count, (uint16_t)(ALL_MAX - count));
    more = (uint16_t)(more > ALL_MAX - count ? ALL_MAX - count : more);
    if (!every) {
      for (i = 0, kept = 0; i < more; i++) {
        if (betrayed(&all[count + i])) all[count + kept++] = all[count + i];
      }
      more = kept;
    }
    count = (uint16_t)(count + more);
  }
  for (square = 0; square < LG_SQUARES && count < ALL_MAX; square++) {
    if (!position->height[square] || LG_COLOR_OF(top_of(position, square)) != position->turn) continue;
    more = lg_loose_moves_from(position, square, all + count, (uint16_t)(ALL_MAX - count));
    count = (uint16_t)(more > ALL_MAX - count ? ALL_MAX : count + more);
  }
  return count;
}

/* Puts one more in a list kept from the highest key down, after those of the same key. */
static void insert(lg_move *list, int32_t *list_keys, uint16_t count, const lg_move *move, int32_t key) {
  uint16_t at = count;
  while (at > 0 && list_keys[at - 1] < key) {
    list[at] = list[at - 1];
    list_keys[at] = list_keys[at - 1];
    at--;
  }
  list[at] = *move;
  list_keys[at] = key;
}

/*
 * The moves in the order they are looked at, into `ordered`: captures and betrayals, then the moves that cut a line
 * short before at this depth, then the other moves of the board, then the most promising placements, as many as
 * `drop_limit`. Returns how many.
 */
static uint16_t order(const lg_position *position, const lg_move *moves, uint16_t count, uint8_t ply, uint16_t drop_limit) {
  uint16_t board = 0;
  uint16_t drops = 0;
  uint16_t i;
  int32_t key;
  int32_t tactical;
  uint8_t killer;
  for (i = 0; i < count; i++) {
    tactical = tactical_score(position, &moves[i]);
    if (moves[i].kind == LG_DROP && !tactical) {
      key = drop_score(position, &moves[i]);
      if (drops < drop_limit) {
        insert(dropped, drop_keys, drops, &moves[i], key);
        drops++;
      } else if (drop_limit && key > drop_keys[drops - 1]) {
        insert(dropped, drop_keys, (uint16_t)(drops - 1), &moves[i], key);
      }
      continue;
    }
    key = tactical;
    if (!tactical) {
      for (killer = 0; killer < search.killer_count[ply] && !same_move(&search.killers[ply][killer], &moves[i]); killer++) {}
      if (killer < search.killer_count[ply]) key = INT32_C(10000) - killer;
    }
    insert(ordered, keys, board, &moves[i], key);
    board++;
  }
  memcpy(ordered + board, dropped, drops * sizeof dropped[0]);
  return (uint16_t)(board + drops);
}

/*
 * The most promising plain placements of a position, into `dropped`, as `order` would keep them out of the whole
 * list: every role in hand can go on the same squares, so the squares are asked for once and each role is weighed on
 * each of them, in the order the list would have them. Returns how many.
 */
static uint16_t best_drops(const lg_position *position) {
  static uint8_t targets[LG_SQUARES];
  static int32_t target_keys[LG_SQUARES];
  lg_move move;
  uint16_t listed;
  uint16_t drops = 0;
  uint16_t i;
  int32_t key;
  uint8_t count = 0;
  uint8_t role;
  for (role = 0; role < LG_ROLES && !position->hands[position->turn][role]; role++) {}
  if (role == LG_ROLES) return 0;
  listed = lg_loose_drops(position, role, ordered, ALL_MAX);
  for (i = 0; i < listed && i < ALL_MAX && count < LG_SQUARES; i++) {
    if (betrayed(&ordered[i])) continue;
    targets[count] = ordered[i].to;
    target_keys[count++] = relative_rank(ordered[i].to, position->turn) * INT32_C(1000) + position->height[ordered[i].to] * INT32_C(1500);
  }
  move.kind = LG_DROP;
  move.detail = LG_DETAIL(LG_ACT_MOVE, 0, false);
  for (; role < LG_ROLES; role++) {
    if (!position->hands[position->turn][role]) continue;
    move.from = role;
    for (i = 0; i < count; i++) {
      key = target_keys[i] - VALUE[role];
      if (drops == INNER_DROPS && key <= drop_keys[drops - 1]) continue;
      move.to = targets[i];
      if (drops < INNER_DROPS) drops++;
      insert(dropped, drop_keys, (uint16_t)(drops - 1), &move, key);
    }
  }
  return drops;
}

static bool leaves_marshal_safe(const lg_position *position, const lg_move *move) {
  memcpy(&scratch, position, sizeof scratch);
  lg_apply(&scratch, move);
  return !lg_marshal_attacked(&scratch, position->turn);
}

/* The moves of `all` a position under attack keeps: every one that leaves its Marshal safe, placements included. */
static uint16_t evasions(frame *f, uint16_t count, uint8_t ply) {
  uint16_t listed = order(&f->position, all, count, ply, ALL_MAX);
  uint16_t kept = 0;
  uint16_t i;
  for (i = 0; i < listed && kept < LIST_MAX; i++) {
    if (leaves_marshal_safe(&f->position, &ordered[i])) f->moves[kept++] = ordered[i];
  }
  return kept;
}

static bool tick(void) {
  search.nodes++;
  if (search.max_nodes && search.nodes >= search.max_nodes) search.out = true;
  return !search.out;
}

/*
 * A position comes to be looked at, with what it is asked already in its place. It says whether it is weighed at
 * once, its worth then in `search.value`, or has moves to be looked at one by one.
 */
static bool open(uint8_t ply) {
  frame *f = &stack[ply];
  int32_t lost = -(WIN - ply * INT32_C(1000));
  uint16_t count;
  uint16_t listed;
  uint16_t drops;
  uint16_t i;
  if (!tick()) return true;
  if (!f->quiet && f->depth <= 0) {
    f->quiet = true;
    f->qdepth = 0;
    if (!tick()) return true;
  }
  /* Under attack every placement may be the move that saves: only then is the whole list made. */
  f->danger = lg_marshal_attacked(&f->position, f->position.turn);
  count = generate(&f->position, f->danger);
  /* A move that exposed its own Marshal is not looked for before it is played: the reply that captures it ends the line. */
  for (i = 0; i < count; i++) {
    if (captures_marshal(&f->position, &all[i])) {
      search.value = WIN - ply * INT32_C(1000);
      return true;
    }
  }
  f->next = 0;
  f->keyed = false;
  if (!f->quiet) {
    if (f->danger) {
      f->count = evasions(f, count, ply);
    } else {
      drops = best_drops(&f->position);
      listed = order(&f->position, all, count, ply, 0);
      if (listed + drops > LIST_MAX) listed = (uint16_t)(LIST_MAX - drops);
      memcpy(f->moves, ordered, listed * sizeof ordered[0]);
      memcpy(f->moves + listed, dropped, drops * sizeof dropped[0]);
      f->count = (uint16_t)(listed + drops);
    }
    if (!f->count) {
      search.value = lost;
      return true;
    }
    f->best = -INFINITE;
    return false;
  }
  if (f->danger) {
    /* With the Marshal under attack, standing still is no choice: every reply is tried, while there is depth for it. */
    if (f->qdepth >= QUIESCENCE_DEPTH) {
      search.value = lg_search_evaluate(&f->position) - STILL_ATTACKED;
      return true;
    }
    f->count = evasions(f, count, ply);
    f->best = lost;
    return false;
  }
  f->stand = lg_search_evaluate(&f->position);
  if (f->stand >= f->beta || f->qdepth >= QUIESCENCE_DEPTH) {
    search.value = f->stand;
    return true;
  }
  if (f->stand > f->alpha) f->alpha = f->stand;
  f->count = 0;
  for (i = 0; i < count && f->count < LIST_MAX; i++) {
    if (!is_capture(&all[i]) && !betrayed(&all[i])) continue;
    insert(f->moves, keys, f->count, &all[i], tactical_score(&f->position, &all[i]));
    f->count++;
  }
  f->best = f->alpha;
  return false;
}

/*
 * The position after a move, in the place of the one to look at next. Coming back to a position of the game or of
 * this line is a draw, as repeating makes no progress: it says no then, and the position is not looked at.
 */
static bool enter(const lg_position *from, const lg_move *move, frame *child, bool *keyed) {
  uint32_t key;
  uint16_t i;
  memcpy(&child->position, from, sizeof child->position);
  lg_apply(&child->position, move);
  *keyed = false;
  if (!is_reversible(move)) return true;
  key = lg_position_key(&child->position);
  for (i = 0; i < search.seen_count; i++) {
    if (search.seen[i] == key) return false;
  }
  search.seen[search.seen_count++] = key;
  *keyed = true;
  return true;
}

static void leave(bool *keyed) {
  if (*keyed) search.seen_count--;
  *keyed = false;
}

/* A position is weighed: its worth goes back to the one it was reached from. */
static void close(int32_t value) {
  search.value = value;
  search.have = true;
  search.ply--;
}

static void add_killer(uint8_t ply, const lg_move *move) {
  if (search.killer_count[ply] && same_move(&search.killers[ply][0], move)) return;
  search.killers[ply][1] = search.killers[ply][0];
  search.killers[ply][0] = *move;
  if (search.killer_count[ply] < 2) search.killer_count[ply]++;
}

/* Every move of the first position was looked at to this depth: the best is kept, and the next depth starts from it. */
static void end_depth(void) {
  lg_move move;
  int32_t score;
  uint16_t i;
  uint16_t at;
  search.best = search.moves[search.leading];
  search.best_score = search.alpha;
  search.best_depth = search.depth;
  if (search.alpha >= WIN - INT32_C(100000) || search.alpha <= -(WIN - INT32_C(100000)) || search.depth >= search.max_depth) {
    search.done = true;
    return;
  }
  /* The best moves of this depth come first in the next one, those as good as each other in the order they had. */
  for (i = 1; i < search.count; i++) {
    move = search.moves[i];
    score = search.scores[i];
    for (at = i; at > 0 && search.scores[at - 1] < score; at--) {
      search.moves[at] = search.moves[at - 1];
      search.scores[at] = search.scores[at - 1];
    }
    search.moves[at] = move;
    search.scores[at] = score;
  }
  search.depth++;
  search.alpha = -INFINITE;
  search.next = 0;
  search.leading = ROOT_MAX;
}

/* One step of the look: what a position one move further was worth is taken in, or the next move is gone into. */
static void advance(void) {
  frame *f;
  frame *child;
  const lg_move *move;
  int32_t score;
  if (search.out) {
    /* Out of positions in the middle of a depth: its scores do not compare with the last one finished, so they only count when none was. */
    if (!search.best_depth && search.leading < search.count) {
      search.best = search.moves[search.leading];
      search.best_score = search.alpha;
    }
    search.done = true;
    return;
  }
  if (!search.ply) {
    if (search.have) {
      search.have = false;
      leave(&search.keyed);
      score = -search.value;
      search.scores[search.next - 1] = score;
      if (score > search.alpha) {
        search.alpha = score;
        search.leading = (uint16_t)(search.next - 1);
      }
      return;
    }
    if (search.next >= search.count) {
      end_depth();
      return;
    }
    child = &stack[1];
    if (!enter(&search.position, &search.moves[search.next++], child, &search.keyed)) {
      search.value = 0;
      search.have = true;
      return;
    }
    child->quiet = false;
    child->depth = (int8_t)(search.depth - 1);
    child->alpha = -INFINITE;
    child->beta = -search.alpha;
    if (open(1)) search.have = true;
    else search.ply = 1;
    return;
  }
  f = &stack[search.ply];
  if (search.have) {
    search.have = false;
    leave(&f->keyed);
    score = -search.value;
    if (score > f->best) f->best = score;
    if (f->quiet) {
      if (f->best >= f->beta) close(f->best);
      return;
    }
    if (score > f->alpha) f->alpha = score;
    if (f->alpha >= f->beta) {
      /* Only the quiet moves of the board, the ones looked for among those that cut a line short. */
      move = &f->moves[f->next - 1];
      if (move->kind == LG_MOVE && !is_capture(move) && !betrayed(move)) add_killer(search.ply, move);
      close(f->best);
    }
    return;
  }
  while (f->next < f->count) {
    move = &f->moves[f->next++];
    if (f->quiet && !f->danger && f->stand + gain(&f->position, move) + DELTA_MARGIN <= f->alpha) continue;
    child = &stack[search.ply + 1];
    if (!enter(&f->position, move, child, &f->keyed)) {
      search.value = 0;
      search.have = true;
      return;
    }
    child->quiet = f->quiet;
    child->alpha = -f->beta;
    if (f->quiet) {
      child->qdepth = (uint8_t)(f->qdepth + 1);
      child->beta = -(f->alpha > f->best ? f->alpha : f->best);
    } else {
      child->depth = (int8_t)(f->depth - 1);
      child->beta = -f->alpha;
    }
    if (open((uint8_t)(search.ply + 1))) search.have = true;
    else search.ply++;
    return;
  }
  close(f->best);
}

void lg_search_start(const lg_game *game, uint8_t max_depth, uint32_t max_nodes, uint16_t seed) {
  const lg_position *position = &game->position;
  lg_move move;
  uint16_t count;
  uint16_t legal = 0;
  uint16_t i;
  uint16_t other;
  uint8_t enemy = OTHER(position->turn);
  bool had_marshal = position->marshal[enemy] != LG_NO_SQUARE;
  memset(&search, 0, sizeof search);
  memcpy(&search.position, position, sizeof search.position);
  search.max_nodes = max_nodes;
  search.leading = ROOT_MAX;
  search.alpha = -INFINITE;
  search.depth = 1;
  /* The positions the game came through since its last capture or placement, this one among them. */
  memcpy(search.seen, game->seen, game->seen_count * sizeof game->seen[0]);
  search.seen_count = game->seen_count;
  if (!search.seen_count) search.seen[search.seen_count++] = lg_position_key(position);
  /* The legal moves: the ones that do not leave the mover's Marshal to be captured, or that capture the other one. */
  count = generate(position, true);
  for (i = 0; i < count; i++) {
    memcpy(&scratch, position, sizeof scratch);
    lg_apply(&scratch, &all[i]);
    if ((had_marshal && scratch.marshal[enemy] == LG_NO_SQUARE) || !lg_marshal_attacked(&scratch, position->turn)) all[legal++] = all[i];
  }
  if (!legal) {
    search.done = true;
    return;
  }
  /* Shuffled before they are put in order, which keeps equal moves as they come: so they vary from game to game. */
  for (i = (uint16_t)(legal - 1); seed && i > 0; i--) {
    seed ^= (uint16_t)(seed << 7);
    seed ^= (uint16_t)(seed >> 9);
    seed ^= (uint16_t)(seed << 8);
    other = (uint16_t)(seed % (i + 1));
    move = all[i];
    all[i] = all[other];
    all[other] = move;
  }
  count = order(position, all, legal, 0, ALL_MAX);
  search.count = count < ROOT_MAX ? count : ROOT_MAX;
  memcpy(search.moves, ordered, search.count * sizeof ordered[0]);
  search.best = search.moves[0];
  search.known = true;
  if (max_depth > LG_SEARCH_DEPTH) max_depth = LG_SEARCH_DEPTH;
  /* A forced move needs no thinking: one look gives it a score. */
  search.max_depth = legal == 1 || !max_depth ? 1 : max_depth;
}

bool lg_search_step(uint32_t nodes) {
  uint32_t until = search.nodes + nodes;
  while (!search.done && search.nodes < until) advance();
  return search.done;
}

bool lg_search_best(lg_move *move, int32_t *score, uint8_t *depth, uint32_t *nodes) {
  *move = search.best;
  *score = search.best_score;
  *depth = search.best_depth;
  *nodes = search.nodes;
  return search.known;
}
