#include "planner.hpp"

#include "scoring.hpp"

namespace {

/** How much better a board has to be to make winning more likely. */
constexpr double STRENGTH_WEIGHT = 0.05;
/** How much to go by what an action does right away when choosing which to look at. Higher is less. */
constexpr double PRIOR_SPREAD = 0.4;
/** Nobody looks this far ahead. */
constexpr int MAX_STEPS = 200;
/** A ball, Double, Fuse, Steal and Shield for every cell, and the rest. */
constexpr int MAX_ACTIONS = 5 * MAX_CELLS + 2 * MAX_PLAYERS + 1;

double max(double a, double b) { return a > b ? a : b; }

/** e to the power of `x`, for numbers up to 0. Close enough, and the same in every language. */
double exponential(double x) {
  double power = 1 + max(x, -700) / 1024;
  for (int i = 0; i < 10; i++) power *= power;
  return power;
}

/** How likely everyone is to win. */
struct Chances {
  double of[MAX_PLAYERS];
};

Chances estimate(const Game& game) {
  Chances chances = {};
  if (game.isOver()) {
    chances.of[game.winner] = 1;
    return chances;
  }

  const Grid& grid = *game.grid;
  const Zone& zone = game.party.zone;
  bool hasZone = zone.kind != NO_ZONE;
  bool isClearing = zone.kind == CLEAR && game.party.round < zone.closesAt;
  bool isAlive[MAX_PLAYERS];
  int strengths[MAX_PLAYERS] = {};
  for (int player = 0; player < game.playerCount; player++) isAlive[player] = !game.hasMoved[player];
  for (int cell : grid.cells) {
    int owner = game.cells[cell].owner, count = game.cells[cell].count;
    if (owner == NOBODY) continue;
    isAlive[owner] = true;
    if (isClearing && game.isInZone(cell)) continue;
    int mass = game.criticalMass(cell), threats = 0;
    // Whoever moves next can still do something about it.
    if (owner != game.current && !(hasZone && game.isWall(cell))) {
      for (int i = 0; i < grid.neighborCount[cell]; i++) {
        int next = grid.neighbors[cell][i], other = game.cells[next].owner;
        if (other == NOBODY || other == owner || !isPrimed(game, next)) continue;
        threats += !(hasZone && game.isWall(next));
      }
    }
    if (threats > 0) strengths[owner] += count - threats * (5 - mass);
    else strengths[owner] += count + 4 - mass + (count >= mass - 1 ? 2 : 0);
  }

  double best = -WIN, total = 0;
  for (int player = 0; player < game.playerCount; player++) {
    if (!isAlive[player]) continue;
    chances.of[player] = strengths[player] + rateParty(game, player, SAVED_VALUE);
    best = max(best, chances.of[player]);
  }
  for (int player = 0; player < game.playerCount; player++) {
    if (!isAlive[player]) continue;
    chances.of[player] = exponential((chances.of[player] - best) * STRENGTH_WEIGHT);
    total += chances.of[player];
  }
  for (double& chance : chances.of) chance /= total;
  return chances;
}

/** Something to do at some point ahead, and what trying it out has shown. */
struct Node {
  /** Where the actions after it start, or 0 while those are not known. */
  int first;
  int visits;
  /** The chances of `player` after it, added up over all visits. */
  float total;
  /** How promising it looked at first. Those of all actions to choose from add up to 1. */
  float prior;
  uint16_t count;
  ActionKind kind;
  uint8_t target;
  int8_t player;
};

/**
 * Plays the game on from here many times, and remembers what came of each action. The next time, it
 * tries those more often that turned out well for whoever chose them. So it looks far ahead where it
 * matters, and everyone is out for themselves.
 */
class Planner {
 public:
  Planner(const Game& game, int effort, Random& random) : game(game), random(random), effortLeft(effort) {
    static Node* memory = nullptr;
    static int capacity = 0;
    // Every node costs at least 1 effort, except for what goes over it at the end.
    int needed = effort + 2 * MAX_ACTIONS;
    if (needed > capacity) {
      memory = static_cast<Node*>(allocate(needed * sizeof(Node)));
      capacity = needed;
    }
    nodes = memory;
  }

  Choice run() {
    nodes[0] = {};
    used = 1;
    Chances chances = expand(0, game);
    const Node& root = nodes[0];
    while (effortLeft > 0 && root.count > 1 && chances.of[game.current] < 1) tryOut();

    // Before anything was tried out, or with a win at hand, what looks best right away.
    int best = root.first;
    for (int i = root.first; i < root.first + root.count; i++) {
      const Node &node = nodes[i], &other = nodes[best];
      if (node.visits > other.visits || (node.visits == other.visits && node.prior > other.prior)) best = i;
    }
    return {nodes[best].kind, nodes[best].target};
  }

 private:
  const Game& game;
  Random& random;
  int effortLeft;
  Node* nodes;
  int used;
  static inline Waves waves;

  void play(Game& game, ActionKind kind, int target) {
    game.play(kind, target, waves);
    effortLeft -= 1 + waves.exploded;
  }

