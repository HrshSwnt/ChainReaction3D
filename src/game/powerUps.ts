import { allPositions, canPlace, cloneBoard, getCell, getCriticalMass, getNeighbors } from './board';
import { canGround, cloneParty, getEmptyCells, isShielded, spend } from './party';
import { draw } from './random';
import { placeAndReact } from './reaction';
import { isClosedOff, isWalledOff, takeFrozenBalls } from './zones';
import type {
  Board,
  GameState,
  PartyState,
  PowerUp,
  PowerUpEffect,
  PowerUpUse,
  Position,
} from './types';

/** How many balls Scatter drops. */
const SCATTERED_BALLS = 3;

/** Where the current player may place a ball. */
export function canPlaceNow(state: GameState, position: Position): boolean {
  const { board, party, currentPlayerId } = state;
  if (isClosedOff(party, position)) return false;
  return party?.grounded.includes(currentPlayerId)
    ? getCell(board, position)?.owner === currentPlayerId
    : canPlace(board, position, currentPlayerId);
}

/** Whether the current player's power-up can be aimed like this. Does not check they have it. */
export function isValidUse(state: GameState, action: PowerUpUse): boolean {
  const { board, party, currentPlayerId } = state;
  if ('at' in action && isWalledOff(party, action.at)) return false;
  const isOwn = (p: Position) =>
    getCell(board, p)?.owner === currentPlayerId && !isWalledOff(party, p);
  switch (action.use) {
    case 'double':
      return canPlaceNow(state, action.at);
    case 'fuse':
      return isOwn(action.at);
    case 'shield':
      return isOwn(action.at) && !isShielded(party, action.at);
    case 'steal': {
      const owner = getCell(board, action.at)?.owner ?? null;
      return (
        owner !== null &&
        owner !== currentPlayerId &&
        !isShielded(party, action.at) &&
        getNeighbors(board, action.at).some(isOwn)
      );
    }
    case 'grounded':
      return canGround(state, action.playerId);
    case 'scatter':
      return getLandingCells(board, party!).length > 0;
  }
}

/** Where Scatter can drop balls. */
function getLandingCells(board: Board, party: PartyState): Position[] {
  return getEmptyCells(board).filter((position) => !isWalledOff(party, position));
}

/** Aims a power-up by pointing at a cell. Null if that is not possible. */
export function aimAt(state: GameState, use: PowerUp, at: Position): PowerUpUse | null {
  const owner = getCell(state.board, at)?.owner ?? null;
  if (use === 'scatter' || (use === 'grounded' && owner === null)) return null;
  const action: PowerUpUse = use === 'grounded' ? { use, playerId: owner! } : { use, at };
  return isValidUse(state, action) ? action : null;
}

/** Every cell that a power-up can be aimed at. */
export function getTargets(state: GameState, use: PowerUp): Position[] {
  return allPositions(state.board).filter((position) => aimAt(state, use, position));
}

/** Whether a power-up would do anything at all right now. */
export function isUseful(state: GameState, use: PowerUp): boolean {
  return use === 'scatter' ? isValidUse(state, { use }) : getTargets(state, use).length > 0;
}

/** Uses a power-up without mutating `state`. The caller checks that it is allowed. */
export function applyPowerUp(
  state: GameState,
  action: PowerUpUse,
): { board: Board; party: PartyState; effect: PowerUpEffect } {
  const { currentPlayerId } = state;
  const board = cloneBoard(state.board);
  const party = cloneParty(state.party!);
  const effect: PowerUpEffect = { action, playerId: currentPlayerId, waves: [], landed: [] };
  spend(party, currentPlayerId, action.use);

  switch (action.use) {
    case 'double':
    case 'fuse': {
      const { at } = action;
      const missing = getCriticalMass(board, at) - getCell(board, at)!.count;
      // A cell that was special a moment ago can be full enough already.
      const count = action.use === 'double' ? 1 : Math.max(0, missing);
      effect.landed = Array.from({ length: count }, () => at);
      effect.waves = placeAndReact(board, at, currentPlayerId, {
        count,
        shields: party.shields,
        isWall: (position) => isWalledOff(party, position),
      });
      break;
    }
    case 'steal':
      getCell(board, action.at)!.owner = currentPlayerId;
      break;
    case 'shield':
      party.shields.push({ ...action.at, playerId: currentPlayerId });
      break;
    case 'grounded':
      party.grounded.push(action.playerId);
      break;
    case 'scatter':
      for (let i = 0; i < SCATTERED_BALLS; i++) {
        const empty = getLandingCells(board, party);
        if (empty.length === 0) break;
        const position = draw(party, empty);
        Object.assign(getCell(board, position)!, { owner: currentPlayerId, count: 1 });
        effect.landed.push(position);
      }
      break;
  }
  takeFrozenBalls(board, state.board, party, currentPlayerId);
  return { board, party, effect };
}
