// What a game is worth to an AI player, from docs/design/3-ai.md.
#pragma once
#include "rules.hpp"

/** Beyond anything that a board can be worth. */
constexpr double WIN = 1e6;
/** Having nothing outside a zone that is about to clear. */
constexpr int ALL_DOOMED = 500;
/** What a saved power-up is worth, and to players who look ahead. */
constexpr double SAVED_VALUE = 6, SAVED_VALUE_AHEAD = 25;

/** Assumes that an opponent moves next. */
int rateBoard(const Game& game, int player);
double rateParty(const Game& game, int player, double savedValue);
double rateGame(const Game& game, int player);

/** Whether one more ball would make a cell explode. */
bool isPrimed(const Game& game, int cell);
/** From how many neighbours an opponent could take this cell on their next turn. */
int countThreats(const Game& game, int cell, int player);