  void tryOut() {
    Game state = imagine();
    int path[MAX_STEPS], steps = 0, at = 0;
    Chances chances;
    for (;;) {
      if (state.isOver() || steps == MAX_STEPS) {
        chances = estimate(state);
        break;
      }
      if (nodes[at].first == 0) {
        chances = expand(at, state);
        break;
      }
      int next = select(nodes[at], state);
      if (next < 0) {
        chances = estimate(state);
        break;
      }
      play(state, nodes[next].kind, nodes[next].target);
      path[steps++] = at = next;
    }
    nodes[0].visits++;
    for (int i = 0; i < steps; i++) {
      Node& node = nodes[path[i]];
      node.visits++;
      node.total += float(chances.of[node.player]);
    }
  }

  /** The game with other luck each time, and guessing what others have. Nobody can know either. */
  Game imagine() {
    Game state = game;
    Party& party = state.party;
    if (!party.isOn) return state;
    party.random.state = uint32_t(random.next() * 4294967296.0);
    for (int player = 0; player < game.playerCount; player++) {
      if (player == game.current) continue;
      for (PowerUp& saved : party.saved[player]) saved = PowerUp(random.draw(0, POWER_UP_COUNT - 1));
      Offer& offer = party.offers[player];
      if (!offer.isOpen) continue;
      int first = random.draw(0, POWER_UP_COUNT - 1), second = random.draw(0, POWER_UP_COUNT - 2);
      offer.first = PowerUp(first);
      offer.second = PowerUp(second + (second >= first));
    }
    return state;
  }

  /** What to try next: what went well so far, or looked promising and was not tried much. */
  int select(const Node& from, const Game& state) const {
    double total = 0;
    for (int i = from.first; i < from.first + from.count; i++) total += nodes[i].total;
    double average = from.visits > 0 ? total / from.visits : 0.5;
    double curiosity = __builtin_sqrt(double(from.visits + 1));
    double highest = -1;
    int best = -1;
    for (int i = from.first; i < from.first + from.count; i++) {
      const Node& node = nodes[i];
      // In a Party game, luck can have gone another way than when these were listed.
      if (state.party.isOn && !isAllowed(state, node)) continue;
      double value = node.visits > 0 ? double(node.total) / node.visits : average;
      value += curiosity * node.prior / (1 + node.visits);
      if (value > highest) {
        highest = value;
        best = i;
      }
    }
    return best;
  }

  static bool isAllowed(const Game& state, const Node& node) {
    if (node.player != state.current) return false;
    if (node.kind == PLACE) return state.canPlace(node.target);
    if (node.kind == PICK) {
      const Offer& offer = state.party.offers[state.current];
      return state.canPick() && (offer.first == node.target || offer.second == node.target);
    }
    PowerUp powerUp = PowerUp(node.kind - USE);
    return !state.canPick() && state.canUse(powerUp) && state.canAim(powerUp, node.target);
  }

  /** Lists what to do next and tries each once. Returns the chances after the best of them. */
  Chances expand(int at, const Game& state) {
    int first = used;
    listActions(state);
    Chances best = {};
    double chances[MAX_ACTIONS], highest = -1;
    for (int i = first; i < used; i++) {
      Game after = state;
      play(after, nodes[i].kind, nodes[i].target);
      Chances result = estimate(after);
      chances[i - first] = result.of[state.current];
      if (result.of[state.current] <= highest) continue;
      highest = result.of[state.current];
      best = result;
    }
    double total = 0;
    for (int i = 0; i < used - first; i++) {
      chances[i] = exponential((chances[i] - highest) / PRIOR_SPREAD);
      total += chances[i];
    }
    for (int i = first; i < used; i++) nodes[i].prior = float(chances[i - first] / total);
    nodes[at].first = first;
    nodes[at].count = uint16_t(used - first);
    return best;
  }

  void listActions(const Game& state) {
    auto add = [&](int kind, int target) {
      nodes[used++] = {0, 0, 0, 0, 0, ActionKind(kind), uint8_t(target), state.current};
    };
    if (state.party.isOn) {
      const Offer& offer = state.party.offers[state.current];
      if (state.canPick()) {
        add(PICK, offer.first);
        add(PICK, offer.second);
        return;
      }
      for (int i = 0; i < POWER_UP_COUNT; i++) {
        PowerUp powerUp = PowerUp(i);
        if (!state.canUse(powerUp)) continue;
        int targets = state.grid->size * state.grid->size;
        if (powerUp == SCATTER) targets = 1;
        if (powerUp == GROUNDED || powerUp == SKIP_TURN) targets = state.playerCount;
        for (int target = 0; target < targets; target++)
          if (state.canAim(powerUp, target)) add(USE + i, target);
      }
    }
    for (int cell : state.grid->cells)
      if (state.canPlace(cell)) add(PLACE, cell);
  }
};

}  // namespace

Choice planAction(const Game& game, int effort, Random& random) {
  return Planner(game, effort, random).run();
}
