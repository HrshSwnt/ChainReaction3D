// What an AI player does, from docs/design/3-ai.md.
#pragma once
#include "rules.hpp"

enum Level : uint8_t { VERY_EASY, EASY, MEDIUM, HARD, VERY_HARD, GRANDMASTER, LEVEL_COUNT };

struct Choice {
  ActionKind kind;
  int target;
};

/**
 * What an AI player does next with its turn. In a Party game that can be picking or using a
 * power-up, after which it is still its turn. Only for games that are not over.
 */
Choice chooseAction(const Game& game, Level level, Random& random);

/** The best cell for right now, without using power-ups or looking ahead. */
int chooseMove(const Game& game, Random& random);
