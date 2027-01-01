import { canPlace, cloneBoard, countBalls, createBoard } from './board';
import { placeAndReact } from './reaction';
import type { GameState, MoveResult, Player, Position } from './types';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/**
 * Humans take the first seats and AI players the last ones. Seats without an
 * entry in `names` are called "Player 1", "Player 2" and so on.
 */
export function createGame(
  playerCount: number,
  aiCount: number,
  boardSize: number,
  names: readonly string[] = [],
): GameState {
  if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new RangeError(`Player count must be ${MIN_PLAYERS}-${MAX_PLAYERS}, got ${playerCount}`);
  }
  if (aiCount < 0 || aiCount > playerCount) {
    throw new RangeError(`AI count must be 0-${playerCount}, got ${aiCount}`);
  }

  const humanCount = playerCount - aiCount;
  const players = Array.from(
    { length: playerCount },
    (_, id): Player => ({ id, isAI: id >= humanCount, name: names[id] ?? `Player ${id + 1}` }),
  );

  return {
    board: createBoard(boardSize),
    players,
    currentPlayerId: 0,
    phase: 'playing',
    moves: [],
    winnerId: null,
  };
}

export function getCurrentPlayer(state: GameState): Player {
  return state.players[state.currentPlayerId];
}

export function isLegalMove(state: GameState, position: Position): boolean {
  return state.phase === 'playing' && canPlace(state.board, position, state.currentPlayerId);
}

/** A player is out once they have had a turn and own no balls. */
export function isAlive(state: GameState, playerId: number): boolean {
  const hasMoved = state.moves.some((move) => move.playerId === playerId);
  return !hasMoved || countBalls(state.board, playerId) > 0;
}

/** Plays the current player's move without mutating `state`. Returns null if it is illegal. */
export function playMove(state: GameState, { x, y }: Position): MoveResult | null {
  if (!isLegalMove(state, { x, y })) return null;

  const move = { x, y, playerId: state.currentPlayerId };
  const board = cloneBoard(state.board);
  const waves = placeAndReact(board, move, move.playerId);
  const next: GameState = { ...state, board, moves: [...state.moves, move] };

  const alive = next.players.filter((player) => isAlive(next, player.id));
  if (alive.length === 1) {
    next.phase = 'gameover';
    next.winnerId = alive[0].id;
  } else {
    next.currentPlayerId = nextAlivePlayer(next);
  }

  return { move, waves, state: next };
}

function nextAlivePlayer(state: GameState): number {
  let id = state.currentPlayerId;
  do {
    id = (id + 1) % state.players.length;
  } while (!isAlive(state, id));
  return id;
}

export function canUndo(state: GameState): boolean {
  return lastHumanMoveIndex(state) >= 0;
}

/**
 * Returns to just before the most recent human move, also taking back any AI
 * replies to it. Stopping on an AI's turn would only have it move again.
 */
export function undo(state: GameState): GameState {
  const index = lastHumanMoveIndex(state);
  if (index < 0) return state;

  const start: GameState = {
    ...state,
    board: createBoard(state.board.size),
    currentPlayerId: 0,
    phase: 'playing',
    moves: [],
    winnerId: null,
  };
  return state.moves.slice(0, index).reduce((current, move) => playMove(current, move)!.state, start);
}

function lastHumanMoveIndex(state: GameState): number {
  return state.moves.findLastIndex((move) => !state.players[move.playerId].isAI);
}
