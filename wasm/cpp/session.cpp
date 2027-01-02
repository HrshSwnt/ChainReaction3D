#include "session.hpp"

void Session::begin() {
  first = game;
  log.count = 0;
  waves.clear();
}

bool Session::play(ActionKind kind, int target) {
  if (kind == HINT && hasHint()) return false;
  int8_t mover = game.mover;
  if (!game.play(kind, target, waves)) return false;
  log.push({kind, mover, int16_t(target)});
  return true;
}

/** A hint lasts until whoever asked for it has placed their ball. */
bool Session::hasHint() const {
  for (int i = log.count - 1; i >= 0; i--) {
    const PlayedAction& played = log.items[i];
    if (played.mover != game.mover || played.kind < HINT) return false;
    if (played.kind == HINT) return true;
  }
  return false;
}

int Session::countHints(int player) const {
  int hints = 0;
  for (int i = 0; i < log.count; i++)
    hints += log.items[i].kind == HINT && log.items[i].mover == player;
  return hints;
}

bool Session::undo(uint32_t people) {
  int last = log.count - 1;
  while (last >= 0 && (log.items[last].kind == HINT || !(people >> log.items[last].mover & 1))) last--;
  if (last < 0) return false;

  int mover = log.items[last].mover;
  int hints = countHints(mover);
  log.count = last;
  game = first;
  for (int i = 0; i < last; i++) game.play(log.items[i].kind, log.items[i].target, waves);
  waves.clear();
  // Otherwise undoing would give them endless hints.
  if (hints > countHints(mover)) play(HINT, 0);
  return true;
}

void Session::findScores(Score* scores) const {
  // Reused, because a log never gives its memory back.
  static Waves waves;
  Game game = first;
  int count = game.playerCount;
  bool wasOut[MAX_PLAYERS] = {};
  double lowest[MAX_PLAYERS];
  for (int player = 0; player < count; player++) {
    scores[player] = {0, 0, 0, 0, -1};
    lowest[player] = 1;
  }

  for (int i = 0; i < log.count; i++) {
    // The balls are the current player's, even if the next one decides where they go.
    Score& score = scores[game.current];
    game.play(log.items[i].kind, log.items[i].target, waves);
    if (waves.exploded > score.chain) score.chain = waves.exploded;
    score.captures += waves.captured + (log.items[i].kind == int(USE) + int(STEAL));

    int outBefore = 0, alive = 0, total = 0;
    int balls[MAX_PLAYERS];
    bool hasEveryoneMoved = true;
    for (int player = 0; player < count; player++) outBefore += wasOut[player];
    for (int player = 0; player < count; player++) {
      bool isOut = game.isOut(player);
      if (isOut && !wasOut[player]) scores[player].points = outBefore;
      wasOut[player] = isOut;
      balls[player] = game.countBalls(player);
      total += balls[player];
      alive += !isOut;
      hasEveryoneMoved = hasEveryoneMoved && game.hasMoved[player];
    }
    // Before everyone has had a turn, the first few balls say nothing about who is ahead.
    if (!hasEveryoneMoved) continue;
    for (int player = 0; player < count; player++) {
      double share = double(balls[player]) / total;
      if (!wasOut[player] && share * alive < 0.5 && share < lowest[player]) lowest[player] = share;
    }
  }

  if (game.winner == NOBODY) return;
  Score& best = scores[game.winner];
  best.points = count - 1;
  best.wins = 1;
  double part = lowest[game.winner];
  int percent = int(part * 100 + 0.5);
  if (part < 1) best.comeback = percent > 1 ? percent : 1;
}
