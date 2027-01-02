import { allPositions, countBalls, getCell, getCells, isSame } from './board';
import { draw } from './random';
import { changeCells, isBlock } from './specialCells';
import { POWER_UPS, ZONE_KINDS } from './types';
import type {
  ActionResult,
  Board,
  GameState,
  PartyOptions,
  PartyState,
  Position,
  PowerUp,
  ZoneChoice,
  ZoneKind,
} from './types';
import { CLOSED_ROUNDS, clearArea, getOwnersOutside, getZoneAreas, isInArea } from './zones';

/** The bar is full at this many points, and choosing a power-up takes them away again. */
export const BAR_SIZE = 6;
export const MAX_SAVED = 2;
/** What a turn with a reaction earns while less than half of the board is taken, and after. */
const EARLY_POINTS = 3;
const LATE_POINTS = 1;

/**
 * Crates land whenever this many rounds have been played. Zones come in between: they are
 * announced when the crates unlock, and gone when the next ones land. Without crates, zones
 * and special cells still come at the same times.
 */
export const CRATE_ROUNDS = 5;
const CELLS_PER_CRATE = 60;
/** New special cells come between zones and crates, every CRATE_ROUNDS from this round on. */
const FIRST_SPECIALS = 3;
/** Per game. Undoing more than this would have some games go on forever. */
const MAX_CLEARS = 2;

/** The bar starts to drain on this many turns in a row without a reaction, then ever faster. */
const DRAIN_TURN = 3;

export function createParty(
  { seed, hasCrates, zones, hasSpecialCells }: PartyOptions,
  playerCount: number,
): PartyState {
  const forEach = <T>(create: () => T) => Array.from({ length: playerCount }, create);
  return {
    ...{ seed, hasCrates, zones, hasSpecialCells },
    random: seed,
    round: 0,
    turnsLeft: playerCount,
    points: forEach(() => 0),
    offers: forEach(() => null),
    saved: forEach(() => []),
    hasUsedPowerUp: false,
    crates: [],
    shields: [],
    grounded: [],
    clearsLeft: MAX_CLEARS,
    zone: null,
    quietTurns: forEach(() => 0),
    missed: [],
  };
}

/** A copy to change. Written out because the AI makes thousands of them each turn. */
export function cloneParty(party: PartyState): PartyState {
  return {
    ...party,
    points: [...party.points],
    offers: [...party.offers],
    saved: party.saved.map((saved) => [...saved]),
    crates: party.crates.map((crate) => ({ ...crate })),
    shields: [...party.shields],
    grounded: [...party.grounded],
    quietTurns: [...party.quietTurns],
    missed: [...party.missed],
  };
}

/** Where crates and scattered balls can land. */
export function getEmptyCells(board: Board): Position[] {
  return allPositions(board).filter((position) => {
    const cell = getCell(board, position)!;
    return cell.owner === null && !isBlock(cell);
  });
}

/** Fills the current player's bar after a reaction. Changes `party`. */
export function rewardReaction(party: PartyState, { board, currentPlayerId }: GameState) {
  party.quietTurns[currentPlayerId] = 0;
  if (party.offers[currentPlayerId]) return;
  const cells = getCells(board);
  const isEarly = cells.filter(({ owner }) => owner !== null).length * 2 < cells.length;
  party.points[currentPlayerId] += isEarly ? EARLY_POINTS : LATE_POINTS;
  if (party.points[currentPlayerId] < BAR_SIZE) return;

  const first = draw(party, POWER_UPS);
  const second = draw(party, POWER_UPS.filter((powerUp) => powerUp !== first));
  party.offers[currentPlayerId] = [first, second];
}

/**
 * Drains a bar after a turn without a reaction: 1 point for the third in a row, 2 for the
 * fourth and so on. A full bar keeps its points. Changes `party`.
 */
export function drainBar(party: PartyState, playerId: number) {
  const lost = ++party.quietTurns[playerId] - DRAIN_TURN + 1;
  if (lost <= 0 || party.offers[playerId]) return;
  party.points[playerId] = Math.max(0, party.points[playerId] - lost);
}

/** Brings crates and shields up to date after balls have moved. Changes `party`. */
export function settleBoard(party: PartyState, board: Board) {
  party.shields = party.shields.filter(
    (shield) => getCell(board, shield)!.owner === shield.playerId,
  );
  party.crates = party.crates.filter((crate) => {
    const { owner } = getCell(board, crate)!;
    if (crate.isLocked || owner === null) return true;
    // With no room to save it, the power-up is lost.
    if (party.saved[owner].length < MAX_SAVED) party.saved[owner].push(draw(party, POWER_UPS));
    return false;
  });
}

