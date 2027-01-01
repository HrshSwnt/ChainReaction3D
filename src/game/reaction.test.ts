import { describe, expect, it } from 'vitest';
import { allPositions, createBoard, getCells, getCriticalMass } from './board';
import { continueReaction, placeAndReact } from './reaction';
import { formatBoard, parseBoard } from './notation';
import type { Board } from './types';

describe('critical mass', () => {
  it.each([5, 7, 9, 11])('is 2 in corners, 3 on edges and 4 inside on a %i board', (size) => {
    const board = createBoard(size);
    const last = size - 1;
    expect(getCriticalMass(board, { x: 0, y: 0 })).toBe(2);
    expect(getCriticalMass(board, { x: last, y: last })).toBe(2);
    expect(getCriticalMass(board, { x: 2, y: 0 })).toBe(3);
    expect(getCriticalMass(board, { x: last, y: 2 })).toBe(3);
    expect(getCriticalMass(board, { x: 2, y: 2 })).toBe(4);
  });
});

describe('placeAndReact', () => {
  it('just adds a ball below critical mass', () => {
    const board = parseBoard('.. .. ..', '.. a2 ..', '.. .. b1');
    expect(placeAndReact(board, { x: 1, y: 1 }, 0)).toEqual([]);
    expect(formatBoard(board)).toEqual(['.. .. ..', '.. a3 ..', '.. .. b1']);
  });

  it('sends exactly one ball to each neighbour', () => {
    const board = parseBoard('.. .. ..', '.. a3 ..', '.. .. b1');
    const waves = placeAndReact(board, { x: 1, y: 1 }, 0);
    expect(waves).toHaveLength(1);
    expect(waves[0].captured).toBe(false);
    expect(formatBoard(board)).toEqual(['.. a1 ..', 'a1 .. a1', '.. a1 b1']);
  });

  it('captures a neighbour, keeping its balls and adding one', () => {
    const board = parseBoard('a1 b1 ..', '.. .. ..', '.. .. b1');
    const waves = placeAndReact(board, { x: 0, y: 0 }, 0);
    expect(waves[0].captured).toBe(true);
    expect(formatBoard(board)).toEqual(['.. a2 ..', 'a1 .. ..', '.. .. b1']);
  });

  it('chains through captured cells that reach critical mass', () => {
    const board = parseBoard('a1 b2 ..', '.. .. ..', '.. .. b1');
    const waves = placeAndReact(board, { x: 0, y: 0 }, 0);
    expect(waves.map((w) => w.explosions.map((e) => e.from))).toEqual([
      [{ x: 0, y: 0 }],
      [{ x: 1, y: 0 }],
    ]);
    expect(formatBoard(board)).toEqual(['a1 .. a1', 'a1 a1 ..', '.. .. b1']);
  });

  it('lets a cell explode again when the chain refills it', () => {
    // The corner bursts, its primed neighbours burst back into it, and it
    // reaches critical mass a second time. The old rules left it overfull.
    const board = parseBoard('a1 a2 ..', 'a2 .. ..', '.. .. b1');
    const waves = placeAndReact(board, { x: 0, y: 0 }, 0);
    expect(waves).toHaveLength(3);
    expect(waves[2].explosions.map((e) => e.from)).toEqual([{ x: 0, y: 0 }]);
    expect(formatBoard(board)).toEqual(['.. a1 a1', 'a1 a2 ..', 'a1 .. b1']);
  });

  it('stops once the player owns everything, even if the board cannot settle', () => {
    const board = parseBoard('a1 b2 a2', 'a2 a3 a2', 'a1 a2 a1');
    const waves = placeAndReact(board, { x: 0, y: 0 }, 0);
    expect(waves).toHaveLength(1);
    expect(getCells(board).every((c) => c.owner === 0 || c.owner === null)).toBe(true);
  });
});

describe('continueReaction', () => {
  const totalBalls = (board: Board) =>
    getCells(board).reduce((total, { count }) => total + count, 0);

  it('has nothing to add to a board at rest', () => {
    expect([...continueReaction(parseBoard('a1 a2 a1', 'a2 a3 a2', '.. .. ..'), 0)]).toEqual([]);
  });

  it('carries on until the board settles, without changing it', () => {
    const rows = ['a2 a2 ..', '.. a1 ..', '.. .. ..'];
    const board = parseBoard(...rows);
    const waves = [...continueReaction(board, 0)];
    expect(waves.map((wave) => wave.explosions.map(({ from }) => from))).toEqual([
      [{ x: 0, y: 0 }],
      [{ x: 1, y: 0 }],
    ]);
    expect(formatBoard(board)).toEqual(rows);
  });

  it('never ends when there are too many balls to settle', () => {
    const board = parseBoard('a1 b2 a2', 'a2 a3 a2', 'a1 a2 a1');
    placeAndReact(board, { x: 0, y: 0 }, 0);
    // Even with every cell as full as it can be at rest, one ball is left over.
    const room = allPositions(board).reduce((sum, p) => sum + getCriticalMass(board, p) - 1, 0);
    expect(totalBalls(board)).toBeGreaterThan(room);

    const reaction = continueReaction(board, 0);
    for (let i = 0; i < 1000; i++) {
      const { done, value } = reaction.next();
      expect(done).toBe(false);
      expect(value!.explosions.length).toBeGreaterThan(0);
    }
  });
});
