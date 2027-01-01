import { allPositions, cloneBoard, getCell, getCriticalMass, getNeighbors } from './board';
import type { Board, Explosion, Position, Shield, Wave } from './types';
import { isBlock, wearDown } from './specialCells';
import { getOwnersOutside } from './zones';

interface Obstacles {
  shields?: readonly Shield[];
  /** Cells that swallow every ball, without anything happening to what is in them. */
  isWall?: (position: Position) => boolean;
}

interface PlacementOptions extends Obstacles {
  /** How many balls to add. */
  count?: number;
}

const isNever = () => false;

/**
 * Adds a ball for `playerId` and plays out the chain reaction, mutating `board`.
 * The caller is responsible for checking that the placement is legal.
 *
 * The reaction advances in waves. In each wave every cell at critical mass
 * bursts simultaneously, sending exactly one ball to each neighbour and
 * converting those neighbours to the player. Balls are never created or lost,
 * except that walls, blocks and an opponent's shield destroy every ball that reaches
 * them, and that unstable cells make up for the ball they are short of.
 *
 * It ends when every cell is back below critical mass, or as soon as the player
 * has won: a won board can hold too many balls to ever settle. Otherwise it always
 * ends, because unstable cells only last for a few explosions.
 */
export function placeAndReact(
  board: Board,
  position: Position,
  playerId: number,
  { count = 1, ...obstacles }: PlacementOptions = {},
): Wave[] {
  const { isWall = isNever } = obstacles;
  // Losing every ball outside the walls knocks a player out. Those who had none are safe.
  const outside = getOwnersOutside(board, isWall);
  const isBeaten = (cell: Position) => {
    const { owner } = getCell(board, cell)!;
    return owner === null || owner === playerId || (isWall(cell) && outside.has(owner));
  };
  const cell = getCell(board, position)!;
  cell.owner = playerId;
  cell.count += count;

  const waves: Wave[] = [];
  for (const wave of react(board, [position], playerId, obstacles)) {
    waves.push(wave);
    if (allPositions(board).every(isBeaten)) break;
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
  obstacles: Obstacles = {},
): Generator<Wave, void> {
  let unstable = positions.filter((p) => isUnstable(board, p));
  while (unstable.length > 0) {
    const { wave, touched } = explode(board, unstable, playerId, obstacles);
    yield wave;
    unstable = touched.filter((p) => isUnstable(board, p));
  }
}

function explode(
  board: Board,
  positions: Position[],
  playerId: number,
  { shields = [], isWall = isNever }: Obstacles,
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
    cell.count = Math.max(0, cell.count - to.length);
    wearDown(cell);
    if (cell.count === 0) cell.owner = null;
    touch(from);
  }

  for (const target of explosions.flatMap((explosion) => explosion.to)) {
    if (isWall(target) || isShielded(target)) {
      destroyed.push(target);
      continue;
    }
    const cell = getCell(board, target)!;
    if (isBlock(cell)) {
      wearDown(cell);
      destroyed.push(target);
      continue;
    }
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
