// What JavaScript can call. The README next to this folder describes it.
#include "ai.hpp"
#include "planner.hpp"
#include "search.hpp"
#include "session.hpp"

#define EXPORT(name) extern "C" __attribute__((export_name(#name))) auto name

static Session session;
static int32_t buffer[4096];

// --- Memory, which the browser hands out filled with zeros

extern "C" unsigned char __heap_base;

void* allocate(uint32_t bytes) {
  static uint32_t next = reinterpret_cast<uint32_t>(&__heap_base);
  uint32_t start = (next + 7) & ~7u;
  next = start + bytes;
  uint32_t available = __builtin_wasm_memory_size(0) << 16;
  if (next > available) {
    uint32_t pages = (next - available + 0xFFFF) >> 16;
    if (__builtin_wasm_memory_grow(0, pages) == -1ul) __builtin_trap();
  }
  return reinterpret_cast<void*>(start);
}

/** Writes numbers to the buffer, one after the other. */
struct Writer {
  int count = 0;
  template <typename... T>
  void add(T... values) {
    ((buffer[count++] = int32_t(values)), ...);
  }
};

/** Reads numbers from the buffer, one after the other. */
struct Reader {
  int count = 0;
  int next() { return buffer[count++]; }
};

static PartyOptions readOptions(Reader& in) {
  PartyOptions options;
  options.hasCrates = in.next();
  options.zones = ZoneChoice(in.next());
  options.hasSpecialCells = in.next();
  options.stackSize = in.next();
  options.usesPerTurn = in.next();
  options.hasCatchUp = in.next();
  options.trailing = in.next();
  return options;
}

// --- Playing

EXPORT(getBuffer)() -> int32_t* { return buffer; }

EXPORT(start)(int size, int shape, int players, int first) -> void {
  session.game.start(size, Shape(shape), players, first);
  session.begin();
}

/** The options are in the buffer, in the same order as `writeState` has them. */
EXPORT(startParty)(uint32_t seed) -> void {
  Reader in;
  session.game.startParty(seed, readOptions(in));
  session.begin();
}

EXPORT(play)(int kind, int target) -> int { return session.play(ActionKind(kind), target); }

EXPORT(playAll)(int count) -> int {
  for (int i = 0; i < count; i++)
    if (!session.play(ActionKind(buffer[2 * i]), buffer[2 * i + 1])) return i;
  return count;
}

EXPORT(undo)(uint32_t people) -> int { return session.undo(people); }

// --- AI players

static Random luck;

/** For repeatable choices. */
EXPORT(setLuck)(uint32_t seed) -> void { luck.state = seed; }

/** The kind of action, plus 16 times its target. */
EXPORT(chooseAction)(int level) -> int {
  Choice choice = chooseAction(session.game, Level(level), luck);
  return choice.kind | choice.target << 4;
}

/** The same for a grandmaster who thinks for shorter or longer. */
EXPORT(planAction)(int effort) -> int {
  Choice choice = planAction(session.game, effort, luck);
  return choice.kind | choice.target << 4;
}

/** The best cell for right now, without power-ups or looking ahead. */
EXPORT(chooseMove)() -> int { return chooseMove(session.game, luck); }

/** What the best move is worth when looking ahead. Shows differences that choices would hide. */
EXPORT(rateBestMove)(int turns, int effort) -> double {
  return searchMove(session.game, turns, effort, luck).score;
}

// --- Reading

static int packCell(const Grid& grid, const Cell& cell, int index) {
  if (!grid.exists[index]) return 7;
  int owner = cell.owner == NOBODY ? 6 : cell.owner;
  int special = cell.special == NORMAL ? 0 : cell.special << 3 | cell.left << 5;
  return owner | special | cell.count << 8;
}

EXPORT(writeState)() -> int {
  const Game& game = session.game;
  const Party& party = game.party;
  int hasMoved = 0;
  for (int player = 0; player < game.playerCount; player++) hasMoved |= game.hasMoved[player] << player;
  Writer out;
  out.add(game.current, game.mover, game.winner, hasMoved);
  for (int i = 0; i < game.grid->size * game.grid->size; i++)
    out.add(packCell(*game.grid, game.cells[i], i));
  out.add(party.isOn);
  if (!party.isOn) return out.count;

  const Zone& zone = party.zone;
  const Area& area = zone.area;
  const PartyOptions& options = party.options;
  out.add(options.hasCrates, options.zones, options.hasSpecialCells);
  out.add(options.stackSize, options.usesPerTurn, options.hasCatchUp, options.trailing);
  out.add(party.random.state, party.round, party.turnsLeft, party.used, party.clearsLeft);
  out.add(zone.kind, area.x, area.y, area.width, area.height, zone.closesAt, zone.opensAt);
  for (int player = 0; player < game.playerCount; player++) {
    const Offer& offer = party.offers[player];
    const auto& saved = party.saved[player];
    out.add(party.points[player], party.quietTurns[player], party.skipped[player]);
    out.add(offer.isOpen ? offer.first : -1, offer.isOpen ? offer.second : -1);
    for (int i = 0; i < MAX_SAVED; i++) out.add(i < saved.count ? saved[i] : -1);
  }
  out.add(party.crates.count);
  for (const Crate& crate : party.crates) out.add(crate.cell, crate.isLocked);
  out.add(party.shields.count);
  for (const Shield& shield : party.shields) out.add(shield.cell, shield.player);
  out.add(party.grounded.count);
  for (int player : party.grounded) out.add(player);
  out.add(party.missed.count);
  for (int player : party.missed) out.add(player);
  return out.count;
}

