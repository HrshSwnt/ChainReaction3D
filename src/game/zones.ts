import { allPositions, getCell } from './board';
import type { Board, PartyState, Position, Zone } from './types';

/** How long a zone stays closed. It is announced one round before. */
export const CLOSED_ROUNDS = 3;
/** The share of the board that a zone can cover. */
const SMALLEST_SHARE = 0.25;
const LARGEST_SHARE = 0.4;
/** In cells. Keeps zones from being thin strips. */
const SHORTEST_SIDE = 2;

type Area = Pick<Zone, 'x' | 'y' | 'width' | 'height'>;

/** By board, because working them out takes a while and they never change. */
const knownAreas = new Map<string, readonly Area[]>();

/** Every rectangle that could be closed on a board. Gaps do not count towards its share. */
export function getZoneAreas(board: Board): readonly Area[] {
  const key = `${board.shape} ${board.size}`;
  let areas = knownAreas.get(key);
  if (!areas) knownAreas.set(key, (areas = findAreas(board)));
  return areas;
}

function findAreas(board: Board): Area[] {
  const cells = allPositions(board);
  const starts = Array.from({ length: board.size }, (_, i) => i);
  const sides = starts.map((i) => i + 1).filter((side) => side >= SHORTEST_SIDE);
  const areas = starts.flatMap((x) =>
    starts.flatMap((y) => sides.flatMap((width) => sides.map((height) => ({ x, y, width, height })))),
  );
  return areas.filter((area) => {
    if (area.x + area.width > board.size || area.y + area.height > board.size) return false;
    const share = cells.filter((position) => isInArea(area, position)).length / cells.length;
    return share >= SMALLEST_SHARE && share <= LARGEST_SHARE;
  });
}

export function isInArea({ x, y, width, height }: Area, position: Position): boolean {
  return (
    position.x >= x && position.x < x + width && position.y >= y && position.y < y + height
  );
}

/** Whether a zone keeps balls out during a round, rather than only being announced. */
export function isClosedIn(zone: Zone | null, round: number): zone is Zone {
  return zone !== null && round >= zone.closesAt && round < zone.opensAt;
}

/** How many more rounds the zone on the board stays closed, including this one. */
export function getRoundsClosed({ zone, round }: PartyState): number {
  return isClosedIn(zone, round) ? zone.opensAt - round : 0;
}

/** Whether a cell is in a zone that is closed right now. */
export function isClosedOff(party: PartyState | null, position: Position): boolean {
  return !!party && isClosedIn(party.zone, party.round) && isInArea(party.zone, position);
}

/** Whether a zone does not even let reactions in during a round. */
export function isWallIn(zone: Zone | null, round: number): zone is Zone {
  return isClosedIn(zone, round) && zone.kind !== 'closed';
}

/** Whether a cell is in a zone that swallows balls right now. Nothing can be done to it. */
export function isWalledOff(party: PartyState | null, position: Position): boolean {
  return !!party && isWallIn(party.zone, party.round) && isInArea(party.zone, position);
}

/** Whether what is in a cell is about to vanish. */
export function isDoomed(party: PartyState | null, position: Position): boolean {
  if (party?.zone?.kind !== 'clear') return false;
  return party.round < party.zone.closesAt && isInArea(party.zone, position);
}

/** Everyone with a ball in a cell that is not walled off. */
export function getOwnersOutside(board: Board, isWall: (position: Position) => boolean) {
  const owners = new Set<number>();
  for (const position of allPositions(board)) {
    const { owner } = getCell(board, position)!;
    if (owner !== null && !isWall(position)) owners.add(owner);
  }
  return owners;
}

/** Empties an area. Changes `board`. */
export function clearArea(board: Board, area: Area) {
  for (const position of allPositions(board)) {
    if (!isInArea(area, position)) continue;
    const cell = getCell(board, position)!;
    Object.assign(cell, { owner: null, count: 0 });
    delete cell.special;
  }
}

/**
 * Hands over the frozen balls of everyone who had balls outside the zone in `before`, and has
 * lost the last of them to `playerId`. Changes `board`.
 */
export function takeFrozenBalls(
  board: Board,
  before: Board,
  party: PartyState | null,
  playerId: number,
) {
  const { zone, round } = party ?? { zone: null, round: 0 };
  if (!isWallIn(zone, round) || zone.kind !== 'freeze') return;
  const isFrozen = (position: Position) => isInArea(zone, position);
  const left = getOwnersOutside(board, isFrozen);
  const beaten = getOwnersOutside(before, isFrozen);
  for (const position of allPositions(board)) {
    const cell = getCell(board, position)!;
    if (cell.owner === null || cell.owner === playerId || !isFrozen(position)) continue;
    if (beaten.has(cell.owner) && !left.has(cell.owner)) cell.owner = playerId;
  }
}
