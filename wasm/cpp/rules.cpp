#include "rules.hpp"

// --- Luck

double Random::next() {
  state += 0x6D2B79F5;
  uint32_t t = (state ^ (state >> 15)) * (state | 1);
  t = (t + (t ^ (t >> 7)) * (t | 61)) ^ t;
  return (t ^ (t >> 14)) / 4294967296.0;
}

int Random::draw(int low, int high) { return low + int(next() * (high - low + 1)); }

template <typename T, int N>
static T drawFrom(Random& random, const List<T, N>& options) {
  return options[random.draw(0, options.count - 1)];
}

// --- Starting

void Game::start(int size, Shape shape, int players, int first) {
  grid = &findGrid(size, shape);
  playerCount = players;
  for (Cell& cell : cells) cell = {0, NOBODY, NORMAL, 0};
  current = mover = first;
  winner = NOBODY;
  for (bool& moved : hasMoved) moved = false;
  party = {};
  party.zone.kind = NO_ZONE;
}

void Game::startParty(uint32_t seed, const PartyOptions& options) {
  party.isOn = true;
  party.options = options;
  party.random.state = seed;
  party.turnsLeft = playerCount;
  party.clearsLeft = 2;
}

// --- What is on the board

int Game::criticalMass(int cell) const {
  int mass = grid->neighborCount[cell];
  if (cells[cell].special == UNSTABLE) return mass - 1;
  if (cells[cell].special == STURDY) return mass + 1;
  return mass;
}

int Game::countBalls(int player) const {
  int balls = 0;
  for (int cell : grid->cells)
    if (cells[cell].owner == player) balls += cells[cell].count;
  return balls;
}

bool Game::isOut(int player) const {
  if (!hasMoved[player]) return false;
  for (int cell : grid->cells)
    if (cells[cell].owner == player) return false;
  return true;
}

int Game::nextAlive(int player) const {
  do player = (player + 1) % playerCount;
  while (isOut(player));
  return player;
}

Game::Players Game::findOwnersOutside() const {
  Players owners = 0;
  for (int cell : grid->cells)
    if (cells[cell].owner != NOBODY && !isWall(cell)) owners |= 1u << cells[cell].owner;
  return owners;
}

bool Game::isInZone(int cell) const {
  const Area& area = party.zone.area;
  int x = cell % grid->size, y = cell / grid->size;
  return x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
}

bool Game::isZoneClosed() const {
  const Zone& zone = party.zone;
  return zone.kind != NO_ZONE && party.round >= zone.closesAt && party.round < zone.opensAt;
}

bool Game::isEmpty(int cell) const {
  return cells[cell].owner == NOBODY && cells[cell].special != BLOCK;
}

bool Game::hasCrate(int cell) const {
  for (const Crate& crate : party.crates)
    if (crate.cell == cell) return true;
  return false;
}

// --- Actions

bool Game::play(ActionKind kind, int target, Waves& waves) {
  waves.clear();
  if (isOver()) return false;
  bool isOwnTurn = mover == current;
  switch (kind) {
    case PLACE:
      if (target < 0 || target >= grid->size * grid->size || !canPlace(target)) return false;
      place(target, waves);
      return true;
    case SKIP:
      if (!isOwnTurn || !hasMoved[current]) return false;
      party.missed.clear();
      if (party.isOn) endTurnOf(current, findStanding(current), false);
      endTurn();
      return true;
    case HAND_OVER:
      if (!isOwnTurn) return false;
      mover = nextAlive(current);
      return true;
    case HINT:
      return true;
    case PICK:
      return isOwnTurn && party.isOn && pick(PowerUp(target));
    default: {
      int powerUp = kind - USE;
      if (!isOwnTurn || powerUp >= POWER_UP_COUNT) return false;
      if (!canUse(PowerUp(powerUp)) || !canAim(PowerUp(powerUp), target)) return false;
      use(PowerUp(powerUp), target, waves);
      return true;
    }
  }
}

