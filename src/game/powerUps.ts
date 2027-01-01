import { allPositions, canPlace, cloneBoard, getCell, getCriticalMass, getNeighbors } from './board';
import { canGround, cloneParty, draw, getEmptyCells, isShielded, spend } from './party';
import { placeAndReact } from './reaction';
import type { Board, GameState, PowerUp, PowerUpEffect, PowerUpUse, Position } from './types';

/** How many balls Scatter drops. */
const SCATTERED_BALLS = 3;

/** Where the current player may place a ball. */
export function canPlaceNow({ board, party, currentPlayerId }: GameState, position: Position) {
  const isGrounded = party?.grounded.includes(currentPlayerId);
  return isGrounded
    ? getCell(board, position)?.owner === currentPlayerId
    : canPlace(board, position, currentPlayerId);
}

/** Whether the current player's power-up can be aimed like this. Does not check they have it. */
export function isValidUse(state: GameState, action: PowerUpUse): boolean {
  const { board, party, currentPlayerId } = state;
  switch (action.use) {
    case 'double':
      return canPlaceNow(state, action.at);
    case 'fuse':
    case 'shield':
      return getCell(board, action.at)?.owner === currentPlayerId;
    case 'steal': {
      const owner = getCell(board, action.at)?.owner ?? null;
      return (
        owner !== null &&
        owner !== currentPlayerId &&
        !isShielded(party, action.at) &&
        getNeighbors(board, action.at).some((p) => getCell(board, p)!.owner === currentPlayerId)
      );
    }
    case 'grounded':
      return canGround(state, action.playerId);
    case 'scatter':
      return getEmptyCells(board).length > 0;
  }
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
): { board: Board; party: NonNullable<GameState['party']>; effect: PowerUpEffect } {
  const { currentPlayerId } = state;
  const board = cloneBoard(state.board);
  const party = cloneParty(state.party!);
  const effect: PowerUpEffect = { action, playerId: currentPlayerId, waves: [], landed: [] };
  spend(party, currentPlayerId, action.use);

  switch (action.use) {
    case 'double':
    case 'fuse': {
      const { at } = action;
      const count =
        action.use === 'double' ? 1 : getCriticalMass(board, at) - getCell(board, at)!.count;
      effect.landed = Array.from({ length: count }, () => at);
      effect.waves = placeAndReact(board, at, currentPlayerId, { count, shields: party.shields });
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
        const empty = getEmptyCells(board);
        if (empty.length === 0) break;
        const position = draw(party, empty);
        Object.assign(getCell(board, position)!, { owner: currentPlayerId, count: 1 });
        effect.landed.push(position);
      }
      break;
  }
  return { board, party, effect };
}
