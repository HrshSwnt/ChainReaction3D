import { allPositions, getCell, getCriticalMass, getNeighbors, getValidMoves } from './board';
import { isAlive, playMove } from './engine';
import type { Board, GameState, Position } from './types';

/** Worse than any board `evaluateBoard` can describe. */
const LOSS = -1e6;

/**
 * Picks a move by playing out each legal one and scoring the resulting board.
 * Returns null only when the current player cannot move.
 * `random` breaks ties; pass a seeded function for repeatable games.
 *
 * The move is the best one for `playerId`. That is whoever decides it, so an AI
 * moving for another player does them as much harm as it can.
 */
export function chooseMove(
  state: GameState,
  random: () => number = Math.random,
  playerId: number = state.moverId,
): Position | null {
  let best: Position | null = null;
  let bestScore = -Infinity;

  for (const position of getValidMoves(state.board, state.currentPlayerId)) {
    const result = playMove(state, position);
    if (!result) continue;
    if (result.state.winnerId === playerId) return position;

    const score = isAlive(result.state, playerId)
      ? evaluateBoard(result.state.board, playerId) + random() * 0.5
      : LOSS;
    if (score > bestScore) {
      bestScore = score;
      best = position;
    }
  }

  return best;
}

/** Higher is better for `playerId`, assuming an opponent moves next. */
export function evaluateBoard(board: Board, playerId: number): number {
  const isCritical = (p: Position) =>
    getCell(board, p)!.count === getCriticalMass(board.size, p) - 1;

  let score = 0;
  for (const position of allPositions(board.size)) {
    const cell = getCell(board, position)!;
    if (cell.owner === null) continue;
    if (cell.owner !== playerId) {
      score -= cell.count;
      continue;
    }

    score += cell.count;
    const mass = getCriticalMass(board.size, position);
    const threats = getNeighbors(board.size, position).filter((p) => {
      const { owner } = getCell(board, p)!;
      return owner !== null && owner !== playerId && isCritical(p);
    });

    if (threats.length > 0) {
      // An opponent can burst into this cell on their next turn. Cells with
      // fewer neighbours are worth more, so losing them costs more.
      score -= threats.length * (5 - mass);
    } else {
      // Safe corners and edges are hard to take; a primed cell is a threat.
      score += 4 - mass;
      if (isCritical(position)) score += 2;
    }
  }
  return score;
}
