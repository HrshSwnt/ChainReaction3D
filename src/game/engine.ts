import { canPlace, clearBoard, cloneBoard, countBalls, createBoard } from './board';
import { placeAndReact } from './reaction';
import type { BoardShape } from './shapes';
import type { Action, ActionResult, GameState, MoveResult, Player, Position } from './types';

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
  boardShape: BoardShape = 'square',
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
    board: createBoard(boardSize, boardShape),
    players,
    currentPlayerId: 0,
    moverId: 0,
    phase: 'playing',
    moves: [],
    actions: [],
    winnerId: null,
  };
}

export function getCurrentPlayer(state: GameState): Player {
  return state.players[state.currentPlayerId];
}

/** Whoever decides the current move, who may be standing in for the current player. */
export function getMover(state: GameState): Player {
  return state.players[state.moverId];
}

export function isLegalMove(state: GameState, position: Position): boolean {
  return state.phase === 'playing' && canPlace(state.board, position, state.currentPlayerId);
}

/** A player is out once they have had a turn and own no balls. */
export function isAlive(state: GameState, playerId: number): boolean {
  return !hasMoved(state, playerId) || countBalls(state.board, playerId) > 0;
}

export function hasMoved(state: GameState, playerId: number): boolean {
  return state.moves.some((move) => move.playerId === playerId);
}

/** Plays the current player's move without mutating `state`. Returns null if it is illegal. */
export function playMove(state: GameState, { x, y }: Position): MoveResult | null {
  if (!isLegalMove(state, { x, y })) return null;

  const move = { x, y, playerId: state.currentPlayerId };
  const board = cloneBoard(state.board);
  const waves = placeAndReact(board, move, move.playerId);
  const next: GameState = {
    ...state,
    board,
    moves: [...state.moves, move],
    actions: logAction(state, { x, y }),
  };

  const alive = next.players.filter((player) => isAlive(next, player.id));
  if (alive.length === 1) {
    next.phase = 'gameover';
    next.winnerId = alive[0].id;
  } else {
    next.currentPlayerId = nextAlivePlayer(next);
    next.moverId = next.currentPlayerId;
  }

  return { move, waves, state: next };
}

/** Plays any kind of action without mutating `state`. Returns null if it is not allowed. */
export function playAction(state: GameState, action: Action): ActionResult | null {
  if (typeof action === 'object') {
    const move = playMove(state, action);
    return move && { move, state: move.state };
  }

  const isOwnTurn = state.phase === 'playing' && state.moverId === state.currentPlayerId;
  if (!isOwnTurn) return null;
  const actions = logAction(state, action);
  const nextId = nextAlivePlayer(state);
  if (action === 'handOver') return { move: null, state: { ...state, actions, moverId: nextId } };
  if (!hasMoved(state, state.currentPlayerId)) return null;
  return { move: null, state: { ...state, actions, currentPlayerId: nextId, moverId: nextId } };
}

function logAction({ actions, moverId }: GameState, action: Action) {
  return [...actions, { action, moverId }];
}

function nextAlivePlayer(state: GameState): number {
  let id = state.currentPlayerId;
  do {
    id = (id + 1) % state.players.length;
  } while (!isAlive(state, id));
  return id;
}

export function canUndo(state: GameState): boolean {
  return lastHumanActionIndex(state) >= 0;
}

/**
 * Returns to just before the last thing a human did, or that was done because they
 * ran out of time. This also takes back any AI replies to it, because stopping on an
 * AI's turn would only have it move again.
 */
export function undo(state: GameState): GameState {
  const index = lastHumanActionIndex(state);
  if (index < 0) return state;

  const start: GameState = {
    ...state,
    board: clearBoard(state.board),
    currentPlayerId: 0,
    moverId: 0,
    phase: 'playing',
    moves: [],
    actions: [],
    winnerId: null,
  };
  return state.actions
    .slice(0, index)
    .reduce((current, { action }) => playAction(current, action)!.state, start);
}

function lastHumanActionIndex(state: GameState): number {
  return state.actions.findLastIndex(({ moverId }) => !state.players[moverId].isAI);
}
