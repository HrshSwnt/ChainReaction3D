// Looks ahead for the current player, from docs/design/3-ai.md.
#pragma once
#include "rules.hpp"

constexpr int MOST_TURNS = 6;

struct RatedMove {
  /** -1 if they cannot move. */
  int cell;
  double bonus, score;
};

/** `effort` is how many balls and explosions to try before settling for the best move so far. */
RatedMove searchMove(const Game& game, int turns, int effort, Random& random);
