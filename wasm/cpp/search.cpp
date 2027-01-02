#include "search.hpp"

#include "scoring.hpp"
#include "sort.hpp"

namespace {

constexpr double INFINITE = __builtin_inf();

double max(double a, double b) { return a > b ? a : b; }
double min(double a, double b) { return a < b ? a : b; }

/** The board boiled down to what the search needs, because it goes through many thousands. */
struct Node {
  int32_t balls[MAX_PLAYERS];
  bool hasMoved[MAX_PLAYERS];
  int8_t owners[MAX_CELLS];
  uint8_t counts[MAX_CELLS];
  /** How many balls make it explode. */
  int8_t masses[MAX_CELLS];
  /** What the number over a special cell is at. 0 for normal cells. */
  uint8_t specialsLeft[MAX_CELLS];
};

/** Whose turn it is at some point ahead. */
struct Turn {
  int player, round, turnsLeft;
  /** Whether everyone who moved so far did so for the first time since the start. */
  bool isFirstRound;
};

struct RankedCell {
  int cell, score;
};

class Search {
 public:
  Search(const Game& game, int effort);
  RatedMove run(int turns, Random& random);

 private:
  const Game& game;
  const Grid& grid;
  const Party& party;
  const Zone& zone;
  const int me, playerCount;
  int effortLeft;
  /** One board for each turn ahead, used over and over. */
  Node nodes[MOST_TURNS + 1];
  int8_t shieldedBy[MAX_CELLS];
  bool inZone[MAX_CELLS], isBlock[MAX_CELLS];
  /** In which wave of all those so far a ball last reached a cell. */
  uint32_t touchedIn[MAX_CELLS] = {};
  uint32_t waveNumber = 0;
  /** Balls each player has outside a wall, while there is one. */
  int outside[MAX_PLAYERS];

  double judge(int turn, const Turn& next, int depth, double low, double high);
  double lookAhead(int turn, const Turn& now, int depth, double low, double high);
  CellList listMoves(int turn, const Turn& now, int depth);

  /** For the last turn to try: rates moves that set nothing off by what their ball changes. */
  struct QuietRater {
    Search& search;
    Node& node;
    const Turn now;
    Turn always;
    int base = 0, ratedPlayer = NOBODY, ratedRound = 0;

    QuietRater(Search& search, Node& node, const Turn& now);
    int rate(int cell);
  };

  void play(int turn, int cell, const Turn& now);
  void wearDown(Node& node, int cell) const;
  void countOutside(const Node& node);
  void takeFrozenBalls(Node& node, int player);
  bool isShielded(int cell, int owner, int player) const;

  Turn passTurn(Node& node, Turn now) const;
  void clearZone(Node& node) const;
  bool canPlace(const Node& node, const Turn& now, int cell) const;
  bool canMove(const Node& node, const Turn& now) const;
  bool isAlive(const Node& node, int player) const;
  int getNext(const Node& node, int player) const;

  bool isClosedIn(int round) const;
  bool isWallIn(int round) const { return zone.kind != CLOSED && isClosedIn(round); }
  bool isClearingIn(int round) const { return zone.kind == CLEAR && round < zone.closesAt; }
  static bool isQuiet(const Node& node, int cell) { return node.counts[cell] + 1 < node.masses[cell]; }

