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
  PlayerPowerUp,
  Position,
  PowerUp,
  ZoneChoice,
  ZoneKind,
} from './types';
import { CLOSED_ROUNDS, clearArea, getOwnersOutside, getZoneAreas, isInArea } from './zones';

/** The bar is full at this many points, and choosing a power-up takes them away again. */
export const BAR_SIZE = 6;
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

/** Before this many rounds, hardly anyone has enough balls to be far behind. */
export const CATCH_UP_ROUND = 3;
/** What those who are catching up get every turn, whether or not anything explodes. */
const CATCH_UP_POINTS = 1;
/** What a full bar offers them: the power-ups that win the most games. */
export const BEST_POWER_UPS: readonly PowerUp[] = ['double', 'fuse', 'steal'];

/** What a Party game has unless asked for something else. */
export const PARTY_DEFAULTS: Omit<PartyOptions, 'seed'> = {
  hasCrates: true,
  zones: 'none',
  hasSpecialCells: false,
  stackSize: 2,
  usesPerTurn: 1,
  hasCatchUp: false,
  trailing: [],
};

export function createParty(options: PartyOptions, playerCount: number): PartyState {
  const { seed, hasCrates, zones, hasSpecialCells } = options;
  const { stackSize, usesPerTurn, hasCatchUp, trailing } = options;
  const forEach = <T>(create: () => T) => Array.from({ length: playerCount }, create);
  return {
    ...{ seed, hasCrates, zones, hasSpecialCells },
    ...{ stackSize, usesPerTurn, hasCatchUp, trailing },
    random: seed,
    round: 0,
    turnsLeft: playerCount,
    points: forEach(() => 0),
    offers: forEach(() => null),
    saved: forEach(() => []),
    used: 0,
    crates: [],
    shields: [],
    grounded: [],
    skipped: forEach(() => null),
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
    skipped: [...party.skipped],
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

/** How many power-ups someone can have at once. Without a stack, that is the one for their next turn. */
export function getRoom({ stackSize }: Pick<PartyOptions, 'stackSize'>): number {
  return Math.max(1, stackSize);
}

export function hasRoom(party: PartyState, playerId: number): boolean {
  return party.saved[playerId].length < getRoom(party);
}

/**
 * Whether the current player can pick from what a full bar offers. Without a stack, that has to be
 * before they use something, because what they pick would be gone at the end of their turn.
 */
export function canPick(party: PartyState, playerId: number): boolean {
  const isInTime = party.stackSize > 0 || party.used === 0;
  return party.offers[playerId] !== null && hasRoom(party, playerId) && isInTime;
}

/** Whether someone is so far behind on the board that they get help. */
export function isCatchingUp(party: PartyState, board: Board, playerId: number): boolean {
  const isByScore = party.trailing.length > 0;
  if (!party.hasCatchUp || isByScore || party.round < CATCH_UP_ROUND) return false;
  const balls = party.points.map(() => 0);
  for (const { owner, count } of getCells(board)) if (owner !== null) balls[owner] += count;
  return balls[playerId] * 2 <= Math.max(...balls);
}

/** Whether someone gets any help, for being behind on the board or in the score. */
export function getsHelp(party: PartyState, board: Board, playerId: number): boolean {
  return party.trailing.includes(playerId) || isCatchingUp(party, board, playerId);
}

/**
 * Brings someone's power bar and power-ups up to date at the end of their turn. `board` is as it
 * was before their ball, and `hasReaction` tells whether that set something off.
 *
 * Every turn in a row without a reaction counts. From the third on, the bar loses 1 point, then 2
 * and so on. A full bar keeps its points. Changes `party`.
 */
export function endTurnOf(party: PartyState, board: Board, playerId: number, hasReaction: boolean) {
  dropUnused(party, playerId);
  const isHelped = isCatchingUp(party, board, playerId);
  if (hasReaction || isHelped) party.quietTurns[playerId] = 0;
  else party.quietTurns[playerId]++;
  if (party.offers[playerId]) return;

  let points = party.points[playerId];
  if (hasReaction) {
    const cells = getCells(board);
    const isEarly = cells.filter(({ owner }) => owner !== null).length * 2 < cells.length;
    const isDoubled = isHelped || party.trailing.includes(playerId);
    points += (isEarly ? EARLY_POINTS : LATE_POINTS) * (isDoubled ? 2 : 1);
  }
  if (isHelped && points < BAR_SIZE) points += CATCH_UP_POINTS;
  points -= Math.max(0, party.quietTurns[playerId] - DRAIN_TURN + 1);
  party.points[playerId] = Math.max(0, points);
  if (points < BAR_SIZE) return;

  const pool = isHelped ? BEST_POWER_UPS : POWER_UPS;
  const first = draw(party, pool);
  const second = draw(party, pool.filter((powerUp) => powerUp !== first));
  party.offers[playerId] = [first, second];
}

/**
 * Without a stack, whatever someone did not use on their turn is gone, including what their full
 * bar offers. Only what they found by using something is kept for their next turn.
 */
function dropUnused(party: PartyState, playerId: number) {
  if (party.stackSize > 0) return;
  if (party.used === 0) party.saved[playerId] = [];
  if (!party.offers[playerId]) return;
  party.offers[playerId] = null;
  party.points[playerId] -= BAR_SIZE;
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
    if (hasRoom(party, owner)) party.saved[owner].push(draw(party, POWER_UPS));
    return false;
  });
}

/** Passes the turn from one player to the next. Changes `party` and `board`. */
export function passTurn(party: PartyState, board: Board, fromId: number, toId: number) {
  party.used = 0;
  party.grounded = party.grounded.filter((id) => id !== fromId);
  if (party.skipped[toId] === 'done') party.skipped[toId] = null;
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
  party.used++;
}

/** Whether Grounded or Skip can be used on a player. */
export function canHoldBack(
  { board, currentPlayerId, party }: GameState,
  use: PlayerPowerUp,
  playerId: number,
): boolean {
  if (playerId === currentPlayerId || countBalls(board, playerId) === 0) return false;
  if (use === 'skip') return party!.skipped[playerId] === null;
  // It would be wasted on a turn that they will miss.
  return !party!.grounded.includes(playerId) && party!.skipped[playerId] !== 'due';
}

/** How many power-ups were saved by an action, from a full bar or from crates. */
export function countGained(
  { party: before }: GameState,
  { state, effect }: ActionResult,
): number {
  const count = (party: PartyState | null) => party!.saved.flat().length;
  return count(state.party) - count(before) + (effect ? 1 : 0);
}
