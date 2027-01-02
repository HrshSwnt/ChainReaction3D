import { Box3, Color, Vector3 } from 'three';
import type { BufferGeometry, Material, Mesh, MeshStandardMaterial, Sprite } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { chooseMove } from '../game/ai';
import { allPositions, createBoard, getCell, getCells, getCriticalMass } from '../game/board';
import { createGame, playAction, playMove } from '../game/engine';
import { parseBoard } from '../game/notation';
import { chooseAction } from '../game/partyAI';
import { BOARD_SHAPES } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import { seededRandom } from '../game/testing';
import { ZONE_KINDS } from '../game/types';
import type { Board, GameState, PartyState, Zone } from '../game/types';
import { isWallIn } from '../game/zones';
import { THEMES } from '../theme';
import { Animator } from './animator';
import { BallLayer } from './ballLayer';
import { BoardCamera } from './boardCamera';
import { BOARD_WORLD_SIZE, BoardLayout } from './boardLayout';
import { PartyLayer } from './partyLayer';
import { SpecialLayer } from './specialLayer';
import { ZoneLayer } from './zoneLayer';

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
  return allPositions(board).map((p) => layer.getCell(p));
}

/** What should be drawn for the balls. */
function getBalls(board: Board) {
  return getCells(board).map(({ owner, count }) => ({ owner, count }));
}

const getSpecials = (board: Board) => getCells(board).map(({ special }) => special);

const drawnSpecials = (layer: SpecialLayer, board: Board) =>
  allPositions(board).map((position) => layer.get(position));

describe('BoardLayout', () => {
  it('makes flat boards of every size equally wide, with their floor at 0', () => {
    for (const size of [5, 11]) {
      const { corners, cellSize } = new BoardLayout(createBoard(size));
      const box = new Box3().setFromPoints([...corners]);
      expect(box.min.y).toBeCloseTo(0);
      expect(box.max.x - box.min.x).toBeCloseTo(BOARD_WORLD_SIZE);
      expect(cellSize).toBeCloseTo(BOARD_WORLD_SIZE / size);
    }
  });

  it('keeps every resting ball inside its cube', () => {
    const layout = new BoardLayout(createBoard(7));
    for (const count of [1, 2, 3]) {
      for (let angle = 0; angle < 7; angle += 0.1) {
        for (const offset of Object.values(layout.ballOffset(0, count, angle))) {
          expect(Math.abs(offset) + layout.ballRadius).toBeLessThan(layout.cellSize / 2);
        }
      }
    }
  });
});