  double rate(const Node& node, int player, int next, int round) const;
  int rateCells(const Node& node, int player, int next, int round) const;
  int rateCell(const Node& node, int cell, int player, int next, int round) const;
  int rateBall(Node& node, int cell, int mover, int player, int next, int round) const;
  int rateAround(const Node& node, int cell, bool isOwn, int player, int next, int round) const;
};

Search::Search(const Game& game, int effort)
    : game(game), grid(*game.grid), party(game.party), zone(party.zone), me(game.current),
      playerCount(game.playerCount), effortLeft(effort) {
  Node& start = nodes[0];
  start = {};
  for (int player = 0; player < playerCount; player++) start.hasMoved[player] = game.hasMoved[player];
  for (int cell : grid.cells) {
    const Cell& from = game.cells[cell];
    start.owners[cell] = from.owner;
    start.counts[cell] = from.count;
    start.masses[cell] = game.criticalMass(cell);
    start.specialsLeft[cell] = from.special == NORMAL ? 0 : from.left;
    if (from.owner != NOBODY) start.balls[from.owner] += from.count;
    isBlock[cell] = from.special == BLOCK;
    inZone[cell] = zone.kind != NO_ZONE && game.isInZone(cell);
    shieldedBy[cell] = NOBODY;
  }
  for (const Shield& shield : party.shields) shieldedBy[shield.cell] = shield.player;
}

RatedMove Search::run(int turns, Random& random) {
  const Turn start = {me, party.round, party.isOn ? party.turnsLeft : playerCount, true};
  List<RatedMove, MAX_CELLS> moves;
  static Waves waves;
  for (int cell : grid.cells) {
    if (!game.canPlace(cell)) continue;
    play(0, cell, start);
    double bonus = 0;
    if (party.isOn) {
      Game after = game;
      after.play(PLACE, cell, waves);
      bonus = rateParty(after, me, SAVED_VALUE_AHEAD);
    }
    bonus += random.next() * 0.5;
    moves.push({cell, bonus, rate(nodes[1], me, NOBODY, start.round) + bonus});
  }
  if (moves.count == 0) return {NOBODY, 0, 0};
  sortByScore<MAX_CELLS>(moves.items, moves.count);
  if (moves.count == 1) return moves[0];

  RatedMove best = moves[0];
  int alive = 0;
  for (int player = 0; player < playerCount; player++) alive += isAlive(nodes[0], player);
  // One-on-one, it is misleading to stop before the other player has answered.
  int step = alive == 2 ? 2 : 1;
  for (int depth = 2; depth <= turns && __builtin_fabs(best.score) < WIN / 2; depth += step) {
    double highest = -INFINITE;
    for (RatedMove& move : moves) {
      play(0, move.cell, start);
      Turn next = passTurn(nodes[1], start);
      double value = judge(1, next, depth - 1, highest - move.bonus, INFINITE);
      // What was not finished says nothing. The best so far is still the best.
      if (effortLeft <= 0) return best;
      move.score = value + move.bonus;
      if (move.score > highest) {
        highest = move.score;
        best = move;
      }
    }
    sortByScore<MAX_CELLS>(moves.items, moves.count);
  }
  return best;
}

/** What the board after `turn` turns is worth, with `depth` turns left to try. */
double Search::judge(int turn, const Turn& next, int depth, double low, double high) {
  const Node& node = nodes[turn];
  // Sooner is better for a win, and later for a loss.
  if (!isAlive(node, me)) return turn - WIN;
  if (getNext(node, me) == me) return WIN - turn;
  if (depth == 0) return rate(node, me, next.player, next.round);
  return lookAhead(turn, next, depth, low, high);
}

/** The same while the game goes on. Stops once `low` or `high` is clearly out of reach. */
double Search::lookAhead(int turn, const Turn& now, int depth, double low, double high) {
  Node& node = nodes[turn];
  bool isMe = now.player == me;
  bool canRateQuiet = depth == 1 && !isClearingIn(now.round);
  QuietRater quiet(*this, node, now);
  double value = isMe ? -INFINITE : INFINITE;
  for (int cell : listMoves(turn, now, depth)) {
    if (effortLeft <= 0) break;
    double result;
    if (canRateQuiet && isQuiet(node, cell)) {
      result = quiet.rate(cell);
    } else {
      play(turn, cell, now);
      Turn next = passTurn(nodes[turn + 1], now);
      result = judge(turn + 1, next, depth - 1, low, high);
    }
    if (isMe) low = max(low, value = max(value, result));
    else high = min(high, value = min(value, result));
    if (low >= high) break;
  }
  // Without any effort left, nothing was tried.
  bool isTried = value != INFINITE && value != -INFINITE;
  return isTried ? value : rate(node, me, now.player, now.round);
}

// --- Moves that set nothing off

Search::QuietRater::QuietRater(Search& search, Node& node, const Turn& now)
    : search(search), node(node), now(now), always(now) {
  // Without zones, skipped turns and blocks, who is next does not depend on the move.
  if (!search.party.isOn) always = search.passTurn(node, now);
}

int Search::QuietRater::rate(int cell) {
  Turn next = always;
  int player = now.player;
  if (search.party.isOn) {
    int8_t owner = node.owners[cell];
    bool hadMoved = node.hasMoved[player];
    node.owners[cell] = player;
    node.counts[cell]++;
    node.balls[player]++;
    node.hasMoved[player] = true;
    next = search.passTurn(node, now);
    node.owners[cell] = owner;
    node.counts[cell]--;
    node.balls[player]--;
    node.hasMoved[player] = hadMoved;
  }
  search.effortLeft--;
  if (ratedPlayer != next.player || ratedRound != next.round) {
    base = search.rateCells(node, search.me, next.player, next.round);
    ratedPlayer = next.player;
    ratedRound = next.round;
  }
  return base + search.rateBall(node, cell, player, search.me, next.player, next.round);
}

/** What a ball that sets nothing off adds to `rateCells` for `player`. */
int Search::rateBall(Node& node, int cell, int mover, int player, int next, int round) const {
  bool isOwn = mover == player;
  // An opponent's ball only matters to the cells around it once its cell is about to explode.
  if (!isOwn && node.counts[cell] + 2 < node.masses[cell]) return -1;
  int8_t owner = node.owners[cell];
  int before = rateAround(node, cell, isOwn, player, next, round);
  node.owners[cell] = mover;
  node.counts[cell]++;
  int after = rateAround(node, cell, isOwn, player, next, round);
  node.owners[cell] = owner;
  node.counts[cell]--;
  return after - before;
}

int Search::rateAround(const Node& node, int cell, bool isOwn, int player, int next, int round) const {
  int score = rateCell(node, cell, player, next, round);
  if (isOwn) return score;
  for (int i = 0; i < grid.neighborCount[cell]; i++)
    score += rateCell(node, grid.neighbors[cell][i], player, next, round);
  return score;
}

/** A player's moves, the most promising first so that the rest can often be left out. */
CellList Search::listMoves(int turn, const Turn& now, int depth) {
  Node& node = nodes[turn];
  CellList options, quiet;
  for (int cell : grid.cells)
    if (canPlace(node, now, cell)) (isQuiet(node, cell) ? quiet : options).push(cell);
  for (int cell : quiet) options.push(cell);
  // At the end, trying a move out costs no more than sorting it.
  if (depth == 1) return options;

  bool isSimple = !isClearingIn(now.round);
  int base = isSimple ? rateCells(node, now.player, NOBODY, now.round) : 0;
  RankedCell ranked[MAX_CELLS];
  for (int i = 0; i < options.count; i++) {
    int cell = options[i];
    ranked[i].cell = cell;
    if (isSimple && isQuiet(node, cell)) {
      effortLeft--;
      ranked[i].score = base + rateBall(node, cell, now.player, now.player, NOBODY, now.round);
    } else {
      play(turn, cell, now);
      ranked[i].score = rate(nodes[turn + 1], now.player, NOBODY, now.round);
    }
  }
  sortByScore<MAX_CELLS>(ranked, options.count);
  for (int i = 0; i < options.count; i++) options[i] = ranked[i].cell;
  return options;
}

// --- Playing

/** Places a ball on the board after `turn` turns, and writes the result to the next one. */
void Search::play(int turn, int cell, const Turn& now) {
  Node& node = nodes[turn + 1];
  node = nodes[turn];
  int player = now.player;
  node.hasMoved[player] = true;
  node.owners[cell] = player;
  node.counts[cell]++;
  node.balls[player]++;
  effortLeft--;
  if (node.counts[cell] < node.masses[cell]) return;

  bool isWall = isWallIn(now.round);
  if (isWall) countOutside(node);
  // What is left to capture. Anyone with nothing outside a wall cannot be knocked out.
  int others = 0;
  for (int other = 0; other < playerCount; other++)
    if (other != player) others += isWall && outside[other] ? outside[other] : node.balls[other];

  CellList full, touched;
  auto touch = [&](int at) {
    if (touchedIn[at] == waveNumber) return;
    touchedIn[at] = waveNumber;
    touched.push(at);
  };
  full.push(cell);
  while (full.count > 0 && others > 0) {
    touched.clear();
    waveNumber++;
    for (int from : full) {
      effortLeft--;
      int sent = grid.neighborCount[from], count = node.counts[from];
      // An unstable cell makes up for the ball it is short of.
      int left = count > sent ? count - sent : 0;
      node.balls[player] += left + sent - count;
      node.counts[from] = left;
      if (left == 0) node.owners[from] = NOBODY;
      wearDown(node, from);
      touch(from);
    }
    for (int from : full) {
      for (int i = 0; i < grid.neighborCount[from]; i++) {
        int to = grid.neighbors[from][i];
        int owner = node.owners[to];
        bool isStopped = isWall && inZone[to];
        bool isBlocked = isBlock[to] && node.specialsLeft[to] > 0;
        bool isTaken = owner != player && owner != NOBODY;
        if (isStopped || isBlocked || (now.isFirstRound && isTaken && isShielded(to, owner, player))) {
          node.balls[player]--;
          if (isBlocked && !isStopped) wearDown(node, to);
          continue;
        }
        if (isTaken) {
          int count = node.counts[to];
          node.balls[owner] -= count;
          node.balls[player] += count;
          others -= count;
        }
        node.owners[to] = player;
        node.counts[to]++;
        touch(to);
      }
    }
    full.clear();
    for (int at : touched)
      if (node.counts[at] >= node.masses[at]) full.push(at);
  }
  if (isWall && zone.kind == FREEZE) takeFrozenBalls(node, player);
}

void Search::wearDown(Node& node, int cell) const {
  if (node.specialsLeft[cell] > 0 && --node.specialsLeft[cell] == 0)
    node.masses[cell] = grid.neighborCount[cell];
}

void Search::countOutside(const Node& node) {
  for (int& balls : outside) balls = 0;
  for (int cell : grid.cells)
    if (node.owners[cell] != NOBODY && !inZone[cell]) outside[node.owners[cell]] += node.counts[cell];
}

/** Needs `outside` to be what it was before the move. */
void Search::takeFrozenBalls(Node& node, int player) {
  bool wasOutside[MAX_PLAYERS];
  for (int other = 0; other < playerCount; other++) wasOutside[other] = outside[other] > 0;
  countOutside(node);
  for (int cell : grid.cells) {
    int owner = node.owners[cell];
    if (owner == NOBODY || owner == player || !inZone[cell]) continue;
    if (!wasOutside[owner] || outside[owner] > 0) continue;
    node.balls[owner] -= node.counts[cell];
    node.balls[player] += node.counts[cell];
    node.owners[cell] = player;
  }
}

/** In the first round, whether a shield is still up. It ends when its owner's turn starts. */
bool Search::isShielded(int cell, int owner, int player) const {
  auto turnsUntil = [&](int other) { return (other - me + playerCount) % playerCount; };
  return shieldedBy[cell] == owner && (owner == me || turnsUntil(owner) > turnsUntil(player));
}

// --- Turns

/** Finds who is next, and brings `node` up to date with any new round. */
Turn Search::passTurn(Node& node, Turn now) const {
  for (;;) {
    int next = getNext(node, now.player);
    int passed = next > now.player ? next - now.player : next - now.player + playerCount;
    now.turnsLeft -= passed;
    if (now.turnsLeft <= 0) {
      now.round++;
      now.turnsLeft += playerCount + (now.round % 5 == 4);
      if (zone.kind == CLEAR && now.round == zone.closesAt) clearZone(node);
    }
    now.isFirstRound = now.isFirstRound && next != me;
    now.player = next;
    if (!party.isOn || getNext(node, next) == next) return now;
    if (now.isFirstRound && party.skipped[next] == SKIP_DUE) continue;
    if (isAlive(node, next) && canMove(node, now)) return now;
  }
}

void Search::clearZone(Node& node) const {
  bool isAnyoneLeft = false;
  for (int cell : grid.cells)
    if (node.owners[cell] != NOBODY && !inZone[cell]) isAnyoneLeft = true;
  if (!isAnyoneLeft) return;
  for (int cell : grid.cells) {
    if (!inZone[cell]) continue;
    node.specialsLeft[cell] = 0;
    node.masses[cell] = grid.neighborCount[cell];
    if (node.owners[cell] == NOBODY) continue;
    node.balls[node.owners[cell]] -= node.counts[cell];
    node.owners[cell] = NOBODY;
    node.counts[cell] = 0;
  }
}

bool Search::canPlace(const Node& node, const Turn& now, int cell) const {
  int owner = node.owners[cell];
  if (owner != now.player && owner != NOBODY) return false;
  if (now.isFirstRound && party.grounded.has(now.player))
    if (owner == NOBODY || !isQuiet(node, cell)) return false;
  return !(isBlock[cell] && node.specialsLeft[cell] > 0) && !(inZone[cell] && isClosedIn(now.round));
}

bool Search::canMove(const Node& node, const Turn& now) const {
  for (int cell : grid.cells)
    if (canPlace(node, now, cell)) return true;
  return false;
}

bool Search::isAlive(const Node& node, int player) const {
  return !node.hasMoved[player] || node.balls[player] > 0;
}

/** Whoever is next, which is the same player again once nobody else is left. */
int Search::getNext(const Node& node, int player) const {
  int next = player;
  do next = next + 1 == playerCount ? 0 : next + 1;
  while (next != player && !isAlive(node, next));
  return next;
}

bool Search::isClosedIn(int round) const {
  return zone.kind != NO_ZONE && round >= zone.closesAt && round < zone.opensAt;
}

// --- What a board is worth

/** Like `rateBoard`, except that cells are not in danger if it is their owner's turn `next`. */
double Search::rate(const Node& node, int player, int next, int round) const {
  if (!isAlive(node, player)) return -WIN;
  if (getNext(node, player) == player) return WIN;
  return rateCells(node, player, next, round);
}

/** The same while the game goes on. */
int Search::rateCells(const Node& node, int player, int next, int round) const {
  bool isClearing = isClearingIn(round), isAllDoomed = isClearing;
  int score = 0;
  for (int cell : grid.cells) {
    int owner = node.owners[cell];
    if (owner == NOBODY || (isClearing && inZone[cell])) continue;
    if (owner == player) isAllDoomed = false;
    score += rateCell(node, cell, player, next, round);
  }
  return isAllDoomed ? score - ALL_DOOMED : score;
}

int Search::rateCell(const Node& node, int cell, int player, int next, int round) const {
  int owner = node.owners[cell], count = node.counts[cell];
  if (owner != player) return owner == NOBODY ? 0 : -count;
  int mass = node.masses[cell], threats = 0;
  bool isWall = isWallIn(round);
  if (next != player && !(isWall && inZone[cell])) {
    for (int i = 0; i < grid.neighborCount[cell]; i++) {
      int from = grid.neighbors[cell][i];
      int other = node.owners[from];
      if (other == player || other == NOBODY || isQuiet(node, from)) continue;
      threats += !(isWall && inZone[from]);
    }
  }
  if (threats > 0) return count - threats * (5 - mass);
  return count + 4 - mass + (count >= mass - 1 ? 2 : 0);
}

}  // namespace

RatedMove searchMove(const Game& game, int turns, int effort, Random& random) {
  return Search(game, effort).run(turns, random);
}
