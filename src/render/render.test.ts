import type { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { chooseMove } from '../game/ai';
import { allPositions, createBoard, getCriticalMass } from '../game/board';
import { createGame, playMove } from '../game/engine';
import { parseBoard } from '../game/notation';
import { seededRandom } from '../game/testing';
import type { Board, GameState } from '../game/types';
import { THEMES } from '../theme';
import { Animator } from './animator';
import { BallLayer } from './ballLayer';
import { BoardLayout } from './boardLayout';

const FRAME = 1 / 60;

/** Advances frames until `promise` settles. */
async function runUntilDone(layer: BallLayer, promise: Promise<void>) {
  let done = false;
  void promise.then(() => (done = true));
  for (let frame = 0; !done; frame++) {
    if (frame > 20_000) throw new Error('Animation never finished');
    layer.update(FRAME);
    await Promise.resolve();
    await Promise.resolve();
  }
}

function drawn(layer: BallLayer, board: Board) {
  return allPositions(board.size).map((p) => layer.getCell(p));
}

describe('BoardLayout', () => {
  it.each([5, 7, 9, 11])('round-trips every cell on a %i board', (size) => {
    const layout = new BoardLayout(size);
    for (const position of allPositions(size)) {
      expect(layout.toCell(layout.toWorld(position))).toEqual(position);
    }
    expect(layout.toCell({ x: 4.1, z: 0 })).toBeNull();
    expect(layout.toCell({ x: 0, z: -4.1 })).toBeNull();
  });

  it('keeps every resting ball inside its cell', () => {
    const layout = new BoardLayout(7);
    for (const count of [1, 2, 3]) {
      const { x, z } = layout.ballOffset(0, count, 0);
      expect(Math.hypot(x, z) + layout.ballRadius).toBeLessThan(layout.cellSize / 2);
    }
  });
});

describe('Animator', () => {
  it('reports progress and then resolves', async () => {
    const animator = new Animator();
    const progress: number[] = [];
    const done = animator.run(1, (t) => progress.push(t));
    animator.tick(0.5);
    animator.tick(0.7);
    await done;
    expect(progress).toEqual([0, 0.5, 1]);
  });

  it('releases waiters when cancelled', async () => {
    const animator = new Animator();
    const update = vi.fn();
    const done = animator.run(1, update);
    animator.cancelAll();
    await done;
    animator.tick(1);
    expect(update).toHaveBeenCalledOnce();
  });
});

describe('BallLayer', () => {
  it('ends every move of a full game showing exactly the real board', async () => {
    const random = seededRandom(7);
    const layer = new BallLayer();
    let state = createGame(3, 3, 5);
    layer.show(state.board);
    let waveCount = 0;

    while (state.phase === 'playing') {
      const result = playMove(state, chooseMove(state, random)!)!;
      const onWave = vi.fn();
      await runUntilDone(layer, layer.animateMove(result, onWave));
      expect(onWave).toHaveBeenCalledTimes(result.waves.length);
      waveCount += result.waves.length;
      state = result.state;
      expect(drawn(layer, state.board)).toEqual(state.board.cells.flat());
    }
    expect(waveCount).toBeGreaterThan(0);
  });

  it('moves the exploding balls to the neighbouring cells', async () => {
    const state: GameState = {
      ...createGame(2, 0, 3),
      board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. b1'),
    };
    const layer = new BallLayer();
    layer.show(state.board);
    const result = playMove(state, { x: 0, y: 0 })!;
    const before = new Set(layer.group.children);
    const done = layer.animateMove(result, () => {});
    await runUntilDone(layer, done);

    // Nothing was rebuilt: the only new object is the ball that was placed.
    const added = layer.group.children.filter((child) => !before.has(child));
    expect(added).toHaveLength(1);
    expect([...before].every((child) => layer.group.children.includes(child))).toBe(true);
  });

  it('abandons a running move when a new board is shown', async () => {
    const layer = new BallLayer();
    const state = createGame(2, 0, 5);
    layer.show(state.board);
    const done = layer.animateMove(playMove(state, { x: 0, y: 0 })!, () => {});
    layer.update(FRAME);
    layer.show(createBoard(7));
    await done;
    expect(layer.group.children).toHaveLength(0);
  });
});

describe('changing the theme', () => {
  it('recolours the balls during a move without disturbing it', async () => {
    const board = parseBoard('a1 b1 ..', '.. .. ..', '.. .. ..');
    const state: GameState = {
      ...createGame(2, 0, 3),
      board,
      moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
    };
    const result = playMove(state, { x: 0, y: 0 })!;
    const layer = new BallLayer();
    layer.show(board);
    const done = runUntilDone(
      layer,
      layer.animateMove(result, () => layer.setTheme(THEMES.paper)),
    );
    await done;
    expect(drawn(layer, result.state.board)).toEqual(
      result.state.board.cells.flat().map(({ owner, count }) => ({ owner, count })),
    );
    layer.update(FRAME);
    const colors = layer.group.children.map((ball) => {
      const { material } = ball as Mesh<BufferGeometry, MeshStandardMaterial>;
      return `#${material.color.getHexString()}`;
    });
    expect(new Set(colors)).toEqual(new Set([THEMES.paper.players[0]]));
  });
});

describe('carrying on after a win', () => {
  const countDrawn = (layer: BallLayer, board: Board) =>
    drawn(layer, board).reduce((total, { count }) => total + count, 0);

  it('keeps exploding with the same balls until another board is shown', async () => {
    const board = parseBoard('a1 a3 a2', 'a2 a4 a2', 'a1 a3 a1');
    const layer = new BallLayer();
    layer.show(board);
    const balls = new Set(layer.group.children);
    const total = countDrawn(layer, board);
    let done = false;
    const running = layer.continueReaction(board, 0).then(() => (done = true));

    const looks = new Set<string>();
    for (let frame = 0; frame < 60 * 60; frame++) {
      layer.update(FRAME);
      await Promise.resolve();
      await Promise.resolve();
      looks.add(JSON.stringify(drawn(layer, board)));
      // Besides the balls there is at most one ring for each cell.
      expect(layer.group.children.length).toBeLessThanOrEqual(total + 9);
    }
    expect(done).toBe(false);
    expect(looks.size).toBeGreaterThan(1);
    expect([...balls].every((ball) => layer.group.children.includes(ball))).toBe(true);

    layer.show(createBoard(5));
    await running;
    for (let frame = 0; frame < 120; frame++) layer.update(FRAME);
    expect(layer.group.children).toHaveLength(0);
  });

  it('comes to rest if the board can settle', async () => {
    const board = parseBoard('a2 a2 ..', '.. a1 ..', '.. .. ..');
    const layer = new BallLayer();
    layer.show(board);
    await runUntilDone(layer, layer.continueReaction(board, 0));
    for (const position of allPositions(3)) {
      expect(layer.getCell(position).count).toBeLessThan(getCriticalMass(3, position));
    }
    expect(layer.group.children).toHaveLength(countDrawn(layer, board));
  });
});
