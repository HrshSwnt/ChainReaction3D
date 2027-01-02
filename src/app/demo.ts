import { getCells } from '../game/board';
import { playAction } from '../game/engine';
import type { Action, GameState, Position, Wave } from '../game/types';
import { createLessonState } from './lessons';
import type { LessonPosition } from './lessons';

/** A position and what happens from there, for the small boards in the help. */
export interface Demo extends LessonPosition {
  actions: readonly Action[];
}

export interface Pile {
  owner: number | null;
  count: number;
}

/** Balls that fly at the same time. `before` and `after` have every cell, in rows from the top. */
export interface Flight {
  before: readonly Pile[];
  after: readonly Pile[];
  owner: number;
  balls: readonly { from: Position; to: Position }[];
  /** Where balls were swallowed. */
  destroyed: readonly Position[];
}

export interface DemoStep {
  /** The cell that was tapped, if any. */
  at: Position | null;
  /** The balls right after that, before anything explodes. */
  placed: readonly Pile[];
  flights: readonly Flight[];
  /** What the rules made of it. */
  state: GameState;
}

/** Plays a demonstration by the real rules, so that it cannot show anything wrong. */
export function playDemo(demo: Demo): { start: GameState; steps: DemoStep[] } {
  const start = createLessonState(demo);
  let state = start;
  const steps = demo.actions.map((action): DemoStep => {
    const before = state;
    const result = playAction(before, action);
    if (!result) throw new Error(`Not allowed in a demonstration: ${JSON.stringify(action)}`);
    state = result.state;
    const { move, effect } = result;
    const landed = effect ? effect.landed : move ? [move.move] : [];
    const owner = before.currentPlayerId;
    const placed = listPiles(before);
    for (const position of landed) add(placed, toIndex(before, position), owner);
    const waves = (effect ?? move)?.waves ?? [];
    return { at: getTarget(action), placed, flights: listFlights(before, placed, waves, owner), state };
  });
  return { start, steps };
}

export function listPiles({ board }: GameState): Pile[] {
  return getCells(board).map(({ owner, count }) => ({ owner, count }));
}

function listFlights(state: GameState, placed: readonly Pile[], waves: readonly Wave[], owner: number): Flight[] {
  let before = placed;
  return waves.map(({ explosions, destroyed = [] }) => {
    const after = before.map((pile) => ({ ...pile }));
    const balls = explosions.flatMap(({ from, to }) => to.map((target) => ({ from, to: target })));
    for (const { from, to } of explosions) {
      const pile = after[toIndex(state, from)];
      pile.count = Math.max(0, pile.count - to.length);
      if (pile.count === 0) pile.owner = null;
    }
    const swallowed = destroyed.map((position) => toIndex(state, position));
    for (const { to } of balls) {
      const index = toIndex(state, to);
      const found = swallowed.indexOf(index);
      if (found >= 0) swallowed.splice(found, 1);
      else add(after, index, owner);
    }
    const flight = { before, after, owner, balls, destroyed };
    before = after;
    return flight;
  });
}

function add(piles: Pile[], index: number, owner: number) {
  piles[index] = { owner, count: piles[index].count + 1 };
}

const toIndex = ({ board }: GameState, { x, y }: Position) => y * board.size + x;

function getTarget(action: Action): Position | null {
  if (typeof action !== 'object') return null;
  if ('x' in action) return action;
  return 'at' in action ? action.at : null;
}
