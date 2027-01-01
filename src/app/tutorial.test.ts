import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allPositions, countBalls, getCell, getCriticalMass, getValidMoves } from '../game/board';
import { playMove } from '../game/engine';
import type { Position } from '../game/types';
import type { BoardView, GameAudio } from './controller';
import { LESSONS, createLessonState } from './lessons';
import { Tutorial } from './tutorial';
import type { TutorialUI } from './tutorial';

const ANIMATION_MS = 100;
const YOU = 0;
const OPPONENT = 1;

const findLesson = (title: string) => {
  const index = LESSONS.findIndex((lesson) => lesson.title === title);
  return { index, lesson: LESSONS[index], state: createLessonState(LESSONS[index]) };
};
const isWin = (index: number, move: Position) =>
  playMove(createLessonState(LESSONS[index]), move)!.state.winnerId === YOU;

describe('lessons', () => {
  it.each(LESSONS)('"$title" starts from a possible position', (lesson) => {
    const { board } = createLessonState(lesson);
    expect(lesson.board.every((row) => row.split(' ').length === board.size)).toBe(true);
    for (const position of allPositions(board.size)) {
      expect(getCell(board, position)!.count).toBeLessThan(getCriticalMass(board.size, position));
    }
    if (lesson.target) expect(getValidMoves(board, YOU)).toContainEqual(lesson.target);
  });

  it('shows what each text says', () => {
    const play = (title: string) => {
      const { lesson, state } = findLesson(title);
      const before = countBalls(state.board, OPPONENT);
      const result = playMove(state, lesson.target!)!;
      return { ...result, board: result.state.board, target: lesson.target!, before };
    };

    const built = play('Build up a cell');
    expect(built.waves).toHaveLength(0);
    expect(getCell(built.board, built.target)!.count).toBe(
      getCriticalMass(built.board.size, built.target) - 1,
    );

    const exploded = play('Set off an explosion');
    expect(exploded.waves.map(({ explosions }) => explosions[0].to.length)).toEqual([2]);

    const captured = play('Capture cells');
    expect(captured.waves).toMatchObject([{ captured: true }]);
    expect(captured.before - countBalls(captured.board, OPPONENT)).toBe(4);

    const chained = play('Start a chain reaction');
    expect(chained.waves.length).toBeGreaterThanOrEqual(3);
    expect(chained.state.phase).toBe('playing');
  });

  it('has exactly one winning move to find, among several glowing cells', () => {
    const { index, state } = findLesson('Win the game');
    const moves = getValidMoves(state.board, YOU);
    expect(moves.filter((move) => isWin(index, move))).toHaveLength(1);
    const glowing = moves.filter(
      (move) =>
        getCell(state.board, move)!.count === getCriticalMass(state.board.size, move) - 1 &&
        getCell(state.board, move)!.owner === YOU,
    );
    expect(glowing).toHaveLength(3);
    expect(glowing.some((move) => isWin(index, move))).toBe(true);
  });
});

describe('Tutorial', () => {
  function setup() {
    const view = {
      showBoard: vi.fn<BoardView['showBoard']>(),
      animateMove: vi.fn<BoardView['animateMove']>(async (result, onWave) => {
        result.waves.forEach(onWave);
        await new Promise((resolve) => setTimeout(resolve, ANIMATION_MS));
      }),
      setHoverCell: vi.fn<BoardView['setHoverCell']>(),
      setSelectedCell: vi.fn<BoardView['setSelectedCell']>(),
    };
    const ui = {
      showLesson: vi.fn<TutorialUI['showLesson']>(),
      showSetup: vi.fn<TutorialUI['showSetup']>(),
    };
    const audio = {
      playPlace: vi.fn<GameAudio['playPlace']>(),
      playCapture: vi.fn<GameAudio['playCapture']>(),
      playExplosion: vi.fn<GameAudio['playExplosion']>(),
      playWin: vi.fn<GameAudio['playWin']>(),
    };
    const tutorial = new Tutorial(view, ui, audio);
    const lesson = () => ui.showLesson.mock.lastCall![0];
    const skipTo = (title: string) => {
      tutorial.start();
      while (lesson().title !== title) tutorial.next();
    };
    return { tutorial, view, ui, audio, lesson, skipTo };
  }

  const settle = () => vi.advanceTimersByTimeAsync(ANIMATION_MS);

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('can be played from start to finish', async () => {
    const { tutorial, ui, audio, lesson } = setup();
    tutorial.start();
    for (const [index, { target, title, text, done }] of LESSONS.entries()) {
      expect(lesson()).toEqual({
        title,
        text,
        step: index + 1,
        stepCount: LESSONS.length,
        progress: 'todo',
      });
      const { board } = createLessonState(LESSONS[index]);
      const moves = getValidMoves(board, YOU);
      tutorial.tapCell(target ?? moves.find((move) => isWin(index, move)) ?? moves[0]);
      await settle();
      expect(lesson()).toMatchObject({ text: done, progress: 'done' });
      expect(ui.showSetup).not.toHaveBeenCalled();
      tutorial.next();
    }
    expect(audio.playWin).toHaveBeenCalledOnce();
    expect(ui.showSetup).toHaveBeenCalledOnce();
    expect(tutorial.isActive).toBe(false);
  });

  it('marks the cell to tap and ignores the others', async () => {
    const { tutorial, view, skipTo } = setup();
    skipTo('Capture cells');
    const { target } = findLesson('Capture cells').lesson;
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(target);
    for (const other of [{ x: 4, y: 4 }, { x: 1, y: 0 }]) {
      tutorial.tapCell(other);
      tutorial.hoverCell(other);
      expect(view.setHoverCell).toHaveBeenLastCalledWith(null);
    }
    expect(view.animateMove).not.toHaveBeenCalled();

    tutorial.hoverCell(target);
    expect(view.setHoverCell).toHaveBeenLastCalledWith(target);
    tutorial.tapCell(target!);
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(null);
    tutorial.tapCell(target!);
    await settle();
    tutorial.tapCell(target!);
    expect(view.animateMove).toHaveBeenCalledOnce();
  });

  it('lets the final puzzle be tried again after a wrong move', async () => {
    const { tutorial, view, audio, lesson, skipTo } = setup();
    skipTo('Win the game');
    const { index, state } = findLesson('Win the game');
    const moves = getValidMoves(state.board, YOU);
    tutorial.tapCell(moves.find((move) => !isWin(index, move))!);
    await settle();
    expect(lesson()).toMatchObject({ progress: 'failed', text: LESSONS[index].retry });
    expect(audio.playWin).not.toHaveBeenCalled();

    tutorial.retry();
    expect(view.showBoard).toHaveBeenLastCalledWith(state.board);
    expect(lesson().progress).toBe('todo');
    tutorial.tapCell(moves.find((move) => isWin(index, move))!);
    await settle();
    expect(lesson().progress).toBe('done');
  });

  it('forgets a move that was still running when the lesson was left', async () => {
    const { tutorial, ui, lesson } = setup();
    tutorial.start();
    tutorial.tapCell({ x: 2, y: 2 });
    tutorial.next();
    await settle();
    expect(lesson()).toMatchObject({ step: 2, progress: 'todo' });

    tutorial.tapCell(LESSONS[1].target!);
    tutorial.exit();
    const shown = ui.showLesson.mock.calls.length;
    await settle();
    expect(ui.showLesson).toHaveBeenCalledTimes(shown);
    expect(tutorial.isActive).toBe(false);
  });
});
