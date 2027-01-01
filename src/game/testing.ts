import { createBoard } from './board';
import type { Board } from './types';

/**
 * Builds a board from rows such as '.. a1 b2': '..' is empty, and otherwise the
 * letter is the owner (a = player 0) and the digit is the ball count.
 */
export function parseBoard(...rows: string[]): Board {
  const board = createBoard(rows.length);
  rows.forEach((row, y) =>
    row.split(' ').forEach((token, x) => {
      if (token === '..') return;
      board.cells[y][x] = { owner: token.charCodeAt(0) - 97, count: Number(token[1]) };
    }),
  );
  return board;
}

export function formatBoard(board: Board): string[] {
  return board.cells.map((row) =>
    row
      .map((cell) => (cell.owner === null ? '..' : String.fromCharCode(97 + cell.owner) + cell.count))
      .join(' '),
  );
}

/** Small deterministic generator (mulberry32), so simulated games are repeatable. */
export function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
