import { allPositions, cloneBoard, getCell, getCells, getCriticalMass, getNeighbors } from './board';
import type { Board, Explosion, Position, Shield, Wave } from './types';

interface PlacementOptions {
  /** How many balls to add. */
  count?: number;
  shields?: readonly Shield[];
}

/**
 * Adds a ball for `playerId` and plays out the chain reaction, mutating `board`.
 * The caller is responsible for checking that the placement is legal.
 *
 * The reaction advances in waves. In each wave every cell at critical mass
 * bursts simultaneously, sending exactly one ball to each neighbour and
 * converting those neighbours to the player. Balls are never created or lost,
 * except that an opponent's shield destroys every ball that reaches it.
 *
 * It ends when every cell is back below critical mass, or as soon as the player
 * owns the whole board: a won board can hold too many balls to ever settle.
 */
export function placeAndReact(
  board: Board,
  position: Position,
  playerId: number,
  { count = 1, shields = [] }: PlacementOptions = {},
): Wave[] {
  const cell = getCell(board, position)!;
  cell.owner = playerId;
  cell.count += count;

  const waves: Wave[] = [];
  for (const wave of react(board, [position], playerId, shields)) {
    waves.push(wave);
    if (ownsEveryBall(board, playerId)) break;
  }
  return waves;
}

/**
 * What would happen next on a won board, where the reaction was cut short. It may
 * never end, so take one wave at a time. Only for show: `board` is not changed.
 */
export function continueReaction(board: Board, playerId: number): Generator<Wave, void> {
  return react(cloneBoard(board), allPositions(board), playerId);
}

/** Explodes whichever of `positions` are full, then whatever that fills, and so on. */
function* react(
  board: Board,
  positions: Position[],
  playerId: number,
  shields: readonly Shield[] = [],
): Generator<Wave, void> {
  let unstable = positions.filter((p) => isUnstable(board, p));
  while (unstable.length > 0) {
    const { wave, touched } = explode(board, unstable, playerId, shields);
    yield wave;
    unstable = touched.filter((p) => isUnstable(board, p));
  }
}

function explode(
  board: Board,
  positions: Position[],
  playerId: number,
  shields: readonly Shield[],
): { wave: Wave; touched: Position[] } {
  const explosions: Explosion[] = positions.map((from) => ({
    from,
    to: getNeighbors(board, from),
  }));
  const touched = new Map<number, Position>();
  const touch = (p: Position) => touched.set(p.y * board.size + p.x, p);
  let captured = false;
  const destroyed: Position[] = [];
  const isShielded = ({ x, y }: Position) =>
    shields.some((shield) => shield.playerId !== playerId && shield.x === x && shield.y === y);

  // Every burst leaves its cell before any ball lands, so the order of cells
  // within a wave cannot affect the outcome.
  for (const { from, to } of explosions) {
    const cell = getCell(board, from)!;
    cell.count -= to.length;
    if (cell.count === 0) cell.owner = null;
    touch(from);
  }

  for (const target of explosions.flatMap((explosion) => explosion.to)) {
    if (isShielded(target)) {
      destroyed.push(target);
      continue;
    }
    const cell = getCell(board, target)!;
    if (cell.owner !== null && cell.owner !== playerId) captured = true;
    cell.owner = playerId;
    cell.count++;
    touch(target);
  }

  const wave: Wave = { explosions, captured };
  if (destroyed.length > 0) wave.destroyed = destroyed;
  return { wave, touched: [...touched.values()] };
}

function isUnstable(board: Board, position: Position): boolean {
  return getCell(board, position)!.count >= getCriticalMass(board, position);
}

function ownsEveryBall(board: Board, playerId: number): boolean {
  return getCells(board).every((cell) => cell.owner === null || cell.owner === playerId);
}