describe('BoardCamera', () => {
  const screens = [
    { name: 'laptop', width: 1280, height: 800, top: 24, right: 230, bottom: 24, left: 230 },
    { name: 'phone', width: 375, height: 667, top: 156, right: 12, bottom: 56, left: 12 },
    { name: 'sideways phone', width: 667, height: 375, top: 8, right: 88, bottom: 8, left: 170 },
    { name: 'tutorial', width: 1280, height: 800, top: 24, right: 24, bottom: 24, left: 348 },
  ];
  const half = BOARD_WORLD_SIZE / 2;

  type Screen = (typeof screens)[number];
  /** Where a point in the world appears, in pixels from the top left. */
  const project = (view: BoardCamera, screen: Screen, x: number, y: number, z: number) => {
    const point = new Vector3(x, y, z).project(view.camera);
    return { x: ((point.x + 1) / 2) * screen.width, y: ((1 - point.y) / 2) * screen.height };
  };
  /** Space between the board and each side of the clear area. */
  const measureGaps = (view: BoardCamera, screen: Screen, { cellSize }: BoardLayout) => {
    const corners = [-half, half].flatMap((x) =>
      [0, cellSize].flatMap((y) => [-half, half].map((z) => project(view, screen, x, y, z))),
    );
    const xs = corners.map(({ x }) => x);
    const ys = corners.map(({ y }) => y);
    return {
      left: Math.min(...xs) - screen.left,
      right: screen.width - screen.right - Math.max(...xs),
      top: Math.min(...ys) - screen.top,
      bottom: screen.height - screen.bottom - Math.max(...ys),
    };
  };
  const expectToFit = (view: BoardCamera, screen: Screen, layout: BoardLayout) => {
    const gaps = measureGaps(view, screen, layout);
    // Centred, and touching either both sides or both the top and bottom.
    expect(gaps.left).toBeCloseTo(gaps.right);
    expect(gaps.top).toBeCloseTo(gaps.bottom);
    expect(Math.min(gaps.left, gaps.top)).toBeCloseTo(0);
  };
  const expectToPickEveryBall = (view: BoardCamera, screen: Screen, layout: BoardLayout) => {
    for (const position of layout.positions) {
      const center = layout.toWorld(position);
      const { x, y } = project(view, screen, center.x, center.y, center.z);
      expect(view.pickCell(x, y)).toEqual(position);
    }
  };
  const setup = (size: number, screen = screens[0], shape: BoardShape = 'square') => {
    const layout = new BoardLayout(createBoard(size, shape));
    const view = new BoardCamera();
    view.fit(layout, screen);
    return { layout, view, screen };
  };

  describe.each(screens)('on a $name', (screen) => {
    it.each([5, 7, 9, 11])('fits a %i board into the clear area and picks its cells', (size) => {
      const { layout, view } = setup(size, screen);
      expectToFit(view, screen, layout);
      expectToPickEveryBall(view, screen, layout);
      expect(view.isMoved).toBe(false);
    });
  });

  it('picks the outer cells right up to the edge, and nothing beyond it', () => {
    const { layout, view, screen } = setup(7);
    const pick = (x: number, z: number) => {
      const point = project(view, screen, x, layout.cellSize, z);
      return view.pickCell(point.x, point.y);
    };
    expect(pick(-half + 0.01, half - 0.01)).toEqual({ x: 0, y: 6 });
    expect(pick(half - 0.01, -half + 0.01)).toEqual({ x: 6, y: 0 });
    expect(pick(half + 0.1, 0)).toBeNull();
    expect(pick(0, half + 0.1)).toBeNull();
  });

  it.each(BOARD_SHAPES)('picks every cell of a %s board, turned or not', (shape) => {
    for (const size of [5, 11]) {
      const { layout, view, screen } = setup(size, screens[0], shape);
      expectToPickEveryBall(view, screen, layout);
      view.rotate(100, -100);
      expectToPickEveryBall(view, screen, layout);
    }
  });

  describe.each(['fold', 'corner'] as const)('with a %s board', (shape) => {
    it.each(screens)('fits every cube into the clear area on a $name', (screen) => {
      const { layout, view } = setup(7, screen, shape);
      const points = layout.corners.map(({ x, y, z }) => project(view, screen, x, y, z));
      const xs = points.map(({ x }) => x);
      const ys = points.map(({ y }) => y);
      const left = Math.min(...xs) - screen.left;
      const top = Math.min(...ys) - screen.top;
      expect(left).toBeCloseTo(screen.width - screen.right - Math.max(...xs));
      expect(top).toBeCloseTo(screen.height - screen.bottom - Math.max(...ys));
      expect(Math.min(left, top)).toBeCloseTo(0);
      expectToPickEveryBall(view, screen, layout);
    });

    it('keeps every side in sight, and every ball within reach, however it is dragged', () => {
      const { layout, view, screen } = setup(7, screens[0], shape);
      const random = seededRandom(3);
      const turns = new Set<number>();
      for (let i = 0; i < 60; i++) {
        view.rotate((random() - 0.5) * 900, (random() - 0.5) * 500);
        for (const side of layout.sides) {
          const facing = side.dot(view.camera.position.clone().normalize());
          expect(facing).toBeGreaterThan(0.349);
        }
        turns.add(Math.round(view.camera.position.x));
        expectToPickEveryBall(view, screen, layout);
      }
      expect(turns.size).toBeGreaterThan(3);
    });
  });

  describe('with a plain grid', () => {
    const setupFlat = (screen = screens[0], shape: BoardShape = 'square') => {
      const layout = new BoardLayout(createBoard(7, shape), true);
      const view = new BoardCamera();
      view.fit(layout, screen);
      return { layout, view, screen };
    };

    it.each(screens)('looks from straight above, with equal cells, on a $name', (screen) => {
      const { layout, view } = setupFlat(screen);
      expectToPickEveryBall(view, screen, layout);
      const at = (x: number, y: number) => {
        const point = layout.toWorld({ x, y });
        return project(view, screen, point.x, point.y, point.z);
      };
      const width = at(1, 0).x - at(0, 0).x;
      expect(at(6, 6).x - at(5, 6).x).toBeCloseTo(width);
      expect(at(6, 6).y - at(6, 5).y).toBeCloseTo(width);
      expect(at(0, 6).x).toBeCloseTo(at(0, 0).x);
      expect(Math.min(...Object.values(measureGaps(view, screen, layout)))).toBeCloseTo(0);
    });

    it('does not turn, but dragging moves it once zoomed in', () => {
      const { layout, view, screen } = setupFlat();
      view.rotate(200, 100);
      expect(view.isMoved).toBe(false);
      view.zoom(2, 640, 400);
      const before = project(view, screen, 0, 0, 0);
      view.rotate(40, 30);
      const after = project(view, screen, 0, 0, 0);
      expect(after.x - before.x).toBeCloseTo(40);
      expect(after.y - before.y).toBeCloseTo(30);
      expectToPickEveryBall(view, screen, layout);
    });

    it('is not used for boards that bend', () => {
      expect(setupFlat(screens[0], 'corner').layout.isFlat).toBe(false);
      expect(setupFlat(screens[0], 'ring').layout.isFlat).toBe(true);
    });

    it('starts from the first view when switching to it and back', () => {
      const { view, screen } = setup(7);
      view.rotate(200, 0);
      view.fit(new BoardLayout(createBoard(7), true), screen);
      expect(view.isMoved).toBe(false);
      view.fit(new BoardLayout(createBoard(7)), screen);
      expect(view.camera.position.z).toBeGreaterThan(0);
    });
  });

  it('starts again from the first view when the board has another shape', () => {
    const { view, screen } = setup(7);
    view.rotate(200, 0);
    view.fit(new BoardLayout(createBoard(7)), screen);
    expect(view.isMoved).toBe(true);
    view.fit(new BoardLayout(createBoard(7, 'corner')), screen);
    expect(view.isMoved).toBe(false);
  });

  it('picks nothing in the middle of a gap', () => {
    const { view, screen } = setup(7, screens[0], 'ring');
    const { x, y } = project(view, screen, 0, 0, 0);
    expect(view.pickCell(x, y)).toBeNull();
  });

  it('still fits the board and picks the right cells however it is turned', () => {
    const { layout, view, screen } = setup(11);
    for (let i = 0; i < 40; i++) {
      // Goes all the way round, and beyond both ends of the tilt.
      view.rotate(37, i % 20 < 10 ? 30 : -30);
      expectToFit(view, screen, layout);
      expectToPickEveryBall(view, screen, layout);
    }
    expect(view.isMoved).toBe(true);
  });

  it('turns the near side the way it is dragged', () => {
    const { view, screen } = setup(7);
    const before = project(view, screen, 0, 0, half);
    view.rotate(50, 0);
    expect(project(view, screen, 0, 0, half).x).toBeGreaterThan(before.x + 20);
  });

  it('zooms in on a point, which stays put', () => {
    const { layout, view, screen } = setup(7);
    const ball = layout.toWorld({ x: 1, y: 2 });
    const before = project(view, screen, ball.x, ball.y, ball.z);
    view.zoom(2, before.x, before.y);
    const after = project(view, screen, ball.x, ball.y, ball.z);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(view.pickCell(before.x, before.y)).toEqual({ x: 1, y: 2 });
    expectToPickEveryBall(view, screen, layout);
  });

  it('moves a zoomed board to every edge, but not out of reach', () => {
    const { layout, view, screen } = setup(7);
    view.pan(100, 100);
    expect(view.isMoved).toBe(false);

    view.zoom(3, 640, 400);
    view.pan(1e6, 1e6);
    const { left, top } = measureGaps(view, screen, layout);
    // This screen is filled from side to side, with a little space above and below.
    expect(left).toBeCloseTo(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(20);

    // Zooming all the way out needs no reset.
    view.zoom(0.01, 0, 0);
    expect(view.isMoved).toBe(false);
    expectToFit(view, screen, layout);
  });

  it('goes back to the first view, the short way round', () => {
    const { view } = setup(7);
    const start = view.camera.projectionMatrix.clone();
    const position = view.camera.position.clone();
    // Almost a whole turn.
    view.rotate(850, -200);
    view.zoom(2, 300, 300);
    view.reset({ animate: true });
    expect(view.isMoved).toBe(false);
    view.update(FRAME);
    expect(view.camera.position.x).not.toBe(position.x);
    for (let i = 0; i < 180; i++) view.update(FRAME);
    expect(view.camera.position).toEqual(position);
    expect(view.camera.projectionMatrix).toEqual(start);
  });

  it('can be turned again while it is going back', () => {
    const { view } = setup(7);
    view.rotate(200, 0);
    view.reset({ animate: true });
    view.update(FRAME);
    view.rotate(10, 0);
    const position = view.camera.position.clone();
    view.update(1);
    expect(view.camera.position).toEqual(position);
    expect(view.isMoved).toBe(true);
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
  it.each(BOARD_SHAPES)('ends every move of a full %s game showing the real board', async (shape) => {
    const random = seededRandom(7);
    const layer = new BallLayer();
    let state = createGame(3, 3, 5, [], shape);
    layer.show(state.board);
    let waveCount = 0;

    while (state.phase === 'playing') {
      const result = playMove(state, chooseMove(state, random)!)!;
      const onWave = vi.fn();
      await runUntilDone(layer, layer.animateMove(result, onWave));
      expect(onWave).toHaveBeenCalledTimes(result.waves.length);
      waveCount += result.waves.length;
      state = result.state;
      expect(drawn(layer, state.board)).toEqual(getCells(state.board));
    }
    expect(waveCount).toBeGreaterThan(0);
  });

  it.each(['square', 'corner'] as const)('does so in full %s Party games too', async (shape) => {
    const specials = new SpecialLayer();
    const layer = new BallLayer(specials);
    const items = new PartyLayer();
    const seen = { powerUps: new Set<string>(), destroyed: 0, crates: 0, zones: new Set<string>(), kinds: new Set<string>() };
    for (let seed = 1; seed <= 16; seed++) {
      const random = seededRandom(seed);
      let state = createGame(3, 3, 5, [], shape, { seed, zones: 'mixed', hasSpecialCells: true });
      specials.setLayout(new BoardLayout(state.board));
      specials.show(state.board);
      layer.show(state.board, state.party);
      items.show(state.board, state.party);
      while (state.phase === 'playing') {
        const { round } = state.party!;
        const { move, effect, state: after } = playAction(state, chooseAction(state, random)!)!;
        if (move) await runUntilDone(layer, layer.animateMove(move, () => {}));
        if (effect) {
          seen.powerUps.add(effect.action.use);
          await runUntilDone(layer, layer.animatePowerUp(effect, () => {}));
        }
        const waves = (move ?? effect)?.waves ?? [];
        seen.destroyed += waves.flatMap((wave) => wave.destroyed ?? []).length;
        state = after;
        // They counted down in step with the rules. New rounds and wins change more than that.
        if (state.phase === 'playing' && state.party!.round === round) {
          expect(drawnSpecials(specials, state.board)).toEqual(getSpecials(state.board));
        }
        specials.change(state.board);
        expect(drawnSpecials(specials, state.board)).toEqual(getSpecials(state.board));
        for (const special of getSpecials(state.board)) if (special) seen.kinds.add(special.kind);
        await runUntilDone(layer, layer.settle(state.board, state.party));
        expect(drawn(layer, state.board)).toEqual(getBalls(state.board));

        items.change(state.party!);
        const { crates, shields } = state.party!;
        seen.crates += crates.length;
        if (isWallIn(state.party!.zone, state.party!.round)) seen.zones.add(state.party!.zone.kind);
        expect(items.counts).toEqual({ crates: crates.length, shields: shields.length });
      }
      // Nothing is left behind once all effects have finished.
      for (let i = 0; i < 120; i++) {
        layer.update(FRAME);
        items.update(FRAME);
        await Promise.resolve();
      }
      const ballCount = getCells(state.board).reduce((sum, { count }) => sum + count, 0);
      expect(layer.group.children).toHaveLength(ballCount);
      const { crates, shields } = items.counts;
      expect(items.group.children).toHaveLength(crates + shields);
    }
    expect(seen.powerUps.size).toBeGreaterThanOrEqual(4);
    expect(seen.crates).toBeGreaterThan(0);
    expect([...seen.zones].sort()).toEqual(['clear', 'freeze']);
    expect([...seen.kinds].sort()).toEqual(['block', 'sturdy', 'unstable']);
  });

  it('takes the colour out of frozen balls, and gives it back', async () => {
    const layer = new BallLayer();
    const board = parseBoard('a1 b1 a1', '.. .. ..', '.. .. ..');
    const party = createGame(2, 0, 3, [], 'square', { seed: 1 }).party!;
    const zone: Zone = { kind: 'freeze', x: 0, y: 0, width: 2, height: 1, closesAt: 1, opensAt: 4 };
    layer.show(board, party);
    /** How colourful each ball is, from 0 to 1. */
    const look = async (round: number) => {
      await runUntilDone(layer, layer.settle(board, { ...party, round, zone }));
      layer.update(FRAME);
      return layer.group.children.map((ball) => {
        const { color } = (ball as Mesh).material as MeshStandardMaterial;
        return color.getHSL({ h: 0, s: 0, l: 0 }).s;
      });
    };
    const colourful = await look(0);
    const [cyan, magenta, other] = await look(1);
    expect(Math.max(cyan, magenta)).toBeLessThan(0.6);
    expect(other).toBe(colourful[2]);
    expect(await look(4)).toEqual(colourful);
  });

  it('blows up balls on a shield, and leaves the cell alone', async () => {
    const game = createGame(2, 0, 3, [], 'square', { seed: 1 });
    const state: GameState = {
      ...game,
      board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. b1'),
      moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
      party: { ...game.party!, shields: [{ x: 1, y: 0, playerId: 1 }] },
    };
    const layer = new BallLayer();
    layer.show(state.board);
    const result = playMove(state, { x: 0, y: 0 })!;
    expect(result.waves[0].destroyed).toEqual([{ x: 1, y: 0 }]);
    await runUntilDone(layer, layer.animateMove(result, () => {}));
    expect(layer.getCell({ x: 1, y: 0 })).toEqual({ owner: 1, count: 1 });
    // The pieces of the ball, which are soon gone.
    expect(layer.group.children.length).toBeGreaterThan(3);
    for (let i = 0; i < 60; i++) {
      layer.update(FRAME);
      await Promise.resolve();
    }
    expect(layer.group.children).toHaveLength(3);
  });

  it('makes the missing ball of an unstable cell, and breaks a block on the way', async () => {
    const board = parseBoard('.. a1 ..', '.. .. ..', 'b1 .. ..');
    getCell(board, { x: 1, y: 0 })!.special = { kind: 'unstable', left: 3 };
    getCell(board, { x: 0, y: 0 })!.special = { kind: 'block', left: 1 };
    getCell(board, { x: 2, y: 0 })!.special = { kind: 'block', left: 2 };
    const game = createGame(2, 0, 3, [], 'square', { seed: 1 });
    const moves = [0, 1].map((playerId) => ({ x: 0, y: 0, playerId }));

    const specials = new SpecialLayer();
    const layer = new BallLayer(specials);
    specials.show(board);
    layer.show(board);
    const result = playMove({ ...game, board, moves }, { x: 1, y: 0 })!;
    await runUntilDone(layer, layer.animateMove(result, () => {}));
    expect(drawn(layer, board)).toEqual(getBalls(result.state.board));
    expect(drawnSpecials(specials, board)).toEqual(getSpecials(result.state.board));
    expect(specials.get({ x: 0, y: 0 })).toBeUndefined();

    // The pieces of the broken block are soon gone.
    expect(specials.group.children).toHaveLength(3);
    for (let i = 0; i < 60; i++) {
      specials.update(FRAME);
      await Promise.resolve();
    }
    expect(specials.group.children).toHaveLength(2);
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

describe('ZoneLayer', () => {
  const zone: Zone = { kind: 'closed', x: 1, y: 1, width: 2, height: 3, closesAt: 7, opensAt: 10 };
  const party = (round: number, changes: Partial<PartyState> = {}): PartyState => ({
    ...{ ...createGame(2, 0, 5, [], 'square', { seed: 1 }).party!, round, zone },
    ...changes,
  });

  function setup(shape: BoardShape = 'square', isFlat = false) {
    const layer = new ZoneLayer();
    layer.setLayout(new BoardLayout(createBoard(5, shape), isFlat));
    return layer;
  }

  /** How many rectangles make up the border, the stripes and the fence. */
  const countParts = (layer: ZoneLayer) =>
    layer.group.children.map((part) => (part as Mesh).geometry.getAttribute('position').count / 6);
  const getOpacities = (layer: ZoneLayer) =>
    layer.group.children.map((part) => ((part as Mesh).material as MeshStandardMaterial).opacity);

  it('only outlines a zone until it closes, and then fills it', () => {
    const layer = setup();
    layer.show(party(6));
    expect(layer.status).toBe('announced');
    expect(getOpacities(layer)[0]).toBeGreaterThan(0);
    expect(getOpacities(layer).slice(1)).toEqual([0, 0]);

    layer.change(party(7));
    layer.update(1);
    expect(layer.status).toBe('closed');
    expect(Math.min(...getOpacities(layer))).toBeGreaterThan(0);
  });

  it('looks different for every kind, already when it is announced', () => {
    const looks = ZONE_KINDS.map((kind) => {
      const layer = setup();
      layer.show(party(6, { zone: { ...zone, kind } }));
      const { color } = (layer.group.children[0] as Mesh).material as MeshStandardMaterial;
      return { color: color.getHexString(), parts: countParts(layer) };
    });
    expect(new Set(looks.map(({ color }) => color)).size).toBe(3);
    // Stripes, a block with a lid on all six cells, and an open box.
    expect(looks.map(({ parts }) => parts)).toEqual([[10, 24, 10], [10, 6, 16], [10, 6, 10]]);
  });

  it('fades away when it opens, and is gone at once on another board', () => {
    const layer = setup();
    layer.show(party(9));
    layer.change(party(10, { zone: null }));
    layer.update(0.1);
    expect(layer.group.visible).toBe(true);
    layer.update(1);
    expect(layer.group.visible).toBe(false);

    layer.show(party(9));
    expect(layer.group.visible).toBe(true);
    layer.show(null);
    expect(layer.group.visible).toBe(false);
  });

  it('surrounds the zone, and has no fence on a plain grid', () => {
    const layer = setup();
    layer.show(party(7));
    expect(countParts(layer)).toEqual([10, 24, 10]);
    const flat = setup('square', true);
    flat.show(party(7));
    expect(countParts(flat)).toEqual([10, 24, 0]);
  });

  it('carries on around the edge of a bent board', () => {
    const layer = setup('fold');
    layer.show(party(7));
    // The middle row can be seen from the top and the front, so it is marked on both.
    expect(countParts(layer)).toEqual([12, 32, 0]);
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
      getCells(result.state.board).map(({ owner, count }) => ({ owner, count })),
    );
    layer.update(FRAME);
    const colors = layer.group.children.map((ball) => {
      const { material } = ball as Mesh<BufferGeometry, MeshStandardMaterial>;
      return `#${material.color.getHexString()}`;
    });
    expect(new Set(colors)).toEqual(new Set([THEMES.paper.players[0]]));
  });
});

describe('glowing', () => {
  const getHalos = (layer: BallLayer) =>
    layer.group.children.map((ball) => (ball.children[0] as Sprite).material);

  it('uses halos in the colour of the balls on light boards only', () => {
    const layer = new BallLayer();
    layer.show(parseBoard('a1 b2 ..', '.. .. ..', '.. .. ..'));
    expect(getHalos(layer).some(({ visible }) => visible)).toBe(false);
    layer.setTheme(THEMES.daylight);
    const halos = getHalos(layer);
    expect(halos.every(({ visible }) => visible)).toBe(true);
    const hue = (color: Color) => color.getHSL({ h: 0, s: 0, l: 0 }).h;
    halos.forEach(({ color }, i) => {
      const ball = new Color(THEMES.daylight.players[i === 0 ? 0 : 1]);
      expect(hue(color)).toBeCloseTo(hue(ball), 1);
      expect(color.getHSL({ h: 0, s: 0, l: 0 }).l).toBeGreaterThan(0.25);
    });
  });

  it('is stronger for balls that are about to explode', () => {
    const layer = new BallLayer();
    layer.setTheme(THEMES.daylight);
    layer.show(parseBoard('a1 .. ..', '.. b1 ..', '.. .. ..'));
    const [critical, resting] = getHalos(layer);
    expect(critical.opacity).toBeGreaterThan(resting.opacity);
  });

  it('is a star in the full themes, and only for balls that are about to explode', () => {
    const layer = new BallLayer();
    layer.setTheme(THEMES.daylight);
    layer.show(parseBoard('a1 .. ..', '.. b1 ..', '.. .. ..'));
    const soft = getHalos(layer)[0].map;
    for (const id of ['arcade', 'handheld', 'comicNight', 'comic'] as const) {
      layer.setTheme(THEMES[id]);
      const [critical, resting] = getHalos(layer);
      expect([critical.visible, resting.visible], id).toEqual([true, false]);
      expect(critical.map, id).not.toBe(soft);
    }
    layer.setTheme(THEMES.daylight);
    expect(getHalos(layer).every(({ visible, map }) => visible && map === soft)).toBe(true);
  });

  it('puts an outline around every ball in comics only', () => {
    const layer = new BallLayer();
    layer.show(parseBoard('a1 b2 ..', '.. .. ..', '.. .. ..'));
    const isOutlined = () =>
      layer.group.children.map(({ children }) => (children[1] as Mesh<BufferGeometry, Material>).material.visible);
    for (const [id, expected] of [['neon', false], ['comic', true], ['arcade', false]] as const) {
      layer.setTheme(THEMES[id]);
      expect(isOutlined(), id).toEqual([expected, expected, expected]);
    }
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
    for (const position of allPositions(board)) {
      expect(layer.getCell(position).count).toBeLessThan(getCriticalMass(board, position));
    }
    expect(layer.group.children).toHaveLength(countDrawn(layer, board));
  });
});
