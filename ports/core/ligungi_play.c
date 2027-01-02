/* SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors */
/* SPDX-License-Identifier: AGPL-3.0-or-later */

#include "ligungi_play.h"

#include <string.h>

#include "ligungi_ai.h"
#ifndef LG_NO_SEARCH
#include "ligungi_search.h"
#endif

/* The moves of the pick, made again whenever they are needed instead of kept in every game. */
static lg_move moves[LG_PLAY_MOVES];
/* The start a saved game says it had, to tell whether it is one lg_setup gives. */
static lg_position setup;

static void clear_pick(lg_play *play) {
  play->pick = LG_PICK_NONE;
  play->picked = LG_NO_SQUARE;
  play->target = LG_NO_SQUARE;
  play->choice_count = 0;
  memset(play->marks, 0, sizeof play->marks);
}

void lg_play_start(lg_play *play, const lg_position *start, uint8_t white_level, uint8_t black_level) {
  memcpy(&play->start, start, sizeof play->start);
  lg_game_start(&play->game, start);
  play->computer[LG_WHITE] = white_level;
  play->computer[LG_BLACK] = black_level;
  play->moved = false;
  play->recorded = 0;
  play->record_lost = false;
  play->study = false;
  play->thinking = false;
  clear_pick(play);
}

void lg_play_study(lg_play *play, const lg_position *position) {
  lg_play_start(play, position, 0, 0);
  play->study = true;
  play->game.outcome = LG_ONGOING;
}

void lg_play_set(lg_play *play, const lg_position *position) {
  play->thinking = false;
  memcpy(&play->game.position, position, sizeof play->game.position);
  clear_pick(play);
}

bool lg_play_person_to_move(const lg_play *play) {
  return play->game.outcome == LG_ONGOING && !play->computer[play->game.position.turn];
}

bool lg_play_computer_to_move(const lg_play *play) {
  return play->game.outcome == LG_ONGOING && play->computer[play->game.position.turn];
}

static uint16_t moves_of_pick(const lg_play *play) {
  uint16_t count;
  if (play->pick == LG_PICK_SQUARE) count = lg_moves_from(&play->game.position, play->picked, moves, LG_PLAY_MOVES);
  else if (play->pick == LG_PICK_HAND) count = lg_drops(&play->game.position, play->picked, moves, LG_PLAY_MOVES);
  else return 0;
  return count > LG_PLAY_MOVES ? LG_PLAY_MOVES : count;
}

static void mark(lg_play *play) {
  const lg_position *position = &play->game.position;
  uint16_t count = moves_of_pick(play);
  uint16_t i;
  uint8_t flag;
  memset(play->marks, 0, sizeof play->marks);
  for (i = 0; i < count; i++) {
    if (moves[i].kind == LG_DROP) flag = position->height[moves[i].to] ? LG_MARK_STACK : LG_MARK_MOVE;
    else if (LG_ACTION_OF(&moves[i]) == LG_ACT_CAPTURE) flag = LG_MARK_CAPTURE;
    else flag = LG_ACTION_OF(&moves[i]) == LG_ACT_STACK ? LG_MARK_STACK : LG_MARK_MOVE;
    if (LG_BETRAYS_OF(&moves[i])) flag |= LG_MARK_BETRAY;
    play->marks[moves[i].to] |= flag;
  }
}

static bool play_move(lg_play *play, const lg_move *move) {
  lg_rulebook parts;
  uint8_t color = play->game.position.turn;
  lg_rulebook_parts(&play->game.position, move, &parts);
  if (play->study) {
    if (!lg_is_legal(&play->game.position, move)) return false;
    lg_apply(&play->game.position, move);
  } else if (!lg_game_play(&play->game, move)) {
    return false;
  }
  memcpy(&play->last, move, sizeof play->last);
  memcpy(&play->last_parts, &parts, sizeof play->last_parts);
  play->last_color = color;
  play->moved = true;
  if (!play->study) {
    if (play->recorded < LG_PLAY_RECORD) memcpy(&play->record[play->recorded++], move, sizeof *move);
    else play->record_lost = true;
  }
  clear_pick(play);
  return true;
}

