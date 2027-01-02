// A game and everything that was done in it, for undoing and for the score.
#pragma once
#include "rules.hpp"

struct PlayedAction {
  ActionKind kind;
  int8_t mover;
  int16_t target;
};

/** What someone gets for a finished game, and what they did in it that can earn an award. */
struct Score {
  int points, wins, chain, captures;
  /** The smallest percentage of the balls that the winner ever fell back to, or -1. */
  int comeback;
};

struct Session {
  Game first;
  Game game;
  Log<PlayedAction> log;
  Waves waves;

  void begin();
  bool play(ActionKind kind, int target);
  /** Goes back to before the last thing that a person did. `people` has a bit for each of them. */
  bool undo(uint32_t people);
  /** Plays the whole game again. Only for games that are over. */
  void findScores(Score* scores) const;

 private:
  bool hasHint() const;
  int countHints(int player) const;
};
