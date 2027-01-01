import { describe, expect, it } from 'vitest';
import { BOARD_SIZES } from '../app/settings';
import { chooseMove } from './ai';
import {
  allPositions,
  canPlace,
  createBoard,
  getCell,
  getCells,
  getCriticalMass,
  getNeighbors,
} from './board';
import { createGame, playMove, undo } from './engine';
import { formatBoard, parseBoard } from './notation';
import { placeAndReact } from './reaction';
import { BOARD_SHAPES } from './shapes';
import { seededRandom } from './testing';

const boards = BOARD_SHAPES.flatMap((shape) => BOARD_SIZES.map((size) => [shape, size] as const));

describe('board shapes', () => {
  it.each(boards)('%s at size %i is playable', (shape, size) => {
    const board = createBoard(size, shape);
    const positions = allPositions(board);

    // With a single neighbour, a cell would explode on its first ball.
    for (const position of positions) {
      expect(getCriticalMass(board, position)).toBeGreaterThanOrEqual(2);
    }

    // Balls can get from any cell to any other.
    const reached = new Set<string>();
    const queue = [positions[0]];
    for (let next; (next = queue.pop()); ) {
      const key = `${next.x},${next.y}`;
      if (reached.has(key)) continue;
      reached.add(key);
      queue.push(...getNeighbors(board, next));
    }
    expect(reached.size).toBe(positions.length);

    // It fills its outline, which is what the camera fits on the screen.
    for (const axis of ['x', 'y'] as const) {
      const values = positions.map((position) => position[axis]);
      expect([Math.min(...values), Math.max(...values)]).toEqual([0, size - 1]);
    }
  });

  it('draws the shapes the menu promises', () => {
    const draw = (shape: (typeof BOARD_SHAPES)[number]) =>
      formatBoard(createBoard(7, shape)).map((row) =>
        row.replaceAll('..', 'o').replaceAll('##', '-').replaceAll(' ', ''),
      );
    expect(draw('square')).toEqual(Array(7).fill('ooooooo'));
    expect(draw('l')).toEqual([...Array(3).fill('oooo---'), ...Array(4).fill('ooooooo')]);
    // A hollow 7×7 without its middle 3×3.
    expect(draw('ring')).toEqual([
      ...Array(2).fill('ooooooo'),
      ...Array(3).fill('oo---oo'),
      ...Array(2).fill('ooooooo'),
    ]);
    expect(draw('cross')).toEqual([
      ...Array(2).fill('--ooo--'),
      ...Array(3).fill('ooooooo'),
      ...Array(2).fill('--ooo--'),
    ]);
    expect(draw('diamond')).toEqual([
      '--ooo--',
      '-ooooo-',
      ...Array(3).fill('ooooooo'),
      '-ooooo-',
      '--ooo--',
    ]);
    expect(draw('bridge')).toEqual([
      ...Array(3).fill('oo---oo'),
      'ooooooo',
      ...Array(3).fill('oo---oo'),
    ]);
  });
});

describe('playing around a gap', () => {
  it('explodes sooner next to it, and sends nothing into it', () => {
    const board = parseBoard('.. .. ..', 'a2 ## ..', '.. .. b1');
    expect(getCriticalMass(board, { x: 0, y: 1 })).toBe(2);
    board.cells[1][0]!.count = 1;
    const [wave] = placeAndReact(board, { x: 0, y: 1 }, 0);
    expect(wave.explosions[0].to).toHaveLength(2);
    expect(formatBoard(board)).toEqual(['a1 .. ..', '.. ## ..', 'a1 .. b1']);
  });

  it('does not allow a move into it', () => {
    const state = createGame(2, 0, 7, [], 'ring');
    expect(canPlace(state.board, { x: 3, y: 3 }, 0)).toBe(false);
    expect(playMove(state, { x: 3, y: 3 })).toBeNull();
  });

  it('keeps the shape when a move is undone', () => {
    const state = createGame(2, 0, 7, [], 'l');
    const { state: after } = playMove(state, { x: 0, y: 0 })!;
    expect(undo(after).board).toEqual(state.board);
  });

  it.each(boards)('the AI finishes a game by the rules on %s at size %i', (shape, size) => {
    const random = seededRandom(size);
    let state = createGame(4, 4, size, [], shape);
    while (state.phase === 'playing') {
      state = playMove(state, chooseMove(state, random)!)!.state;
      const { board } = state;
      expect(getCells(board).reduce((sum, { count }) => sum + count, 0)).toBe(state.moves.length);
      if (state.phase !== 'playing') break;
      for (const position of allPositions(board)) {
        expect(getCell(board, position)!.count).toBeLessThan(getCriticalMass(board, position));
      }
    }
    expect(state.winnerId).not.toBeNull();
  });
});