/* The pick goes to a marked square: the move is played, or the moves that go there are offered. */
static uint8_t land(lg_play *play, uint8_t square) {
  uint16_t count = moves_of_pick(play);
  uint16_t i;
  play->choice_count = 0;
  for (i = 0; i < count; i++) {
    if (moves[i].to != square || play->choice_count == LG_PLAY_CHOICES) continue;
    memcpy(&play->choices[play->choice_count++], &moves[i], sizeof moves[i]);
  }
  if (!play->choice_count) return LG_PLAY_NOTHING;
  if (play->choice_count == 1) return play_move(play, &play->choices[0]) ? LG_PLAY_MOVED : LG_PLAY_NOTHING;
  play->target = square;
  return LG_PLAY_CHOICE;
}

uint8_t lg_play_pick_square(lg_play *play, uint8_t square) {
  const lg_position *position = &play->game.position;
  bool had = play->pick != LG_PICK_NONE;
  uint8_t top;
  if (square >= LG_SQUARES) return LG_PLAY_NOTHING;
  if (play->target != LG_NO_SQUARE) {
    /* A touch outside the choice gives it up and keeps the pick. */
    play->target = LG_NO_SQUARE;
    play->choice_count = 0;
    return LG_PLAY_PICKED;
  }
  if (had && play->marks[square]) return land(play, square);
  if (!position->height[square] || (play->pick == LG_PICK_SQUARE && play->picked == square)) {
    clear_pick(play);
    return had ? LG_PLAY_PICKED : LG_PLAY_NOTHING;
  }
  clear_pick(play);
  play->pick = LG_PICK_SQUARE;
  play->picked = square;
  top = position->board[square][position->height[square] - 1];
  if (lg_play_person_to_move(play) && LG_COLOR_OF(top) == position->turn) mark(play);
  return LG_PLAY_PICKED;
}

uint8_t lg_play_pick_hand(lg_play *play, uint8_t role) {
  bool same = play->pick == LG_PICK_HAND && play->picked == role;
  bool had = play->pick != LG_PICK_NONE;
  clear_pick(play);
  if (same || role >= LG_ROLES || !lg_play_person_to_move(play) || !play->game.position.hands[play->game.position.turn][role]) {
    return had ? LG_PLAY_PICKED : LG_PLAY_NOTHING;
  }
  play->pick = LG_PICK_HAND;
  play->picked = role;
  mark(play);
  return LG_PLAY_PICKED;
}

void lg_play_unpick(lg_play *play) { clear_pick(play); }

bool lg_play_choose(lg_play *play, uint8_t index) {
  lg_move move;
  if (play->target == LG_NO_SQUARE || index >= play->choice_count) return false;
  /* Copied first: playing the move clears the choices. */
  memcpy(&move, &play->choices[index], sizeof move);
  return play_move(play, &move);
}

bool lg_play_declare_done(lg_play *play) {
  lg_move move;
  if (!lg_play_person_to_move(play) || !lg_can_declare_done(&play->game.position)) return false;
  move.kind = LG_DONE;
  move.from = 0;
  move.to = 0;
  move.detail = 0;
  return play_move(play, &move);
}

/* What the two stronger levels may look at for a move, until a port says what its machine does in time. */
static uint32_t thinking[2] = {6000, 20000};
#ifndef LG_NO_SEARCH
/* The search thinks about one position at a time: the game it is thinking for, which another game's move takes it from. */
static const lg_play *thinker;
#endif

void lg_play_thinking(uint8_t level, uint32_t nodes) {
  if (level > LG_AI_LEVELS && level <= LG_AI_LEVELS + 2) thinking[level - LG_AI_LEVELS - 1] = nodes;
}

bool lg_play_computer_think(lg_play *play, uint32_t nodes) {
  lg_move move;
  uint8_t level;
  if (!lg_play_computer_to_move(play)) return false;
  level = play->computer[play->game.position.turn];
#ifndef LG_NO_SEARCH
  if (level > LG_AI_LEVELS && play->game.position.phase == LG_PLAY) {
    int32_t score;
    uint32_t looked;
    uint8_t depth;
    if (!play->thinking || thinker != play) {
      /* A Marshal to capture or a move that mates is played at once, as at every level. */
      if (lg_ai_wins(&play->game.position, &move)) return play_move(play, &move);
      lg_search_start(&play->game, level == LG_AI_LEVELS + 1 ? LG_SEARCH_DEPTH_4 : LG_SEARCH_DEPTH_5, thinking[level > LG_AI_LEVELS + 1], (uint16_t)(lg_ai_chance() | 1));
      play->thinking = true;
      thinker = play;
    }
    if (!lg_search_step(nodes)) return false;
    play->thinking = false;
    return lg_search_best(&move, &score, &depth, &looked) && lg_is_legal(&play->game.position, &move) && play_move(play, &move);
  }
#else
  (void)nodes;
#endif
  if (!lg_ai_choose(&play->game.position, level, &move)) return false;
  return play_move(play, &move);
}

