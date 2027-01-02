#include "ai.hpp"

#include "planner.hpp"
#include "scoring.hpp"
#include "search.hpp"
#include "sort.hpp"

namespace {

struct Skill {
  /** The chance of noticing each possible move. */
  double attention;
  /** How many turns to look ahead, or 0 to only compare what each move does right away. */
  int turns;
};

/** Grandmasters decide in another way, except when moving for someone else. */
constexpr Skill SKILLS[LEVEL_COUNT] = {{0.04, 0}, {0.25, 0}, {1, 0}, {1, 3}, {1, 6}, {1, 0}};
constexpr int EFFORT = 150'000;
/** For grandmasters. */
constexpr int PLAN_EFFORT = 3'000'000;
/** How closely players who look ahead check what each way of using a power-up leads to. */
constexpr int USE_TURNS = 3, USE_EFFORT = 40'000;
/** What knocking out the player being moved for is worth: a lot, but less than winning. */
constexpr double KNOCK_OUT = 1e5;
constexpr double NOTHING = -__builtin_inf();

/** A cell, player or power-up, and how good it is to choose it. */
struct Option {
  int target;
  double score;
};
using Options = List<Option, MAX_CELLS>;

double max(double a, double b) { return a > b ? a : b; }

class Player {
 public:
  Player(const Game& game, Level level, Random& random)
      : game(game), skill(SKILLS[level]), me(game.current), random(random) {}

  Choice choose() {
    const Party& party = game.party;
    if (!party.isOn || game.mover != game.current) return chooseBall();
    if (game.canPick()) return {PICK, choosePick(party.offers[me])};
    Choice use = chooseUse();
    return use.kind == PLACE ? chooseBall() : use;
  }

  Choice chooseBall() {
    // The search is about winning. Moving for someone else is about making them lose.
    if (skill.turns > 0 && game.mover == game.current)
      return {PLACE, searchMove(game, skill.turns, EFFORT, random).cell};
    CellList moves = listMoves(game);
    if (skill.attention >= 1) return {PLACE, chooseMove(game, moves)};

    CellList noticed;
    for (int cell : moves)
      if (isNoticed()) noticed.push(cell);
    int any = moves[int(random.next() * moves.count)];
    if (noticed.count == 0) noticed.push(any);
    return {PLACE, chooseMove(game, noticed)};
  }

 private:
  const Game& game;
  const Skill skill;
  const int me;
  Random& random;
  /** What happens in games that are only tried out. */
  static inline Waves waves;

  bool isNoticed() { return skill.attention >= 1 || random.next() < skill.attention; }

  /** So that the AI player does not find out what luck brings next. */
  static Game withoutSurprises(const Game& game) {
    Game imagined = game;
    imagined.party.options.zones = NO_ZONE;
    imagined.party.options.hasSpecialCells = false;
    return imagined;
  }

  static CellList listMoves(const Game& game) {
    CellList moves;
    for (int cell : game.grid->cells)
      if (game.canPlace(cell)) moves.push(cell);
    return moves;
  }

  // --- Placing a ball

  /** The best move for right now, for whoever decides it. */
  int chooseMove(const Game& game, const CellList& moves) {
    int mover = game.mover, victim = game.current;
    bool isHarmful = mover != victim;
    auto rate = [&](const Game& after) {
      double own = rateGame(after, mover);
      if (!isHarmful || own == WIN || own == -WIN) return own;
      return own - (after.isOut(victim) ? -KNOCK_OUT : rateBoard(after, victim));
    };

    const Game imagined = withoutSurprises(game);
    Options options;
    for (int cell : moves) {
      Game after = imagined;
      after.play(PLACE, cell, waves);
      double score = rate(after);
      options.push({cell, score + random.next() * 0.5});
    }
    sortByScore<MAX_CELLS>(options.items, options.count);
    if (!isHarmful) return options[0].target;

    // Whoever moves for someone else has their own turn next, so set that up.
    Option best = {NOBODY, NOTHING};
    for (int i = 0; i < options.count && i < 10; i++) {
      Option option = options[i];
      Game after = imagined;
      after.play(PLACE, option.target, waves);
      if (!after.isOver() && after.current == mover) {
        for (int cell : listMoves(after)) {
          if (!isPrimed(after, cell)) continue;
          Game next = after;
          next.play(PLACE, cell, waves);
          option.score = max(option.score, rate(next));
        }
      }
      if (option.score > best.score) best = option;
    }
    return best.target;
  }

