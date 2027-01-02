import { allPositions, clearBoard, cloneBoard, createBoard, hasBalls } from './board';
import {
  BAR_SIZE,
  PARTY_DEFAULTS,
  canPick,
  cloneParty,
  createParty,
  endTurnOf,
  passTurn,
  settleBoard,
} from './party';
import { removeSpecials } from './specialCells';
import { applyPowerUp, canPlaceNow, isValidUse } from './powerUps';
import { placeAndReact } from './reaction';
import type { BoardShape } from './shapes';
import type {
  Action,
  ActionResult,
  GameState,
  MoveResult,
  PartyAction,
  PartyOptions,
  Player,
  Position,
  PowerUp,
} from './types';
import { isWalledOff, takeFrozenBalls } from './zones';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/**
 * `ai` is how many AI players take the last seats, or which seats they have. Seats without an
 * entry in `names` are called "Player 1", "Player 2" and so on. With `party`, it is a Party
 * game. Those have crates, but no zones or special cells unless asked for. `firstId` has the
 * first turn.
 */
export function createGame(
  playerCount: number,
  ai: number | readonly number[],
  boardSize: number,
  names: readonly string[] = [],
  boardShape: BoardShape = 'square',
  party: (Pick<PartyOptions, 'seed'> & Partial<PartyOptions>) | null = null,
  firstId = 0,
): GameState {
  if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new RangeError(`Player count must be ${MIN_PLAYERS}-${MAX_PLAYERS}, got ${playerCount}`);
  }
  if (typeof ai === 'number' && (ai < 0 || ai > playerCount)) {
    throw new RangeError(`AI count must be 0-${playerCount}, got ${ai}`);
  }

  const isAI = (id: number) =>
    typeof ai === 'number' ? id >= playerCount - ai : ai.includes(id);
  const players = Array.from(
    { length: playerCount },
    (_, id): Player => ({ id, isAI: isAI(id), name: names[id] ?? `Player ${id + 1}` }),
  );

  return {
    board: createBoard(boardSize, boardShape),
    players,
    currentPlayerId: firstId,
    moverId: firstId,
    phase: 'playing',
    moves: [],
    actions: [],
    winnerId: null,
    party: party && createParty({ ...PARTY_DEFAULTS, ...party }, playerCount),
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
  return !hasMoved(state, playerId) || hasBalls(state.board, playerId);
}

export function hasMoved(state: GameState, playerId: number): boolean {
  return state.moves.some((move) => move.playerId === playerId);
}

/** Plays the current player's move without mutating `state`. Returns null if it is illegal. */
export function playMove(state: GameState, { x, y }: Position): MoveResult | null {
  if (!isLegalMove(state, { x, y })) return null;

  const move = { x, y, playerId: state.currentPlayerId };
  const board = cloneBoard(state.board);
  const waves = placeAndReact(board, move, move.playerId, {
    shields: state.party?.shields,
    isWall: (cell) => isWalledOff(state.party, cell),
  });
  takeFrozenBalls(board, state.board, state.party, move.playerId);
  const party = state.party && cloneParty(state.party);
  if (party) {
    endTurnOf(party, state.board, move.playerId, waves.length > 0);
    settleBoard(party, board);
  }
  const next = endIfWon({
    ...state,
    board,
    moves: [...state.moves, move],
    actions: logAction(state, { x, y }),
    party,
  });

  return { move, waves, state: next.phase === 'playing' ? endTurn(next) : next };
}

/** In a Party game, this changes `state.board`, so that has to be a copy already. */
function endIfWon(state: GameState): GameState {
  const alive = state.players.filter((player) => isAlive(state, player.id));
  if (alive.length !== 1) return state;
  // The winner gets the whole board.
  const party = state.party && { ...state.party, zone: null };
  if (party) removeSpecials(state.board);
  return { ...state, party, phase: 'gameover', winnerId: alive[0].id };
}

/**
 * Passes the turn to the next player who can do something with it. In a Party game, people can be
 * made to skip it, and a zone can leave them without a move or clear the board of their last balls. `missed` is
 * the current player, if they had no move either.
 * Changes `state.party` and `state.board`, so those have to be copies already.
 */
