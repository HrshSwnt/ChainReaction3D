import { allPositions, clearBoard, cloneBoard, countBalls, createBoard } from './board';
import {
  BAR_SIZE,
  MAX_SAVED,
  cloneParty,
  createParty,
  drainBar,
  passTurn,
  rewardReaction,
  settleBoard,
} from './party';
import { applyPowerUp, canPlaceNow, isValidUse } from './powerUps';
import { placeAndReact } from './reaction';
import type { BoardShape } from './shapes';
import type {
  Action,
  ActionResult,
  GameState,
  MoveResult,
  PartyAction,
  Player,
  Position,
  PowerUp,
} from './types';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/**
 * Humans take the first seats and AI players the last ones. Seats without an
 * entry in `names` are called "Player 1", "Player 2" and so on. With a `partySeed`, which
 * decides all its luck, it is a Party game.
 */
export function createGame(
  playerCount: number,
  aiCount: number,
  boardSize: number,
  names: readonly string[] = [],
  boardShape: BoardShape = 'square',
  partySeed: number | null = null,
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
    party: partySeed === null ? null : createParty(partySeed, playerCount),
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
  return state.phase === 'playing' && canPlaceNow(state, position);
}

/** Every cell where the current player may place a ball. */
export function getLegalMoves(state: GameState): Position[] {
  return allPositions(state.board).filter((position) => isLegalMove(state, position));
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
  const waves = placeAndReact(board, move, move.playerId, { shields: state.party?.shields });
  const party = state.party && cloneParty(state.party);
  if (party) {
    if (waves.length > 0) rewardReaction(party, state);
    else drainBar(party, move.playerId);
    settleBoard(party, board);
  }
  const next = endIfWon({
    ...state,
    board,
    moves: [...state.moves, move],
    actions: logAction(state, { x, y }),
    party,
  });

  return { move, waves, state: next.phase === 'playing' ? passToNextPlayer(next) : next };
}

function endIfWon(state: GameState): GameState {
  const alive = state.players.filter((player) => isAlive(state, player.id));
  return alive.length === 1 ? { ...state, phase: 'gameover', winnerId: alive[0].id } : state;
}

/** Changes `state.party`, so that has to be a copy already. */
function passToNextPlayer(state: GameState): GameState {
  const nextId = nextAlivePlayer(state);
  if (state.party) passTurn(state.party, state.board, state.currentPlayerId, nextId);
  return { ...state, currentPlayerId: nextId, moverId: nextId };
}

/** Whether it is something to do before placing a ball, which leaves the turn going. */
export function isPartyAction(action: Action): action is PartyAction {
  return typeof action === 'object' && !('x' in action);
}

/** Plays any kind of action without mutating `state`. Returns null if it is not allowed. */
export function playAction(state: GameState, action: Action): ActionResult | null {
  if (typeof action === 'object' && 'x' in action) {
    const move = playMove(state, action);
    return move && { move, state: move.state };
  }

  const isOwnTurn = state.phase === 'playing' && state.moverId === state.currentPlayerId;
  if (!isOwnTurn) return null;
  if (isPartyAction(action)) return playPartyAction(state, action);

  if (action === 'skip' && !hasMoved(state, state.currentPlayerId)) return null;
  const actions = logAction(state, action);
  if (action === 'handOver') {
    return { move: null, state: { ...state, actions, moverId: nextAlivePlayer(state) } };
  }
  const party = state.party && cloneParty(state.party);
  if (party) drainBar(party, state.currentPlayerId);
  return { move: null, state: passToNextPlayer({ ...state, actions, party }) };
}

function playPartyAction(state: GameState, action: PartyAction): ActionResult | null {
  if (!state.party) return null;
  const actions = logAction(state, action);
  if ('pick' in action) {
    const party = pickPowerUp(state, action.pick);
    return party && { move: null, state: { ...state, actions, party } };
  }

  if (!canUsePowerUp(state, action.use) || !isValidUse(state, action)) return null;
  const { board, party, effect } = applyPowerUp(state, action);
  if (effect.waves.length > 0) party.quietTurns[state.currentPlayerId] = 0;
  settleBoard(party, board);
  return { move: null, effect, state: endIfWon({ ...state, board, party, actions }) };
}

/** Whether the current player has a power-up and can still use one this turn. */
export function canUsePowerUp({ party, currentPlayerId }: GameState, powerUp: PowerUp): boolean {
  return !!party && !party.hasUsedPowerUp && party.saved[currentPlayerId].includes(powerUp);
}

/** Saves one of the power-ups on offer, or returns null if that is not possible. */
function pickPowerUp({ party: before, currentPlayerId }: GameState, powerUp: PowerUp) {
  const party = cloneParty(before!);
  const saved = party.saved[currentPlayerId];
  if (!party.offers[currentPlayerId]?.includes(powerUp) || saved.length >= MAX_SAVED) return null;
  saved.push(powerUp);
  party.offers[currentPlayerId] = null;
  party.points[currentPlayerId] -= BAR_SIZE;
  return party;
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
    party: state.party && createParty(state.party.seed, state.players.length),
  };
  return state.actions
    .slice(0, index)
    .reduce((current, { action }) => playAction(current, action)!.state, start);
}

function lastHumanActionIndex(state: GameState): number {
  return state.actions.findLastIndex(({ moverId }) => !state.players[moverId].isAI);
}
