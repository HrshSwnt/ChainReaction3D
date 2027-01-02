// The rules of the game, from docs/design/1-rules.md and 2-party.md. Nothing in here knows that it
// runs in a browser, and it needs no libraries. ../rust has the same rules, built the same way.
#pragma once
#include <stdint.h>

constexpr int MAX_SIZE = 11;
constexpr int MAX_CELLS = MAX_SIZE * MAX_SIZE;
constexpr int MAX_PLAYERS = 6;
constexpr int MAX_SAVED = 3;
/** How many power-ups someone can use in a turn. */
constexpr int MAX_USES = 3;
/** The balls of one power-up: what Fuse adds to a sturdy cell is less than this. */
constexpr int MAX_LANDED = 8;
constexpr int8_t NOBODY = -1;

// The numbers of all of these are part of the interface.
enum Shape : uint8_t { SQUARE, L_SHAPE, RING, CROSS, DIAMOND, BRIDGE, FOLD, CORNER, SHAPE_COUNT };
enum PowerUp : uint8_t { DOUBLE, FUSE, STEAL, SHIELD, GROUNDED, SCATTER, SKIP_TURN, POWER_UP_COUNT };
enum ZoneChoice : uint8_t { MIXED, CLOSED, CLEAR, FREEZE, NO_ZONE };
enum Special : uint8_t { NORMAL, UNSTABLE, STURDY, BLOCK };
/** What an action does. Using a power-up is `USE` plus its number. */
enum ActionKind : uint8_t { PLACE, SKIP, HAND_OVER, HINT, PICK, USE };

/** A list that never holds more than `N` items, so that copying a game needs no memory. */
template <typename T, int N>
struct List {
  T items[N];
  int count = 0;

  void push(T item) { items[count++] = item; }
  /** Keeps the order of the others. */
  void removeAt(int index) {
    count--;
    for (int i = index; i < count; i++) items[i] = items[i + 1];
  }
  void clear() { count = 0; }
  bool has(T item) const {
    for (const T& other : *this)
      if (other == item) return true;
    return false;
  }
  T& operator[](int i) { return items[i]; }
  const T& operator[](int i) const { return items[i]; }
  T* begin() { return items; }
  T* end() { return items + count; }
  const T* begin() const { return items; }
  const T* end() const { return items + count; }
};

/** A list that grows as needed. It never gives memory back, because it is used again. */
template <typename T>
struct Log {
  T* items = nullptr;
  int count = 0;
  int capacity = 0;

  void push(T item) {
    if (count == capacity) grow();
    items[count++] = item;
  }
  void grow();
};

void* allocate(uint32_t bytes);

template <typename T>
void Log<T>::grow() {
  int more = capacity ? capacity * 2 : 1024;
  T* bigger = static_cast<T*>(allocate(more * sizeof(T)));
  for (int i = 0; i < count; i++) bigger[i] = items[i];
  items = bigger;
  capacity = more;
}

using CellList = List<uint8_t, MAX_CELLS>;

struct Area {
  uint8_t x, y, width, height;
};

/** Where a board has cells, and which of them touch. */
struct Grid {
  int size = 0;
  CellList cells;
  bool exists[MAX_CELLS];
  uint8_t neighborCount[MAX_CELLS];
  uint8_t neighbors[MAX_CELLS][4];
  /** Every rectangle that a zone can take. */
  List<Area, 1024> areas;
};

const Grid& findGrid(int size, Shape shape);

/** Where the luck comes from: mulberry32. */
struct Random {
  uint32_t state;
  double next();
  /** A whole number from `low` to `high`. */
  int draw(int low, int high);
};

struct Cell {
  uint16_t count;
  int8_t owner;
  Special special;
  /** How many explosions, or destroyed balls for a block, until the cell is normal again. */
  uint8_t left;
};

struct Crate {
  uint8_t cell;
  bool isLocked;
};

struct Shield {
  uint8_t cell;
  int8_t player;
};

struct Zone {
  /** `NO_ZONE` if there is none. */
  ZoneChoice kind;
  Area area;
  int closesAt, opensAt;
};

/** Whether someone made a player skip a turn: it is still to come, or it was their last one. */
enum SkipState : uint8_t { NOT_SKIPPED, SKIP_DUE, SKIP_DONE };

struct Offer {
  PowerUp first, second;
  bool isOpen;
};