function endTurn(state: GameState, missed: number[] = []): GameState {
  const { board, party } = state;
  if (party) party.missed = missed;
  for (;;) {
    const fromId = state.currentPlayerId;
    const nextId = nextAlivePlayer(state);
    state = { ...state, currentPlayerId: nextId, moverId: nextId };
    if (!party) return state;

    passTurn(party, board, fromId, nextId);
    state = endIfWon(state);
    if (state.phase === 'gameover') return state;
    if (!isAlive(state, nextId)) continue;
    if (party.skipped[nextId] === 'due') party.skipped[nextId] = 'done';
    else if (canMove(state)) return state;
    endTurnOf(party, board, nextId, false);
    party.missed.push(nextId);
  }
}

function canMove(state: GameState): boolean {
  return allPositions(state.board).some((position) => isLegalMove(state, position));
}

/**
 * Whether it is something to do before placing a ball. The turn goes on after it, unless it
 * leaves the player without a move.
 */
export function isPartyAction(action: Action): action is PartyAction {
  return typeof action === 'object' && !('x' in action);
}

/** Whether an action that led to `after` leaves the same player's turn going. */
export function isTurnGoingOn(action: Action, after: GameState): boolean {
  if (action === 'hint') return true;
  return isPartyAction(action) && ('pick' in action || after.party!.used > 0);
}

/** Plays any kind of action without mutating `state`. Returns null if it is not allowed. */
export function playAction(state: GameState, action: Action): ActionResult | null {
  if (typeof action === 'object' && 'x' in action) {
    const move = playMove(state, action);
    return move && { move, state: move.state };
  }

  if (action === 'hint') {
    if (state.phase !== 'playing' || hasHint(state)) return null;
    return { move: null, state: { ...state, actions: logAction(state, action) } };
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
  if (party) endTurnOf(party, state.board, state.currentPlayerId, false);
  const board = cloneBoard(state.board);
  return { move: null, state: endTurn({ ...state, board, actions, party }) };
}

/** Whether whoever is moving has asked for a hint. It lasts until they have placed their ball. */
export function hasHint({ actions, moverId }: GameState): boolean {
  const before = actions.findLastIndex(
    (played) => played.moverId !== moverId || !(isPartyAction(played.action) || played.action === 'hint'),
  );
  return actions.slice(before + 1).some(({ action }) => action === 'hint');
}

/** How many hints someone has asked for in this game. */
export function countHints({ actions }: GameState, playerId: number): number {
  return actions.filter(({ action, moverId }) => action === 'hint' && moverId === playerId).length;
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
  const next = endIfWon({ ...state, board, party, actions });
  if (next.phase === 'gameover' || canMove(next)) return { move: null, effect, state: next };
  endTurnOf(party, board, state.currentPlayerId, false);
  return { move: null, effect, state: endTurn(next, [state.currentPlayerId]) };
}

/** Whether the current player has a power-up and can still use one this turn. */
export function canUsePowerUp({ party, currentPlayerId }: GameState, powerUp: PowerUp): boolean {
  if (!party || party.used >= party.usesPerTurn) return false;
  return party.saved[currentPlayerId].includes(powerUp);
}

/** Saves one of the power-ups on offer, or returns null if that is not possible. */
function pickPowerUp({ party: before, currentPlayerId }: GameState, powerUp: PowerUp) {
  const party = cloneParty(before!);
  if (!canPick(party, currentPlayerId)) return null;
  if (!party.offers[currentPlayerId]!.includes(powerUp)) return null;
  party.saved[currentPlayerId].push(powerUp);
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
 * Returns to just before the last thing a human did besides asking for a hint, or that was done because they
 * ran out of time. This also takes back any AI replies to it, because stopping on an
 * AI's turn would only have it move again. A hint that whoever is up then asked for since comes
 * along, so that undoing does not give them endless hints.
 */
export function undo(state: GameState, play: typeof playAction = playAction): GameState {
  const index = lastHumanActionIndex(state);
  if (index < 0) return state;

  const { party, players } = state;
  const firstId = state.actions[0].moverId;
  const start: GameState = {
    ...state,
    board: clearBoard(state.board),
    currentPlayerId: firstId,
    moverId: firstId,
    phase: 'playing',
    moves: [],
    actions: [],
    winnerId: null,
    party: party && createParty(party, players.length),
  };
  const before = state.actions
    .slice(0, index)
    .reduce((current, { action }) => play(current, action)!.state, start);
  const isHintUndone = countHints(state, before.moverId) > countHints(before, before.moverId);
  return (isHintUndone && playAction(before, 'hint')?.state) || before;
}

function lastHumanActionIndex(state: GameState): number {
  return state.actions.findLastIndex(
    ({ action, moverId }) => action !== 'hint' && !state.players[moverId].isAI,
  );
}
