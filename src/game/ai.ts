import { allPositions, getCell, getCriticalMass, getNeighbors, getValidMoves } from './board';
import { isAlive, playMove } from './engine';
import type { Board, GameState, Position } from './types';

/** Beyond any score `evaluateBoard` can give. */
const WIN = 1e6;
/** What knocking out the player being moved for is worth: a lot, but less than winning. */
const KNOCK_OUT = 1e5;
/** How many moves to look further ahead on when moving for someone else. */
const SHORTLIST = 10;

/**
 * Picks a move for the current player by playing out each legal one and scoring the
 * resulting board. Returns null only when they cannot move.
 * `random` breaks ties; pass a seeded function for repeatable games.
 *
 * `playerId` is whoever the move should be good for. That is normally whoever decides
 * it, so an AI moving for another player does them as much harm as it can.
 */
export function chooseMove(
  state: GameState,
  random: () => number = Math.random,
  playerId: number = state.moverId,
): Position | null {
  const victimId = state.currentPlayerId;
  const isHarmful = playerId !== victimId;
  const rate = (after: GameState) =>
    isHarmful ? scoreHarm(after, playerId, victimId) : scoreFor(after, playerId);

  const options = getValidMoves(state.board, victimId).map((position) => {
    const after = playMove(state, position)!.state;
    return { position, after, score: rate(after) + random() * 0.5 };
  });
  options.sort((a, b) => b.score - a.score);
  if (!isHarmful) return options[0]?.position ?? null;

  // Whoever moves for someone else has their own turn next, so set that up.
  const shortlist = options.slice(0, SHORTLIST).map(({ position, after, score }) => {
    const followUps = getExplodingMoves(after, playerId).map((next) =>
      rate(playMove(after, next)!.state),
    );
    return { position, score: Math.max(score, ...followUps) };
  });
  shortlist.sort((a, b) => b.score - a.score);
  return shortlist[0]?.position ?? null;
}

function scoreFor(state: GameState, playerId: number): number {
  if (state.winnerId === playerId) return WIN;
  return isAlive(state, playerId) ? evaluateBoard(state.board, playerId) : -WIN;
}

/** Higher is better for `playerId` and worse for `victimId`. */
function scoreHarm(state: GameState, playerId: number, victimId: number): number {
  const own = scoreFor(state, playerId);
  if (Math.abs(own) === WIN) return own;
  return own - (isAlive(state, victimId) ? evaluateBoard(state.board, victimId) : -KNOCK_OUT);
}

/** The moves that set off an explosion, if it is this player's turn. */
function getExplodingMoves({ board, phase, currentPlayerId }: GameState, playerId: number) {
  if (phase !== 'playing' || currentPlayerId !== playerId) return [];
  return getValidMoves(board, playerId).filter((position) => isCritical(board, position));
}

/** Whether one more ball would make the cell explode. */
function isCritical(board: Board, position: Position): boolean {
  return getCell(board, position)!.count === getCriticalMass(board.size, position) - 1;
}

/** Higher is better for `playerId`, assuming an opponent moves next. */
export function evaluateBoard(board: Board, playerId: number): number {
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
      return owner !== null && owner !== playerId && isCritical(board, p);
    });

    if (threats.length > 0) {
      // An opponent can burst into this cell on their next turn. Cells with
      // fewer neighbours are worth more, so losing them costs more.
      score -= threats.length * (5 - mass);
    } else {
      // Safe corners and edges are hard to take; a primed cell is a threat.
      score += 4 - mass;
      if (isCritical(board, position)) score += 2;
    }
  }
  return score;
}
