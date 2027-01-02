import { BOARD_SIZES, GAME_MODES } from '../app/settings';
import type { GameMode } from '../app/settings';
import { createBoard, getCells } from '../game/board';
import { BOARD_SHAPES } from '../game/shapes';
import type { BoardShape } from '../game/shapes';

/** What changes by itself from game to game in a series: nothing, the board, or also the mode. */
export const SURPRISES = ['none', 'board', 'all'] as const;
export type Surprise = (typeof SURPRISES)[number];

/** What a game is played on. */
export interface Setup {
  mode: GameMode;
  boardSize: number;
  boardShape: BoardShape;
}

/** With fewer cells for each player, some would be out almost at once. */
const MIN_CELLS_EACH = 4;
/** A game takes nearly two turns for every cell, so these keep it from dragging on. */
const MAX_CELLS_EACH = 32;
const MAX_CELLS = 100;

/**
 * Picks what to play next in a series, given what has been played so far. Prefers whatever has
 * come up least, so that a series sees as much as possible.
 */
export function pickSurprise(
  past: readonly Setup[],
  surprise: Exclude<Surprise, 'none'>,
  playerCount: number,
  random: () => number = Math.random,
): Setup {
  const last = past[past.length - 1];
  const mode = surprise === 'all' ? pickRarest(past, 'mode', GAME_MODES, random) : last.mode;
  const shapes = BOARD_SHAPES.filter((shape) => shape !== last.boardShape);
  const boardShape = pickRarest(past, 'boardShape', shapes, random);
  const boardSize = pickSize(past, boardShape, playerCount, random);
  return { mode, boardSize, boardShape };
}

/** Picks a size that suits the shape and number of players. */
export function pickSize(
  past: readonly Setup[],
  shape: BoardShape,
  playerCount: number,
  random: () => number,
): number {
  const sizes = BOARD_SIZES.filter((size) => isFitting(size, shape, playerCount));
  return pickRarest(past, 'boardSize', sizes, random);
}

function pickRarest<K extends keyof Setup>(
  past: readonly Setup[],
  key: K,
  options: readonly Setup[K][],
  random: () => number,
): Setup[K] {
  const counts = options.map((option) => past.filter((setup) => setup[key] === option).length);
  const rarest = options.filter((_, i) => counts[i] === Math.min(...counts));
  return rarest[Math.floor(random() * rarest.length)];
}

/** Whether a game on this board is neither too crowded nor too long. */
export function isFitting(size: number, shape: BoardShape, playerCount: number): boolean {
  const cells = getCells(createBoard(size, shape)).length;
  return (
    cells >= MIN_CELLS_EACH * playerCount && cells <= Math.min(MAX_CELLS, MAX_CELLS_EACH * playerCount)
  );
}