/** Passes the turn from one player to the next. Changes `party` and `board`. */
export function passTurn(party: PartyState, board: Board, fromId: number, toId: number) {
  party.hasUsedPowerUp = false;
  party.grounded = party.grounded.filter((id) => id !== fromId);
  party.shields = party.shields.filter(({ playerId }) => playerId !== toId);
  const { round, turnsLeft } = countTurns(party, fromId, toId, party.saved.length);
  party.turnsLeft = turnsLeft;
  if (round > party.round) startRound(party, board);
}

/**
 * Which round it is once the turn has passed from one player to another.
 *
 * Whoever moves first after something new appears has the first pick. That would always be the
 * same player, so the last round before new crates is a turn longer. Everything after it then
 * happens before the next player's turn instead.
 */
export function countTurns(
  { round, turnsLeft }: Pick<PartyState, 'round' | 'turnsLeft'>,
  fromId: number,
  toId: number,
  playerCount: number,
): { round: number; turnsLeft: number } {
  const passed = toId > fromId ? toId - fromId : toId - fromId + playerCount;
  if (passed < turnsLeft) return { round, turnsLeft: turnsLeft - passed };
  const isLonger = (round + 1) % CRATE_ROUNDS === CRATE_ROUNDS - 1;
  const length = playerCount + (isLonger ? 1 : 0);
  return { round: round + 1, turnsLeft: turnsLeft - passed + length };
}

function startRound(party: PartyState, board: Board) {
  party.round++;
  for (const crate of party.crates) crate.isLocked = false;
  settleBoard(party, board);

  if (party.zone && party.round >= party.zone.opensAt) party.zone = null;
  if (party.zone?.kind === 'clear' && party.round === party.zone.closesAt) clearZone(party, board);
  if (party.hasCrates && party.round % CRATE_ROUNDS === 0) dropCrates(party, board);
  if (party.zones !== 'none' && party.round > 1 && party.round % CRATE_ROUNDS === 1) {
    announceZone(party, board, party.zones);
  }
  if (party.hasSpecialCells && party.round % CRATE_ROUNDS === FIRST_SPECIALS) {
    changeCells(party, board);
  }
}

/**
 * The same game without anything new that luck would bring, for the AI to think ahead with. It
 * must not find out what comes next.
 */
export function withoutSurprises(state: GameState): GameState {
  const { party } = state;
  if (!party) return state;
  const nothingNew = { zones: 'none', hasSpecialCells: false } as const;
  return { ...state, party: { ...party, ...nothingNew } };
}

function announceZone(party: PartyState, board: Board, choice: Exclude<ZoneChoice, 'none'>) {
  const closesAt = party.round + 1;
  let kind: ZoneKind = choice === 'mixed' ? draw(party, ZONE_KINDS) : choice;
  if (kind === 'clear' && party.clearsLeft-- <= 0) {
    party.clearsLeft = 0;
    kind = draw(party, ZONE_KINDS.filter((other) => other !== 'clear'));
  }
  const area = draw(party, getZoneAreas(board));
  party.zone = { ...area, kind, closesAt, opensAt: closesAt + CLOSED_ROUNDS };
}

function clearZone(party: PartyState, board: Board) {
  const isInside = (position: Position) => isInArea(party.zone!, position);
  // Without any balls outside, nobody would be left.
  if (getOwnersOutside(board, isInside).size === 0) {
    party.zone = null;
    return;
  }
  clearArea(board, party.zone!);
  party.crates = party.crates.filter((crate) => !isInside(crate));
  settleBoard(party, board);
}

function dropCrates(party: PartyState, board: Board) {
  const count = Math.ceil(allPositions(board).length / CELLS_PER_CRATE);
  for (let i = 0; i < count; i++) {
    const free = getEmptyCells(board).filter(
      (position) =>
        !getCell(board, position)!.special &&
        !party.crates.some((crate) => isSame(crate, position)),
    );
    if (free.length > 0) party.crates.push({ ...draw(party, free), isLocked: true });
  }
}

export function isShielded(party: PartyState | null, position: Position): boolean {
  return party?.shields.some((shield) => isSame(shield, position)) ?? false;
}

/** Takes a power-up out of a player's saved ones. Changes `party`. */
export function spend(party: PartyState, playerId: number, powerUp: PowerUp) {
  party.saved[playerId].splice(party.saved[playerId].indexOf(powerUp), 1);
  party.hasUsedPowerUp = true;
}

/** Whether a player could be made to add to their own cells only. */
export function canGround({ board, currentPlayerId, party }: GameState, playerId: number): boolean {
  return (
    playerId !== currentPlayerId &&
    !party!.grounded.includes(playerId) &&
    countBalls(board, playerId) > 0
  );
}

/** How many power-ups were saved by an action, from a full bar or from crates. */
export function countGained(
  { party: before }: GameState,
  { state, effect }: ActionResult,
): number {
  const count = (party: PartyState | null) => party!.saved.flat().length;
  return count(state.party) - count(before) + (effect ? 1 : 0);
}
