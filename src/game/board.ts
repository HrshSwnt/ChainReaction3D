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

export function placeBall(board: BoardState, x: number, y: number, playerId: number): number {
  const cell = getCell(board, x, y);
  if (!cell) return 0;
  if (cell.owner !== null && cell.owner !== playerId) return -1; // can't place on opponent's cell

  cell.owner = playerId;
  cell.count++;

  const threshold = getThreshold(board.size);
  if (cell.count >= threshold) {
    return detonate(board, x, y, playerId);
  }
  return 1;
}

export function getThreshold(size: number): number {
  if (size <= 4) return 2;
  if (size <= 6) return 3;
  if (size <= 8) return 4;
  return 5;
}

function detonate(board: BoardState, x: number, y: number, playerId: number): number {
  const cell = getCell(board, x, y);
  if (!cell) return 0;

  const capturedCells: { x: number; y: number }[] = [];

  // Collect all cells that will be captured
  const toCapture: { x: number; y: number }[] = [];
  const visited = new Set<string>();
  const queue: { x: number; y: number }[] = [{ x, y }];

  while (queue.length > 0) {
    const pos = queue.shift()!;
    const key = `${pos.x},${pos.y}`;
    if (visited.has(key)) continue;
    visited.add(key);

    const c = getCell(board, pos.x, pos.y);
    if (!c) continue;

    if (c.owner === playerId) {
      c.count--;
      if (c.count === 0) {
        c.owner = null;
        capturedCells.push({ x: pos.x, y: pos.y });
      } else {
        // Check neighbors - if any neighbor has opponent's balls, spread
        for (const [dx, dy] of DIRS) {
          const nx = pos.x + dx;
          const ny = pos.y + dy;
          const neighbor = getCell(board, nx, ny);
          if (neighbor && neighbor.owner !== null && neighbor.owner !== playerId) {
            const nkey = `${nx},${ny}`;
            if (!visited.has(nkey)) {
              queue.push({ x: nx, y: ny });
            }
          }
        }
      }
    } else if (c.owner !== null) {
      // Opponent's cell - capture it
      c.owner = playerId;
      c.count++;
      capturedCells.push({ x: pos.x, y: pos.y });

      // Check if this captured cell now meets threshold
      const threshold = getThreshold(board.size);
      if (c.count >= threshold) {
        // This cell will detonate - add its neighbors
        for (const [dx, dy] of DIRS) {
          const nx = pos.x + dx;
          const ny = pos.y + dy;
          const neighbor = getCell(board, nx, ny);
          if (neighbor) {
            const nkey = `${nx},${ny}`;
            if (!visited.has(nkey)) {
              queue.push({ x: nx, y: ny });
            }
          }
        }
      }
    } else {
      // Empty cell - nothing to capture
    }
  }

  return capturedCells.length;
}

export function findDetonationCells(board: BoardState, x: number, y: number, playerId: number): { x: number; y: number }[] {
  const cell = getCell(board, x, y);
  if (!cell) return [];
  
  // Simulate to find which cells will detonate
  const testBoard = cloneBoard(board);
  const testCell = getCell(testBoard, x, y)!;
  testCell.owner = playerId;
  testCell.count++;

  const threshold = getThreshold(testBoard.size);
  if (testCell.count < threshold) return [];

  const detonating: { x: number; y: number }[] = [];
  const visited = new Set<string>();
  const queue: { x: number; y: number }[] = [{ x, y }];

  while (queue.length > 0) {
    const pos = queue.shift()!;
    const key = `${pos.x},${pos.y}`;
    if (visited.has(key)) continue;
    visited.add(key);

    const c = getCell(testBoard, pos.x, pos.y);
    if (!c || c.owner !== playerId) continue;

    c.count--;
    if (c.count === 0) {
      c.owner = null;
    } else {
      for (const [dx, dy] of DIRS) {
        const nx = pos.x + dx;
        const ny = pos.y + dy;
        const neighbor = getCell(testBoard, nx, ny);
        if (neighbor && neighbor.owner !== null && neighbor.owner !== playerId) {
          const nkey = `${nx},${ny}`;
          if (!visited.has(nkey)) {
            queue.push({ x: nx, y: ny });
          }
        }
      }
    }
  }

  return detonating;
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
  // Only check for winner if at least 2 players have placed balls
  if (playersWhoHavePlayed.size < 2) return null;

  const active = getActivePlayers(board);

  // Game ends when exactly 1 player has balls AND at least one other player
  // has been eliminated (had balls but lost them all)
  if (active.size === 1) {
    const winner = Array.from(active)[0];
    // Check if any player who has played is NOT active (eliminated)
    for (const played of playersWhoHavePlayed) {
      if (played !== winner && !active.has(played)) {
        return winner;
      }
    }
  }

  // Draw: all players who have played are eliminated (no balls on board)
  if (active.size === 0 && playersWhoHavePlayed.size > 0) {
    return -1; // -1 signals a draw
  }

  return null;
}

export function hasMoves(board: BoardState, playerId: number): boolean {
  return getValidMoves(board, playerId).length > 0;
}