/** What is chosen before the game. */
struct PartyOptions {
  bool hasCrates, hasSpecialCells;
  ZoneChoice zones;
  /** How many power-ups someone can save. With 0, they use each on their next turn or lose it. */
  int stackSize;
  int usesPerTurn;
  /** Whether those far behind on the board get better power-ups, and more of them. */
  bool hasCatchUp;
  /**
   * Who is last in the score of a series, with a bit for each. If there is anyone, only they get
   * help: their reactions fill the bar faster all game.
   */
  uint32_t trailing;
};

struct Party {
  bool isOn;
  PartyOptions options;

  Random random;
  int round, turnsLeft;
  int points[MAX_PLAYERS];
  Offer offers[MAX_PLAYERS];
  List<PowerUp, MAX_SAVED> saved[MAX_PLAYERS];
  /** How many power-ups the current player has used this turn. */
  int used;
  List<Crate, MAX_CELLS> crates;
  /** They last for a turn. */
  List<Shield, MAX_USES * MAX_PLAYERS> shields;
  List<int8_t, MAX_PLAYERS> grounded;
  SkipState skipped[MAX_PLAYERS];
  int clearsLeft;
  Zone zone;
  int quietTurns[MAX_PLAYERS];
  /** Someone can miss several turns in a row, but no zone lasts longer than three rounds. */
  List<int8_t, 64> missed;
};

/**
 * The waves of the last action, for the animation. Each is three numbers, for how many cells
 * exploded, how many were captured and how many balls were destroyed. Then come the cells that
 * exploded, and those where a ball was destroyed.
 */
struct Waves {
  Log<uint16_t> log;
  int exploded = 0, captured = 0;
  /** Where a power-up made balls appear, once for each. */
  List<uint8_t, MAX_LANDED> landed;

  void clear() {
    log.count = exploded = captured = 0;
    landed.clear();
  }
};

struct Game {
  const Grid* grid;
  int playerCount;
  Cell cells[MAX_CELLS];
  int8_t current, mover, winner;
  bool hasMoved[MAX_PLAYERS];
  Party party;

  void start(int size, Shape shape, int players, int first);
  void startParty(uint32_t seed, const PartyOptions& options);

  /** Changes nothing and returns false if it is not allowed. Hints change nothing either way. */
  bool play(ActionKind kind, int target, Waves& waves);
  /** Explodes every cell of `wave`, and replaces them with those that are full after that. */
  void explode(CellList& wave, int player, Waves& waves);

  int criticalMass(int cell) const;
  int countBalls(int player) const;
  /** Out of the game: they have had a turn, and have no balls left. */
  bool isOut(int player) const;
  bool isOver() const { return winner != NOBODY; }

  bool isInZone(int cell) const;
  bool isZoneClosed() const;
  bool isClosed(int cell) const { return isZoneClosed() && isInZone(cell); }
  /** In a zone that destroys every ball that reaches it. */
  bool isWall(int cell) const { return party.zone.kind != CLOSED && isClosed(cell); }

  bool canPlace(int cell) const;
  /** Whether the current player can take one of the two power-ups that a full bar offers. */
  bool canPick() const;
  /** Whether the current player has a power-up, and can still use one this turn. */
  bool canUse(PowerUp powerUp) const;
  /** Whether a power-up can be aimed like this, no matter if they have it. */
  bool canAim(PowerUp powerUp, int target) const;

 private:
  /** One bit for each player. */
  using Players = uint32_t;

  int nextAlive(int player) const;
  Players findOwnersOutside() const;
  bool isOwn(int cell) const { return cells[cell].owner == current; }
  bool isEmpty(int cell) const;
  bool canMove() const;
  void place(int cell, Waves& waves);
  void react(int cell, int balls, Waves& waves);
  void takeFrozenBalls(Players outsideBefore);
  void wearDown(int cell);

  bool pick(PowerUp powerUp);
  void use(PowerUp powerUp, int target, Waves& waves);

  bool endIfWon();
  void endTurn();
  void passTurn(int from);
  void startRound();
  void settle();
  bool hasRoom(int player) const;
  bool isCatchingUp(int player) const;
  /** What decides how someone's bar fills, as it was before their ball. */
  struct Standing {
    bool isEarly, isHelped;
  };
  Standing findStanding(int player) const;
  void endTurnOf(int player, Standing before, bool hasReaction);
  void dropUnused(int player);

  void dropCrates();
  void announceZone();
  void clearZone();
  void changeCells();
  Special drawSpecial(int cell);
  bool hasCrate(int cell) const;
};
