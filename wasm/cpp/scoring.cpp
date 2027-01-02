#include "scoring.hpp"

bool isPrimed(const Game& game, int cell) {
  return game.cells[cell].count >= game.criticalMass(cell) - 1;
}

int countThreats(const Game& game, int cell, int player) {
  if (game.isWall(cell)) return 0;
  int threats = 0;
  for (int i = 0; i < game.grid->neighborCount[cell]; i++) {
    int next = game.grid->neighbors[cell][i];
    int owner = game.cells[next].owner;
    threats += owner != NOBODY && owner != player && isPrimed(game, next) && !game.isWall(next);
  }
  return threats;
}

int rateBoard(const Game& game, int player) {
  const Zone& zone = game.party.zone;
  bool isClearing = zone.kind == CLEAR && game.party.round < zone.closesAt;
  bool isAllDoomed = isClearing;
  int score = 0;
  for (int cell : game.grid->cells) {
    int owner = game.cells[cell].owner, count = game.cells[cell].count;
    if (owner == NOBODY || (isClearing && game.isInZone(cell))) continue;
    if (owner != player) {
      score -= count;
      continue;
    }
    isAllDoomed = false;
    int mass = game.criticalMass(cell), threats = countThreats(game, cell, player);
    if (threats > 0) score += count - threats * (5 - mass);
    else score += count + 4 - mass + (isPrimed(game, cell) ? 2 : 0);
  }
  return isAllDoomed ? score - ALL_DOOMED : score;
}

double rateParty(const Game& game, int player, double savedValue) {
  const Party& party = game.party;
  if (!party.isOn) return 0;
  // A full bar is as good as a saved power-up if there is room for it.
  bool isFull = party.offers[player].isOpen;
  int powerUps = party.saved[player].count + isFull;
  int room = party.options.stackSize > 0 ? party.options.stackSize : 1;
  double score = (powerUps < room ? powerUps : room) * savedValue;
  for (const Crate& crate : party.crates)
    if (crate.isLocked && game.cells[crate.cell].owner == player) score += 5;
  return isFull ? score : score + party.points[player] * 0.25;
}

double rateGame(const Game& game, int player) {
  if (game.winner == player) return WIN;
  if (game.isOut(player)) return -WIN;
  return rateBoard(game, player) + rateParty(game, player, SAVED_VALUE);
}
