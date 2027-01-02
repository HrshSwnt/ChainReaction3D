import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countBalls } from '../game/board';
import { BOARD_SHAPES } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import { seededRandom } from '../game/testing';
import type { Board, MoveResult } from '../game/types';
import { DEMO_RESULT_MS, DEMO_TURN_MS, DemoGame } from './demoGame';
import { BOARD_SIZES } from './settings';

const ANIMATION_MS = 100;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function setup(seed = 1, boardShape: BoardShape = 'square', boardSize = 7) {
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
  const demo = new DemoGame(view, { boardSize, boardShape }, seededRandom(seed));
  return { demo, boards, moves, continued };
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

  it.each(BOARD_SIZES)('can start on every shape of a board of size %i', (size) => {
    for (const shape of BOARD_SHAPES) {
      const { demo, boards } = setup(1, shape, size);
      demo.start();
      expect(boards[0]).toMatchObject({ size, shape });
      for (let id = 0; id < 6; id++) expect(countBalls(boards[0], id)).toBeGreaterThan(0);
      demo.stop();
    }
  });

  it('starts over on another board, but only if it is another one', async () => {
    const { demo, boards, moves } = setup();
    demo.start();
    await wait(DEMO_TURN_MS + ANIMATION_MS / 2);
    expect(demo.setBoard({ boardSize: 7, boardShape: 'square' })).toBe(false);
    expect(boards).toHaveLength(1);
    expect(demo.setBoard({ boardSize: 9, boardShape: 'ring' })).toBe(true);
    expect(boards[1]).toMatchObject({ size: 9, shape: 'ring' });
    await wait(5 * (DEMO_TURN_MS + ANIMATION_MS));
    expect(boards).toHaveLength(2);
    for (const { state } of moves.slice(1)) expect(state.board.size).toBe(9);
  });

  it('remembers the board while it is stopped', () => {
    const { demo, boards } = setup();
    expect(demo.setBoard({ boardSize: 5, boardShape: 'l' })).toBe(false);
    expect(boards).toHaveLength(0);
    demo.start();
    expect(boards[0]).toMatchObject({ size: 5, shape: 'l' });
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