bool Game::canPlace(int cell) const {
  if (!grid->exists[cell] || cells[cell].special == BLOCK || isClosed(cell)) return false;
  if (party.grounded.has(current)) return isOwn(cell) && cells[cell].count + 1 < criticalMass(cell);
  return isOwn(cell) || cells[cell].owner == NOBODY;
}

bool Game::canMove() const {
  for (int cell : grid->cells)
    if (canPlace(cell)) return true;
  return false;
}

void Game::place(int cell, Waves& waves) {
  Standing before = findStanding(current);
  hasMoved[current] = true;
  react(cell, 1, waves);
  if (party.isOn) {
    endTurnOf(current, before, waves.exploded > 0);
    settle();
  }
  if (endIfWon()) return;
  party.missed.clear();
  endTurn();
}

// --- Reactions

/** Adds balls for the current player and plays out the reaction, until it ends or they have won. */
void Game::react(int start, int balls, Waves& waves) {
  // Losing every ball outside the walls knocks a player out. Those who had none are safe.
  Players outsideBefore = findOwnersOutside();
  auto isWon = [&] {
    for (int cell : grid->cells) {
      int owner = cells[cell].owner;
      if (owner == NOBODY || owner == current) continue;
      if (!isWall(cell) || !(outsideBefore >> owner & 1)) return false;
    }
    return true;
  };

  cells[start].owner = current;
  cells[start].count += balls;
  CellList wave;
  if (cells[start].count >= criticalMass(start)) wave.push(start);
  while (wave.count > 0) {
    explode(wave, current, waves);
    if (isWon()) break;
  }
  takeFrozenBalls(outsideBefore);
}

void Game::explode(CellList& wave, int player, Waves& waves) {
  CellList touched;
  bool isTouched[MAX_CELLS] = {};
  auto touch = [&](int cell) {
    if (isTouched[cell]) return;
    isTouched[cell] = true;
    touched.push(cell);
  };
  auto isShielded = [&](int cell) {
    for (const Shield& shield : party.shields)
      if (shield.cell == cell && shield.player != player) return true;
    return false;
  };

  Log<uint16_t>& log = waves.log;
  int start = log.count, captured = 0, destroyed = 0;
  log.push(wave.count);
  log.push(0);
  log.push(0);
  for (int cell : wave) log.push(cell);

  // Every ball leaves before any of them lands, so the order of the cells makes no difference.
  for (int from : wave) {
    Cell& cell = cells[from];
    int sent = grid->neighborCount[from];
    cell.count = cell.count > sent ? cell.count - sent : 0;
    if (cell.count == 0) cell.owner = NOBODY;
    wearDown(from);
    touch(from);
  }
  for (int from : wave) {
    for (int i = 0; i < grid->neighborCount[from]; i++) {
      int to = grid->neighbors[from][i];
      Cell& cell = cells[to];
      bool isBlock = cell.special == BLOCK;
      if (isBlock || isWall(to) || isShielded(to)) {
        if (isBlock && !isWall(to)) wearDown(to);
        log.push(to);
        destroyed++;
        continue;
      }
      if (cell.owner != NOBODY && cell.owner != player) captured++;
      cell.owner = player;
      cell.count++;
      touch(to);
    }
  }
  log.items[start + 1] = captured;
  log.items[start + 2] = destroyed;
  waves.exploded += wave.count;
  waves.captured += captured;

  wave.clear();
  for (int cell : touched)
    if (cells[cell].count >= criticalMass(cell)) wave.push(cell);
}

void Game::wearDown(int cell) {
  if (cells[cell].special != NORMAL && --cells[cell].left == 0) cells[cell].special = NORMAL;
}

/** Whoever just lost their last balls outside a freezing zone loses those inside as well. */
void Game::takeFrozenBalls(Players outsideBefore) {
  if (party.zone.kind != FREEZE || !isZoneClosed()) return;
  Players beaten = outsideBefore & ~findOwnersOutside();
  for (int cell : grid->cells) {
    int owner = cells[cell].owner;
    if (owner != NOBODY && owner != current && (beaten >> owner & 1) && isInZone(cell))
      cells[cell].owner = current;
  }
}

