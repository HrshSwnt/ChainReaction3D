#include "rules.hpp"

static int min(int a, int b) { return a < b ? a : b; }
static int max(int a, int b) { return a > b ? a : b; }
static int distance(int a, int b) { return a > b ? a - b : b - a; }

static bool isPartOf(Shape shape, int size, int x, int y) {
  int last = size - 1, middle = last / 2;
  switch (shape) {
    case L_SHAPE: return x <= middle || y >= middle;
    case RING: return min(min(x, y), min(last - x, last - y)) < 2;
    case CROSS: {
      int arm = size / 3;
      return (x >= arm && x <= last - arm) || (y >= arm && y <= last - arm);
    }
    case DIAMOND: return distance(x, middle) + distance(y, middle) <= middle + 1;
    case BRIDGE: {
      int width = max(2, middle - 1);
      return x < width || x > last - width || y == middle;
    }
    case CORNER: return y <= middle || x < middle;
    default: return true;
  }
}

static void connect(Grid& grid, int cell, int x, int y) {
  int size = grid.size;
  if (x < 0 || y < 0 || x >= size || y >= size || !grid.exists[y * size + x]) return;
  grid.neighbors[cell][grid.neighborCount[cell]++] = y * size + x;
}

static void findNeighbors(Grid& grid, Shape shape) {
  int size = grid.size, middle = (size - 1) / 2;
  for (int cell : grid.cells) {
    int x = cell % size, y = cell / size;
    connect(grid, cell, x - 1, y);
    connect(grid, cell, x + 1, y);
    connect(grid, cell, x, y - 1);
    connect(grid, cell, x, y + 1);
    if (shape != CORNER) continue;
    // Two sides of the cube that only touch once it is folded.
    if (x == middle - 1 && y > middle) connect(grid, cell, y, middle);
    if (y == middle && x > middle) connect(grid, cell, middle - 1, x);
  }
}

static void findAreas(Grid& grid) {
  int size = grid.size;
  double total = grid.cells.count;
  for (int x = 0; x < size; x++)
    for (int y = 0; y < size; y++)
      for (int width = 2; x + width <= size; width++)
        for (int height = 2; y + height <= size; height++) {
          int inside = 0;
          for (int row = y; row < y + height; row++)
            for (int column = x; column < x + width; column++)
              inside += grid.exists[row * size + column];
          double share = inside / total;
          if (share >= 0.25 && share <= 0.4)
            grid.areas.push({uint8_t(x), uint8_t(y), uint8_t(width), uint8_t(height)});
        }
}

const Grid& findGrid(int size, Shape shape) {
  static Grid* known[SHAPE_COUNT][MAX_SIZE + 1];
  Grid*& grid = known[shape][size];
  if (grid) return *grid;

  // New memory is all zeros, which makes for an empty grid.
  grid = static_cast<Grid*>(allocate(sizeof(Grid)));
  grid->size = size;
  for (int cell = 0; cell < size * size; cell++) {
    if (!isPartOf(shape, size, cell % size, cell / size)) continue;
    grid->exists[cell] = true;
    grid->cells.push(cell);
  }
  findNeighbors(*grid, shape);
  findAreas(*grid);
  return *grid;
}
