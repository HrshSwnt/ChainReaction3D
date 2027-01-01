import type { BoardState, Cell } from './types';

const DIRS = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
];

export function createBoard(size: number): BoardState {
  const cells: (Cell | null)[][] = [];
  for (let y = 0; y < size; y++) {
    cells[y] = [];
    for (let x = 0; x < size; x++) {
      cells[y][x] = { x, y, owner: null, count: 0 };
    }
  }
  return { cells, size };
}

export function cloneBoard(board: BoardState): BoardState {
  const cells: (Cell | null)[][] = board.cells.map(row =>
    row.map(cell => cell ? { ...cell } : null)
  );
  return { cells, size: board.size };
}

export function getCell(board: BoardState, x: number, y: number): Cell | null {
  if (x < 0 || x >= board.size || y < 0 || y >= board.size) return null;
  return board.cells[y][x];
}

export function getThreshold(size: number, x: number, y: number): number {
  const isCorner = (x === 0 || x === size - 1) && (y === 0 || y === size - 1);
  const isEdge = x === 0 || x === size - 1 || y === 0 || y === size - 1;
  
  if (isCorner) return 2;
  if (isEdge) return 3;
  return 4;
}

export function placeBall(board: BoardState, x: number, y: number, playerId: number): number {
  const cell = getCell(board, x, y);
  if (!cell) return 0;
  if (cell.owner !== null && cell.owner !== playerId) return -1;

  cell.owner = playerId;
  cell.count++;

  const threshold = getThreshold(board.size, x, y);
  if (cell.count >= threshold) {
    return detonate(board, x, y, playerId);
  }
  return 1;
}

function detonate(board: BoardState, x: number, y: number, playerId: number): number {
  const cell = getCell(board, x, y);
  if (!cell) return 0;

  const toDetonate: { x: number; y: number }[] = [];
  const visited = new Set<string>();
  const queue: { x: number; y: number }[] = [{ x, y }];
  visited.add(`${x},${y}`);

  // Phase 1: BFS to find all cells that will detonate
  while (queue.length > 0) {
    const pos = queue.shift()!;
    const c = getCell(board, pos.x, pos.y);
    if (!c || c.owner !== playerId) continue;

    const threshold = getThreshold(board.size, pos.x, pos.y);
    if (c.count >= threshold) {
      toDetonate.push({ x: pos.x, y: pos.y });

      // Add neighbors to queue for checking
      for (const [dx, dy] of DIRS) {
        const nx = pos.x + dx;
        const ny = pos.y + dy;
        const nkey = `${nx},${ny}`;
        if (!visited.has(nkey)) {
          visited.add(nkey);
          queue.push({ x: nx, y: ny });
        }
      }
    }
  }

  // Phase 2: Process detonations in order
  // Each detonating cell sends its balls to all neighbors
  for (const pos of toDetonate) {
    const c = getCell(board, pos.x, pos.y);
    if (!c || c.count === 0) continue;

    // Send balls to all neighbors
    for (const [dx, dy] of DIRS) {
      const nx = pos.x + dx;
      const ny = pos.y + dy;
      const neighbor = getCell(board, nx, ny);
      if (!neighbor) continue;

      // Add balls to neighbor
      if (neighbor.owner === null) {
        neighbor.owner = playerId;
        neighbor.count = 0; // Will be set below
      }
      neighbor.owner = playerId;
      neighbor.count += c.count;

      // Check if neighbor now needs to detonate
      const nThreshold = getThreshold(board.size, nx, ny);
      if (neighbor.count >= nThreshold) {
        // Mark for detonation if not already in list
        const exists = toDetonate.some(p => p.x === nx && p.y === ny);
        if (!exists) {
          toDetonate.push({ x: nx, y: ny });
        }
      }
    }

    // Clear the detonating cell
    c.count = 0;
    c.owner = null;
  }

  return toDetonate.length;
}

export function getValidMoves(board: BoardState, playerId: number): { x: number; y: number }[] {
  const moves: { x: number; y: number }[] = [];
  for (let y = 0; y < board.size; y++) {
    for (let x = 0; x < board.size; x++) {
      const cell = board.cells[y][x];
      if (!cell) continue;
      if (cell.owner === null || cell.owner === playerId) {
        moves.push({ x, y });
      }
    }
  }
  return moves;
}

export function getCellCounts(board: BoardState): Map<number, number> {
  const counts = new Map<number, number>();
  for (let y = 0; y < board.size; y++) {
    for (let x = 0; x < board.size; x++) {
      const cell = board.cells[y][x];
      if (cell && cell.owner !== null) {
        counts.set(cell.owner, (counts.get(cell.owner) || 0) + cell.count);
      }
    }
  }
  return counts;
}

export function getActivePlayers(board: BoardState): Set<number> {
  const active = new Set<number>();
  for (let y = 0; y < board.size; y++) {
    for (let x = 0; x < board.size; x++) {
      const cell = board.cells[y][x];
      if (cell && cell.owner !== null) {
        active.add(cell.owner);
      }
    }
  }
  return active;
}

export function checkWinner(board: BoardState, playersWhoHavePlayed: Set<number>): number | null {
  if (playersWhoHavePlayed.size < 2) return null;

  const active = getActivePlayers(board);

  if (active.size === 1) {
    const winner = Array.from(active)[0];
    for (const played of playersWhoHavePlayed) {
      if (played !== winner && !active.has(played)) {
        return winner;
      }
    }
  }

  if (active.size === 0 && playersWhoHavePlayed.size > 0) {
    return -1;
  }

  return null;
}

export function hasMoves(board: BoardState, playerId: number): boolean {
  return getValidMoves(board, playerId).length > 0;
}