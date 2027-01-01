import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countBalls } from '../game/board';
import { BOARD_SHAPES } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import { seededRandom } from '../game/testing';
import type { Board, MoveResult } from '../game/types';
import { DEMO_RESULT_MS, DEMO_TURN_MS, DemoGame } from './demoGame';

const ANIMATION_MS = 100;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function setup(seed = 1) {
  const boards: Board[] = [];
  const moves: MoveResult[] = [];
  const continued: Board[] = [];
  const view = {
    continueReaction: (board: Board) => void continued.push(board),
    showBoard: (board: Board) => void boards.push(board),
    animateMove: (result: MoveResult) => {
      moves.push(result);
      return new Promise<void>((resolve) => setTimeout(resolve, ANIMATION_MS));
    },
  };
  return { demo: new DemoGame(view, seededRandom(seed)), boards, moves, continued };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('DemoGame', () => {
  it('has something to show at once, with everyone still in', () => {
    const { demo, boards } = setup();
    demo.start();
    expect(boards).toHaveLength(1);
    for (let id = 0; id < 6; id++) expect(countBalls(boards[0], id)).toBeGreaterThan(0);
  });

  it('can start on every shape of board', () => {
    const shapes = new Set<BoardShape>();
    for (let seed = 1; seed <= 200; seed++) {
      const { demo, boards } = setup(seed);
      demo.start();
      shapes.add(boards[0].shape);
      demo.stop();
    }
    expect(shapes.size).toBe(BOARD_SHAPES.length);
  });

  it('plays one game after another', async () => {
    const { demo, boards, moves, continued } = setup();
    demo.start();
    for (let i = 0; i < 2000 && boards.length < 2; i++) await wait(DEMO_TURN_MS + ANIMATION_MS);
    expect(boards).toHaveLength(2);
    const winner = moves.findIndex(({ state }) => state.phase === 'gameover');
    expect(winner).toBeGreaterThan(0);
    expect(continued).toEqual([moves[winner].state.board]);
    await wait(DEMO_RESULT_MS + 2 * DEMO_TURN_MS);
    expect(moves.at(-1)!.state.phase).toBe('playing');
  });

  it('stops at once, even during a move, and can start again', async () => {
    const { demo, boards, moves } = setup();
    demo.start();
    await wait(DEMO_TURN_MS + ANIMATION_MS / 2);
    expect(moves).toHaveLength(1);
    demo.stop();
    await wait(60_000);
    expect(moves).toHaveLength(1);
    expect(boards).toHaveLength(1);

    demo.start();
    await wait(DEMO_TURN_MS);
    expect(boards).toHaveLength(2);
    expect(moves).toHaveLength(2);
  });

  it('waits while the page is out of sight', async () => {
    const { demo, moves } = setup();
    demo.start();
    demo.setHidden(true);
    await wait(60_000);
    expect(moves).toHaveLength(0);
    demo.setHidden(false);
    await wait(DEMO_TURN_MS);
    expect(moves.length).toBeGreaterThan(0);
  });
});