static void readParty(Reader& in, Game& game) {
  Party& party = game.party;
  PartyOptions options = readOptions(in);
  game.startParty(in.next(), options);
  party.round = in.next();
  party.turnsLeft = in.next();
  party.used = in.next();
  party.clearsLeft = in.next();

  Zone& zone = party.zone;
  zone.kind = ZoneChoice(in.next());
  zone.area.x = in.next();
  zone.area.y = in.next();
  zone.area.width = in.next();
  zone.area.height = in.next();
  zone.closesAt = in.next();
  zone.opensAt = in.next();
  for (int player = 0; player < game.playerCount; player++) {
    party.points[player] = in.next();
    party.quietTurns[player] = in.next();
    party.skipped[player] = SkipState(in.next());
    int first = in.next(), second = in.next();
    if (first >= 0) party.offers[player] = {PowerUp(first), PowerUp(second), true};
    for (int i = 0; i < MAX_SAVED; i++) {
      int powerUp = in.next();
      if (powerUp >= 0) party.saved[player].push(PowerUp(powerUp));
    }
  }
  for (int count = in.next(); count > 0; count--) {
    uint8_t cell = in.next();
    party.crates.push({cell, in.next() != 0});
  }
  for (int count = in.next(); count > 0; count--) {
    uint8_t cell = in.next();
    party.shields.push({cell, int8_t(in.next())});
  }
  for (int count = in.next(); count > 0; count--) party.grounded.push(in.next());
  for (int count = in.next(); count > 0; count--) party.missed.push(in.next());
}

/** Goes on from a state that `writeState` could have written. What led to it is not known. */
EXPORT(readState)(int size, int shape, int players) -> void {
  Game& game = session.game;
  Reader in;
  int current = in.next();
  game.start(size, Shape(shape), players, current);
  game.mover = in.next();
  game.winner = in.next();
  int hasMoved = in.next();
  for (int player = 0; player < players; player++) game.hasMoved[player] = hasMoved >> player & 1;
  for (int i = 0; i < size * size; i++) {
    int packed = in.next(), owner = packed & 7;
    if (owner == 7) continue;
    game.cells[i].owner = owner == 6 ? NOBODY : owner;
    game.cells[i].special = Special(packed >> 3 & 3);
    game.cells[i].left = packed >> 5 & 7;
    game.cells[i].count = packed >> 8;
  }
  if (in.next()) readParty(in, game);
  session.begin();
}

EXPORT(writeBoard)(int size, int shape) -> int {
  const Grid& grid = findGrid(size, Shape(shape));
  Writer out;
  for (int cell = 0; cell < size * size; cell++) {
    out.add(grid.neighborCount[cell]);
    for (int i = 0; i < 4; i++) out.add(i < grid.neighborCount[cell] ? grid.neighbors[cell][i] : -1);
  }
  for (const Area& area : grid.areas) out.add(area.x, area.y, area.width, area.height);
  return out.count;
}

EXPORT(writeScores)() -> int {
  Score scores[MAX_PLAYERS];
  session.findScores(scores);
  Writer out;
  for (int player = 0; player < session.game.playerCount; player++) {
    const Score& score = scores[player];
    out.add(score.points, score.wins, score.chain, score.captures, score.comeback);
  }
  return out.count;
}

EXPORT(getActionCount)() -> int { return session.log.count; }

/** Where the last action made balls appear, if it was a power-up. */
EXPORT(writeLanded)() -> int {
  Writer out;
  for (int cell : session.waves.landed) out.add(cell);
  return out.count;
}

EXPORT(getWaves)() -> uint16_t* { return session.waves.log.items; }
EXPORT(getWavesLength)() -> int { return session.waves.log.count; }

// --- The reaction that goes on behind the results

static Game chain;
static CellList chainWave;

static void findFullCells() {
  chainWave.clear();
  for (int cell : chain.grid->cells)
    if (chain.cells[cell].count >= chain.criticalMass(cell)) chainWave.push(cell);
}

EXPORT(startChain)() -> void {
  chain = session.game;
  findFullCells();
}

/** A board full of player 0's balls, with this many more or less than make a cell explode. */
EXPORT(startFullChain)(int size, int shape, int extra) -> void {
  chain.start(size, Shape(shape), 2, 0);
  for (int cell : chain.grid->cells) {
    chain.cells[cell].owner = 0;
    chain.cells[cell].count = chain.criticalMass(cell) + extra;
  }
  findFullCells();
}

/** Plays some waves, and returns how many cells exploded. They replace those of the last action. */
EXPORT(playChain)(int count) -> int {
  session.waves.clear();
  for (; count > 0 && chainWave.count > 0; count--)
    chain.explode(chainWave, chain.cells[chainWave[0]].owner, session.waves);
  return session.waves.exploded;
}
