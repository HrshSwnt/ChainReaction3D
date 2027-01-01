import { allPositions, getCell, getNeighbors, isSame } from './board';
import { draw, drawNumber } from './random';
import type { Board, Cell, PartyState, Position, SpecialKind } from './types';
import { isClosedOff } from './zones';

/** What the number over a special cell starts at. */
export const SPECIAL_COUNT = 3;
/** The share of the board that changes each time. */
const SMALLEST_SHARE = 0.1;
const LARGEST_SHARE = 0.2;
/** How much of the board can be blocks at once. They add up, because they stay until broken. */
const LARGEST_BLOCK_SHARE = 0.1;
/** One in this many changed cells becomes a block, if it is empty. */
const CELLS_PER_BLOCK = 5;

export function isBlock(cell: Cell | null): boolean {
  return cell?.special?.kind === 'block';
}

/** Counts a special cell down by one. At zero it is a normal cell again. Changes `cell`. */
export function wearDown(cell: Cell) {
  if (!cell.special) return;
  const { kind, left } = cell.special;
  if (left > 1) cell.special = { kind, left: left - 1 };
  else delete cell.special;
}

/** Turns every cell back to normal, except for blocks if they are to be kept. Changes `board`. */
export function removeSpecials(board: Board, { keepBlocks = false } = {}) {
  for (const position of allPositions(board)) {
    const cell = getCell(board, position)!;
    if (!keepBlocks || !isBlock(cell)) delete cell.special;
  }
}

/** Has new special cells appear in random places. Changes `party` and `board`. */
export function changeCells(party: PartyState, board: Board) {
  removeSpecials(board, { keepBlocks: true });
  const cells = allPositions(board);
  const fewest = Math.round(cells.length * SMALLEST_SHARE);
  const most = Math.round(cells.length * LARGEST_SHARE);
  for (let count = drawNumber(party, fewest, most); count > 0; count--) {
    const free = cells.filter(
      (position) =>
        !getCell(board, position)!.special &&
        !isClosedOff(party, position) &&
        !party.crates.some((crate) => isSame(crate, position)),
    );
    if (free.length === 0) return;
    const position = draw(party, free);
    const kind = drawKind(party, board, position);
    getCell(board, position)!.special = { kind, left: SPECIAL_COUNT };
  }
}

function drawKind(party: PartyState, board: Board, position: Position): SpecialKind {
  const cells = allPositions(board);
  const blocks = cells.filter((other) => isBlock(getCell(board, other))).length;
  const canBeBlock =
    getCell(board, position)!.owner === null && blocks + 1 <= cells.length * LARGEST_BLOCK_SHARE;
  if (canBeBlock && drawNumber(party, 1, CELLS_PER_BLOCK) === 1) return 'block';
  // In a corner, a single ball would already set it off.
  const isCorner = getNeighbors(board, position).length <= 2;
  return isCorner ? 'sturdy' : draw(party, ['sturdy', 'unstable'] as const);
}