bool lg_play_computer_move(lg_play *play) {
  if (!lg_play_computer_to_move(play)) return false;
  /* A level that thinks in steps thinks its move through here; any other has played at the first call. */
  while (!lg_play_computer_think(play, 0xFFFFu)) {
    if (!play->thinking) return false;
  }
  return true;
}

bool lg_play_move(lg_play *play, const lg_move *move) { return lg_is_legal(&play->game.position, move) && play_move(play, move); }

bool lg_play_can_take_back(const lg_play *play) {
  return play->recorded && !play->record_lost && !(play->computer[LG_WHITE] && play->computer[LG_BLACK]);
}

bool lg_play_take_back(lg_play *play) {
  lg_rulebook parts;
  uint16_t kept = play->recorded;
  uint16_t i;
  if (!lg_play_can_take_back(play)) return false;
  play->thinking = false;
  /* The game is played again from its start, which also brings back what it remembered for repetitions. */
  do {
    kept--;
    lg_game_start(&play->game, &play->start);
    play->moved = false;
    for (i = 0; i < kept; i++) {
      if (i == kept - 1) {
        lg_rulebook_parts(&play->game.position, &play->record[i], &parts);
        play->last_color = play->game.position.turn;
      }
      lg_game_play(&play->game, &play->record[i]);
    }
  } while (kept && play->computer[play->game.position.turn]);
  if (kept) {
    memcpy(&play->last, &play->record[kept - 1], sizeof play->last);
    memcpy(&play->last_parts, &parts, sizeof play->last_parts);
    play->moved = true;
  }
  play->recorded = kept;
  clear_pick(play);
  return true;
}

#define SAVED_FORMAT 1
#define SAVED_HEAD 9

uint16_t lg_play_save(const lg_play *play, uint8_t *out) {
  const lg_position *start = &play->start;
  uint16_t i;
  if (play->record_lost || start->mode > LG_ADVANCED) return 0;
  lg_setup(&setup, start->mode, start->first, start->options, start->after);
  if (memcmp(&setup, start, sizeof setup) != 0) return 0;
  out[0] = SAVED_FORMAT;
  out[1] = start->mode;
  out[2] = start->first;
  out[3] = start->options;
  out[4] = start->after;
  out[5] = play->computer[LG_WHITE];
  out[6] = play->computer[LG_BLACK];
  out[7] = (uint8_t)(play->recorded & 0xFF);
  out[8] = (uint8_t)(play->recorded >> 8);
  out += SAVED_HEAD;
  for (i = 0; i < play->recorded; i++) {
    *out++ = (uint8_t)(play->record[i].kind | (play->record[i].detail << 2));
    *out++ = play->record[i].from;
    *out++ = play->record[i].to;
  }
  return (uint16_t)(SAVED_HEAD + play->recorded * 3);
}

bool lg_play_load(lg_play *play, const uint8_t *in, uint16_t size) {
  lg_move move;
  uint16_t count;
  uint16_t i;
  if (size < SAVED_HEAD || in[0] != SAVED_FORMAT) return false;
  if (in[1] > LG_ADVANCED || in[2] > LG_BLACK || in[3] > (LG_FREE_DRAFT | LG_FULL_DRAFT | LG_DONE_WITH_LAST | LG_PARTIAL_BETRAYAL) || in[4] > LG_AFTER_FINISHED_LAST) return false;
  if (in[5] > LG_PLAY_LEVELS || in[6] > LG_PLAY_LEVELS) return false;
  count = (uint16_t)(in[7] | (in[8] << 8));
  if (count > LG_PLAY_RECORD || size != SAVED_HEAD + count * 3) return false;
  lg_setup(&setup, in[1], in[2], in[3], in[4]);
  lg_play_start(play, &setup, in[5], in[6]);
  in += SAVED_HEAD;
  for (i = 0; i < count; i++, in += 3) {
    move.kind = (uint8_t)(in[0] & 0x03);
    move.detail = (uint8_t)(in[0] >> 2);
    move.from = in[1];
    move.to = in[2];
    /* Asked first: a move is only written in the rulebook's way once the rules allow it. */
    if (!lg_is_legal(&play->game.position, &move) || !play_move(play, &move)) return false;
  }
  return true;
}