// --- Power-ups

/** With a stack of 0, there is room for the one to use next. */
bool Game::hasRoom(int player) const {
  int room = party.options.stackSize > 0 ? party.options.stackSize : 1;
  return party.saved[player].count < room;
}

bool Game::canPick() const {
  // With a stack of 0, what someone picks after using another would be gone at the end of the turn.
  bool isInTime = party.options.stackSize > 0 || party.used == 0;
  return party.offers[current].isOpen && hasRoom(current) && isInTime;
}

bool Game::pick(PowerUp powerUp) {
  Offer& offer = party.offers[current];
  if (!canPick() || (powerUp != offer.first && powerUp != offer.second)) return false;
  party.saved[current].push(powerUp);
  offer.isOpen = false;
  party.points[current] -= 6;
  return true;
}

bool Game::canUse(PowerUp powerUp) const {
  return party.isOn && party.used < party.options.usesPerTurn && party.saved[current].has(powerUp);
}

bool Game::canAim(PowerUp powerUp, int target) const {
  if (powerUp == SCATTER) {
    for (int cell : grid->cells)
      if (isEmpty(cell) && !isWall(cell)) return true;
    return false;
  }
  if (powerUp == GROUNDED || powerUp == SKIP_TURN) {
    if (target < 0 || target >= playerCount || target == current) return false;
    if (countBalls(target) == 0) return false;
    SkipState skipped = party.skipped[target];
    if (powerUp == SKIP_TURN) return skipped == NOT_SKIPPED;
    return !party.grounded.has(target) && skipped != SKIP_DUE;
  }

  if (target < 0 || target >= grid->size * grid->size) return false;
  if (!grid->exists[target] || isWall(target)) return false;
  if (powerUp == DOUBLE) return canPlace(target);
  if (powerUp == FUSE) return isOwn(target) && !party.grounded.has(current);
  for (const Shield& shield : party.shields)
    if (shield.cell == target) return false;
  if (powerUp == SHIELD) return isOwn(target);
  if (cells[target].owner == NOBODY || isOwn(target)) return false;
  for (int i = 0; i < grid->neighborCount[target]; i++) {
    int next = grid->neighbors[target][i];
    if (isOwn(next) && !isWall(next)) return true;
  }
  return false;
}

void Game::use(PowerUp powerUp, int target, Waves& waves) {
  auto& saved = party.saved[current];
  int first = 0;
  while (saved[first] != powerUp) first++;
  saved.removeAt(first);
  party.used++;

  Players outsideBefore = findOwnersOutside();
  switch (powerUp) {
    case DOUBLE:
      waves.landed.push(target);
      react(target, 1, waves);
      break;
    case FUSE: {
      int missing = criticalMass(target) - cells[target].count;
      if (missing < 0) missing = 0;
      for (int i = 0; i < missing; i++) waves.landed.push(target);
      react(target, missing, waves);
      break;
    }
    case STEAL:
      cells[target].owner = current;
      takeFrozenBalls(outsideBefore);
      break;
    case SHIELD: party.shields.push({uint8_t(target), current}); break;
    case GROUNDED: party.grounded.push(target); break;
    case SKIP_TURN: party.skipped[target] = SKIP_DUE; break;
    default:
      for (int i = 0; i < 3; i++) {
        CellList free;
        for (int cell : grid->cells)
          if (isEmpty(cell) && !isWall(cell)) free.push(cell);
        if (free.count == 0) break;
        int at = drawFrom(party.random, free);
        cells[at].owner = current;
        cells[at].count = 1;
        waves.landed.push(at);
      }
  }

  if (waves.exploded > 0) party.quietTurns[current] = 0;
  settle();
  if (endIfWon() || canMove()) return;
  endTurnOf(current, findStanding(current), false);
  party.missed.clear();
  party.missed.push(current);
  endTurn();
}