  // --- Power-ups

  /** Whichever power-up would help more now, even if it is too late to use it this turn. */
  PowerUp choosePick(const Offer& offer) {
    bool isFirstNoticed = isNoticed(), isSecondNoticed = isNoticed();
    if (!isFirstNoticed || !isSecondNoticed) return isSecondNoticed ? offer.second : offer.first;
    double first = ratePick(offer.first);
    return ratePick(offer.second) > first ? offer.second : offer.first;
  }

  double ratePick(PowerUp powerUp) {
    Game picked = game;
    picked.play(PICK, powerUp, waves);
    picked.party.used = 0;
    double best = NOTHING;
    for (const Option& use : shortlist(picked, powerUp))
      best = max(best, foresee(tryUse(picked, powerUp, use.target)));
    return best;
  }

  /** The best power-up to use now. Placing a ball if it is better to save them. */
  Choice chooseUse() {
    Choice best = {PLACE, NOBODY};
    double bestValue = NOTHING;
    bool isCompared = false;
    for (int i = 0; i < POWER_UP_COUNT; i++) {
      PowerUp powerUp = PowerUp(i);
      if (!game.canUse(powerUp)) continue;
      Options noticed;
      for (const Option& use : shortlist(game, powerUp))
        if (isNoticed()) noticed.push(use);
      for (const Option& use : noticed) {
        if (!isCompared) bestValue = foresee(game);
        isCompared = true;
        double value = foresee(tryUse(game, powerUp, use.target));
        if (value <= bestValue) continue;
        bestValue = value;
        best = {ActionKind(USE + i), use.target};
      }
    }
    return best;
  }

  /** The most promising ways to aim a power-up, judged without looking ahead. */
  Options shortlist(const Game& game, PowerUp powerUp) {
    Options options;
    if (powerUp == SCATTER) {
      if (game.canAim(powerUp, 0)) options.push({0, 0});
      return options;
    }
    if (powerUp == GROUNDED || powerUp == SKIP_TURN) {
      // Whoever is next is the biggest danger.
      for (int i = 1; i <= game.playerCount && options.count == 0; i++) {
        int target = (me + i) % game.playerCount;
        if (game.canAim(powerUp, target)) options.push({target, 0});
      }
      return options;
    }
    for (int cell : game.grid->cells) {
      if (!game.canAim(powerUp, cell)) continue;
      double score = powerUp == SHIELD
          ? game.cells[cell].count + (countThreats(game, cell, me) > 0 ? 10 : 0)
          : rateGame(tryUse(game, powerUp, cell), me);
      options.push({cell, score + random.next() * 0.5});
    }
    sortByScore<MAX_CELLS>(options.items, options.count);
    if (options.count > 3) options.count = 3;
    return options;
  }

  /** Tries out a power-up with made-up luck. */
  Game tryUse(const Game& game, PowerUp powerUp, int target) {
    Game after = withoutSurprises(game);
    after.party.random.state = uint32_t(random.next() * 4294967296.0);
    after.play(ActionKind(USE + int(powerUp)), target, waves);
    return after;
  }

  /** How good things look after the best ball and the reply to it. */
  double foresee(const Game& game) {
    // A power-up can leave them without a move, which ends the turn.
    if (game.current != me || game.isOver()) return rateGame(game, me);
    if (skill.turns > 0) return searchMove(game, USE_TURNS, USE_EFFORT, random).score;
    Game after = withoutSurprises(game);
    for (int i = 0; i < 2 && !after.isOver(); i++)
      after.play(PLACE, chooseMove(after, listMoves(after)), waves);
    return rateGame(after, me);
  }
};

}  // namespace

Choice chooseAction(const Game& game, Level level, Random& random) {
  // Planning is about winning. Moving for someone else is about making them lose.
  if (level == GRANDMASTER && game.mover == game.current) return planAction(game, PLAN_EFFORT, random);
  return Player(game, level, random).choose();
}

int chooseMove(const Game& game, Random& random) {
  return Player(game, MEDIUM, random).chooseBall().target;
}
