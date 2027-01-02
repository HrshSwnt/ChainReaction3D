// How the strongest AI players decide, from docs/design/3-ai.md.
#pragma once
#include "ai.hpp"

/** `effort` is how many actions and explosions to try out. */
Choice planAction(const Game& game, int effort, Random& random);