// --- Turns and rounds

bool Game::endIfWon() {
  int last = NOBODY;
  for (int player = 0; player < playerCount; player++) {
    if (isOut(player)) continue;
    if (last != NOBODY) return false;
    last = player;
  }
  winner = last;
  party.zone.kind = NO_ZONE;
  for (Cell& cell : cells) cell.special = NORMAL;
  return true;
}

/** Passes the turn to the next player who can do something with it. */
void Game::endTurn() {
  for (;;) {
    int from = current;
    current = mover = nextAlive(current);
    if (!party.isOn) return;
    passTurn(from);
    if (endIfWon()) return;
    if (isOut(current)) continue;
    SkipState& skipped = party.skipped[current];
    if (skipped == SKIP_DUE) skipped = SKIP_DONE;
    else if (canMove()) return;
    endTurnOf(current, findStanding(current), false);
    party.missed.push(current);
  }
}

void Game::passTurn(int from) {
  party.used = 0;
  for (int i = party.grounded.count - 1; i >= 0; i--)
    if (party.grounded[i] == from) party.grounded.removeAt(i);
  for (int i = party.shields.count - 1; i >= 0; i--)
    if (party.shields[i].player == current) party.shields.removeAt(i);
  if (party.skipped[current] == SKIP_DONE) party.skipped[current] = NOT_SKIPPED;

  int passed = current > from ? current - from : current - from + playerCount;
  party.turnsLeft -= passed;
  if (party.turnsLeft > 0) return;
  party.round++;
  // One turn longer before new crates, so that it is not always the same player who goes first.
  party.turnsLeft += playerCount + (party.round % 5 == 4);
  startRound();
}

void Game::startRound() {
  for (Crate& crate : party.crates) crate.isLocked = false;
  settle();

  Zone& zone = party.zone;
  if (zone.kind != NO_ZONE && party.round >= zone.opensAt) zone.kind = NO_ZONE;
  if (zone.kind == CLEAR && party.round == zone.closesAt) clearZone();
  int step = party.round % 5;
  if (party.options.hasCrates && step == 0) dropCrates();
  if (party.options.zones != NO_ZONE && step == 1 && party.round > 1) announceZone();
  if (party.options.hasSpecialCells && step == 3) changeCells();
}

/** Brings shields and crates up to date after balls have moved. */
void Game::settle() {
  for (int i = party.shields.count - 1; i >= 0; i--)
    if (cells[party.shields[i].cell].owner != party.shields[i].player) party.shields.removeAt(i);

  int kept = 0;
  for (const Crate crate : party.crates) {
    int owner = cells[crate.cell].owner;
    if (crate.isLocked || owner == NOBODY) {
      party.crates[kept++] = crate;
    } else if (hasRoom(owner)) {
      party.saved[owner].push(PowerUp(party.random.draw(0, POWER_UP_COUNT - 1)));
    }
  }
  party.crates.count = kept;
}

/** Whether someone is so far behind on the board that they get help. */
bool Game::isCatchingUp(int player) const {
  const PartyOptions& options = party.options;
  if (!options.hasCatchUp || options.trailing != 0 || party.round < 3) return false;
  int most = 0;
  for (int other = 0; other < playerCount; other++) {
    int balls = countBalls(other);
    if (balls > most) most = balls;
  }
  return countBalls(player) * 2 <= most;
}

Game::Standing Game::findStanding(int player) const {
  if (!party.isOn) return {};
  int taken = 0;
  for (int cell : grid->cells) taken += cells[cell].owner != NOBODY;
  return {taken * 2 < grid->cells.count, isCatchingUp(player)};
}

