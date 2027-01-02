import { allPositions, getCell, getCriticalMass, getNeighbors } from './board';
import { getLegalMoves, isAlive, playMove } from './engine';
import { getRoom, withoutSurprises } from './party';
import type { Board, GameState, PartyState, Position } from './types';
import { isDoomed, isWalledOff } from './zones';

/** Beyond any score `evaluateBoard` can give. */
const WIN = 1e6;
/** What knocking out the player being moved for is worth: a lot, but less than winning. */
const KNOCK_OUT = 1e5;
/**
 * What things in a Party game are worth, compared with a ball on the board. Found by letting
 * AI players with different values play each other.
 */
export const PARTY_VALUES = { savedPowerUp: 6, lockedCrate: 5, barPoint: 0.25 };
/** Having nothing outside a zone that is about to clear. Being knocked out is worse. */
export const ALL_DOOMED = 500;
/** How many moves to look further ahead on when moving for someone else. */
const SHORTLIST = 10;

/**
 * Picks a move for the current player by playing out each legal one and scoring the
 * resulting board. Returns null only when they cannot move.
 * `random` breaks ties; pass a seeded function for repeatable games.
 *
 * `playerId` is whoever the move should be good for. That is normally whoever decides
 * it, so an AI moving for another player does them as much harm as it can.
 * `positions` are the legal moves to choose from.
 */
export function chooseMove(
  state: GameState,
  random: () => number = Math.random,
  playerId: number = state.moverId,
  positions: readonly Position[] = getLegalMoves(state),
): Position | null {
  const victimId = state.currentPlayerId;
  const isHarmful = playerId !== victimId;
  const rate = (after: GameState) =>
    isHarmful ? scoreHarm(after, playerId, victimId) : scoreFor(after, playerId);

  const imagined = withoutSurprises(state);
  const options = positions.map((position) => {
    const after = playMove(imagined, position)!.state;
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

/** How good a game looks for a player, assuming an opponent moves next. */
export function scoreFor(state: GameState, playerId: number): number {
  if (state.winnerId === playerId) return WIN;
  return isAlive(state, playerId)
    ? evaluateBoard(state.board, playerId, state.party) + evaluateParty(state, playerId)
    : -WIN;
}

export function evaluateParty(
  { board, party }: GameState,
  playerId: number,
  values = PARTY_VALUES,
): number {
  if (!party) return 0;
  // A full bar is as good as a saved power-up if there is room for it.
  const isFull = party.offers[playerId] !== null;
  const powerUps = Math.min(getRoom(party), party.saved[playerId].length + (isFull ? 1 : 0));
  const crates = party.crates.filter(
    (crate) => crate.isLocked && getCell(board, crate)!.owner === playerId,
  );
  return (
    powerUps * values.savedPowerUp +
    crates.length * values.lockedCrate +
    (isFull ? 0 : party.points[playerId] * values.barPoint)
  );
}

/** Higher is better for `playerId` and worse for `victimId`. */
function scoreHarm(state: GameState, playerId: number, victimId: number): number {
  const own = scoreFor(state, playerId);
  if (Math.abs(own) === WIN) return own;
  return own - (isAlive(state, victimId)
    ? evaluateBoard(state.board, victimId, state.party)
    : -KNOCK_OUT);
}

/** The moves that set off an explosion, if it is this player's turn. */
function getExplodingMoves(state: GameState, playerId: number) {
  if (state.currentPlayerId !== playerId) return [];
  return getLegalMoves(state).filter((position) => isCritical(state.board, position));
}

/** Whether one more ball would make the cell explode. */
function isCritical(board: Board, position: Position): boolean {
  return getCell(board, position)!.count >= getCriticalMass(board, position) - 1;
}

/** Neighbouring cells from which an opponent could burst into this one on their next turn. */
function getThreats(
  board: Board,
  position: Position,
  playerId: number,
  party: PartyState | null,
): Position[] {
  if (isWalledOff(party, position)) return [];
  return getNeighbors(board, position).filter((p) => {
    const { owner } = getCell(board, p)!;
    return owner !== null && owner !== playerId && isCritical(board, p) && !isWalledOff(party, p);
  });
}

export function isThreatened(
  { board, party }: GameState,
  position: Position,
  playerId: number,
): boolean {
  return getThreats(board, position, playerId, party).length > 0;
}

/**
 * Higher is better for `playerId`, assuming an opponent moves next. Balls that are about to
 * vanish do not count.
 */
export function evaluateBoard(
  board: Board,
  playerId: number,
  party: PartyState | null = null,
): number {
  let score = 0;
  let isAllDoomed = party?.zone?.kind === 'clear' && party.round < party.zone.closesAt;
  for (const position of allPositions(board)) {
    const cell = getCell(board, position)!;
    if (cell.owner === null || isDoomed(party, position)) continue;
    if (cell.owner !== playerId) {
      score -= cell.count;
      continue;
    }

    isAllDoomed = false;
    score += cell.count;
    const mass = getCriticalMass(board, position);
    const threats = getThreats(board, position, playerId, party);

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
  return isAllDoomed ? score - ALL_DOOMED : score;
}