/** Brings someone's power bar and power-ups up to date at the end of their turn. */
void Game::endTurnOf(int player, Standing before, bool hasReaction) {
  dropUnused(player);
  int& quietTurns = party.quietTurns[player];
  quietTurns = hasReaction || before.isHelped ? 0 : quietTurns + 1;
  Offer& offer = party.offers[player];
  if (offer.isOpen) return;

  int& points = party.points[player];
  if (hasReaction) {
    bool isDoubled = before.isHelped || (party.options.trailing >> player & 1);
    points += (before.isEarly ? 3 : 1) * (isDoubled ? 2 : 1);
  }
  if (before.isHelped && points < 6) points++;
  int lost = quietTurns - 2;
  if (lost > 0) points = points > lost ? points - lost : 0;
  if (points < 6) return;

  // Those who get help choose from the best, which are the first three.
  int choices = before.isHelped ? 3 : POWER_UP_COUNT;
  int first = party.random.draw(0, choices - 1);
  int second = party.random.draw(0, choices - 2);
  if (second >= first) second++;  // Never the same one twice
  offer = {PowerUp(first), PowerUp(second), true};
}

/** With a stack of 0, only what someone found by using something is kept for their next turn. */
void Game::dropUnused(int player) {
  if (party.options.stackSize > 0) return;
  if (party.used == 0) party.saved[player].clear();
  if (!party.offers[player].isOpen) return;
  party.offers[player].isOpen = false;
  party.points[player] -= 6;
}

// --- What luck brings

void Game::dropCrates() {
  for (int count = (grid->cells.count + 59) / 60; count > 0; count--) {
    CellList free;
    for (int cell : grid->cells)
      if (cells[cell].owner == NOBODY && cells[cell].special == NORMAL && !hasCrate(cell))
        free.push(cell);
    if (free.count > 0) party.crates.push({drawFrom(party.random, free), true});
  }
}

void Game::announceZone() {
  ZoneChoice kind = party.options.zones;
  if (kind == MIXED) kind = ZoneChoice(party.random.draw(CLOSED, FREEZE));
  if (kind == CLEAR) {
    if (party.clearsLeft > 0) party.clearsLeft--;
    else kind = party.random.draw(0, 1) ? FREEZE : CLOSED;
  }
  Area area = drawFrom(party.random, grid->areas);
  party.zone = {kind, area, party.round + 1, party.round + 4};
}

void Game::clearZone() {
  bool isAnyoneLeft = false;
  for (int cell : grid->cells)
    if (cells[cell].owner != NOBODY && !isInZone(cell)) isAnyoneLeft = true;
  if (!isAnyoneLeft) {
    party.zone.kind = NO_ZONE;
    return;
  }

  for (int cell : grid->cells)
    if (isInZone(cell)) cells[cell] = {0, NOBODY, NORMAL, 0};
  for (int i = party.crates.count - 1; i >= 0; i--)
    if (isInZone(party.crates[i].cell)) party.crates.removeAt(i);
  settle();
}

void Game::changeCells() {
  int total = grid->cells.count;
  for (int cell : grid->cells)
    if (cells[cell].special != BLOCK) cells[cell].special = NORMAL;

  int count = party.random.draw(int(total * 0.1 + 0.5), int(total * 0.2 + 0.5));
  for (; count > 0; count--) {
    CellList free;
    for (int cell : grid->cells)
      if (cells[cell].special == NORMAL && !isClosed(cell) && !hasCrate(cell)) free.push(cell);
    if (free.count == 0) return;
    int cell = drawFrom(party.random, free);
    cells[cell].special = drawSpecial(cell);
    cells[cell].left = 3;
  }
}

Special Game::drawSpecial(int cell) {
  int blocks = 0;
  for (int other : grid->cells) blocks += cells[other].special == BLOCK;
  bool canBeBlock = cells[cell].owner == NOBODY && blocks + 1 <= grid->cells.count * 0.1;
  if (canBeBlock && party.random.draw(1, 5) == 1) return BLOCK;
  // In a corner, a single ball would already set it off.
  if (grid->neighborCount[cell] <= 2) return STURDY;
  return party.random.draw(0, 1) ? UNSTABLE : STURDY;
}
