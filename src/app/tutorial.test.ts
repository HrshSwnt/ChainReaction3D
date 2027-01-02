import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allPositions, countBalls, getCell, getCriticalMass, isSame } from '../game/board';
import { getLegalMoves, playAction } from '../game/engine';
import { CRATE_ROUNDS, PARTY_DEFAULTS } from '../game/party';
import { getTargets } from '../game/powerUps';
import { POWER_UPS } from '../game/types';
import type { Action, ActionResult, GameState, Position, PowerUp } from '../game/types';
import { CLOSED_ROUNDS, getRoundsClosed, isInArea } from '../game/zones';
import type { BoardView, GameAudio } from './controller';
import { COURSES, createLessonState } from './lessons';
import type { Course, Lesson } from './lessons';
import { OPPONENT_MS, Tutorial } from './tutorial';
import type { TutorialUI } from './tutorial';

const ANIMATION_MS = 100;
const YOU = 0;
const OPPONENT = 1;
const ALL_LESSONS = [...COURSES.basics, ...COURSES.party];

const findLesson = (title: string) => ALL_LESSONS.find((lesson) => lesson.title.includes(title))!;
const isCell = (action: unknown): action is Position =>
  typeof action === 'object' && action !== null && 'x' in action;

function playAll(state: GameState, actions: Action[]): ActionResult[] {
  return actions.map((action) => {
    const result = playAction(state, action)!;
    expect(result).not.toBeNull();
    ({ state } = result);
    return result;
  });
}

/** What the learner and the opponent do in a lesson with only one way through. */
function playLesson(title: string) {
  const lesson = findLesson(title);
  const start = createLessonState(lesson);
  const results = playAll(start, lesson.steps.map(({ action }) => action as Action));
  return { start, results, end: results.at(-1)!.state };
}

/** Every way to win a lesson in one turn, with at most one power-up. */
function findWins(lesson: Lesson): Action[][] {
  const state = createLessonState(lesson);
  const isWin = (from: GameState, action: Action) =>
    playAction(from, action)!.state.winnerId === YOU;
  const uses = (state.party?.saved[YOU] ?? []).flatMap((use) =>
    getTargets(state, use).map((at): Action => ({ use, at }) as Action),
  );
  return [
    ...getLegalMoves(state).filter((move) => isWin(state, move)).map((move) => [move]),
    ...uses.flatMap((use) => {
      const next = playAction(state, use)!.state;
      if (next.winnerId === YOU) return [[use]];
      return getLegalMoves(next).filter((move) => isWin(next, move)).map((move) => [use, move]);
    }),
  ];
}

describe('lessons', () => {
  it.each(ALL_LESSONS)('"$title" starts from a possible position', (lesson) => {
    const { board } = createLessonState(lesson);
    expect(lesson.board.every((row) => row.split(' ').length === board.size)).toBe(true);
    for (const position of allPositions(board)) {
      const { owner, count } = getCell(board, position)!;
      expect(count).toBeLessThan(getCriticalMass(board, position));
      // Crates only land on empty cells, and a captured one is opened at once.
      const hasCrate = lesson.party?.crates?.some((crate) => isSame(crate, position));
      if (hasCrate) expect(owner).toBeNull();
    }
  });

  it.each(ALL_LESSONS)('"$title" can be done, without ending early', (lesson) => {
    let state = createLessonState(lesson);
    for (const { action } of lesson.steps) {
      expect(state.phase).toBe('playing');
      const offer = state.party?.offers[YOU];
      const chosen = action === 'pick' ? { pick: offer![0] } : (action ?? findWins(lesson)[0]?.[0]);
      state = playAction(state, chosen ?? getLegalMoves(state)[0])!.state;
    }
  });

  it('shows what the texts about the basics say', () => {
    const play = (title: string) => {
      const { start, results, end } = playLesson(title);
      const target = findLesson(title).steps[0].action as Position;
      const before = countBalls(start.board, OPPONENT);
      return { waves: results[0].move!.waves, state: end, board: end.board, target, before };
    };

    const built = play('Build up a cell');
    expect(built.waves).toHaveLength(0);
    expect(getCell(built.board, built.target)!.count).toBe(
      getCriticalMass(built.board, built.target) - 1,
    );

    const exploded = play('Set off an explosion');
    expect(exploded.waves.map(({ explosions }) => explosions[0].to.length)).toEqual([2]);

    const captured = play('Capture cells');
    expect(captured.waves).toMatchObject([{ captured: expect.any(Number) }]);
    expect(captured.before - countBalls(captured.board, OPPONENT)).toBe(4);

    const chained = play('Start a chain reaction');
    expect(chained.waves.length).toBeGreaterThanOrEqual(3);
    expect(chained.state.phase).toBe('playing');
  });

  it('shows what the texts about earning power-ups say', () => {
    const lesson = findLesson('Fill your power bar');
    const start = createLessonState(lesson);
    const [reaction, reply] = playAll(start, lesson.steps.slice(0, 2).map((s) => s.action as Action));
    expect(reaction.move!.waves).not.toHaveLength(0);
    expect(reaction.state.party!.offers[YOU]).toHaveLength(2);
    expect(reply.state.currentPlayerId).toBe(YOU);

    expect(findLesson('Open a crate').steps[0].text).toContain(`every ${CRATE_ROUNDS} rounds`);
    const crate = playLesson('Open a crate');
    expect(crate.start.party!.saved[YOU]).toHaveLength(0);
    expect(crate.end.party!.saved[YOU]).toHaveLength(1);
    expect(PARTY_DEFAULTS).toMatchObject({ stackSize: 2, usesPerTurn: 1 });
  });

  it('shows what the text about closed zones says', () => {
    const { start, end, results } = playLesson('Reach into a closed zone');
    const { zone } = start.party!;
    const isInside = (position: Position) => isInArea(zone!, position);
    expect(getLegalMoves(start).some(isInside)).toBe(false);
    expect(zone!.opensAt - zone!.closesAt).toBe(CLOSED_ROUNDS);
    expect(findLesson('Reach into a closed zone').done).toContain(`${CLOSED_ROUNDS} rounds`);
    const captured = allPositions(end.board).filter(
      (p) => getCell(start.board, p)!.owner === OPPONENT && getCell(end.board, p)!.owner === YOU,
    );
    expect(captured).toHaveLength(1);
    expect(captured.every(isInside)).toBe(true);
    expect(results[0].state.party!.zone).toEqual(zone);
  });

  it('shows what the texts about clearing and frozen zones say', () => {
    const clear = playLesson('Get out before a zone clears');
    const { zone } = clear.start.party!;
    const cells = (state: GameState, playerId: number) =>
      allPositions(state.board).filter((p) => getCell(state.board, p)!.owner === playerId);
    expect(cells(clear.start, YOU).every((p) => isInArea(zone!, p))).toBe(true);
    expect(cells(clear.end, YOU)).toEqual([{ x: 3, y: 1 }]);
    expect(getRoundsClosed(clear.end.party!)).toBe(CLOSED_ROUNDS);
    expect(clear.end.phase).toBe('playing');

    const freeze = playLesson('Win frozen balls');
    const isFrozen = (p: Position) => isInArea(freeze.start.party!.zone!, p);
    expect(cells(freeze.start, OPPONENT).filter((p) => !isFrozen(p))).toHaveLength(1);
    expect(freeze.end.winnerId).toBe(YOU);
    expect(cells(freeze.end, YOU).filter(isFrozen)).toHaveLength(2);
  });

  it('shows what the texts about special cells say', () => {
    const special = playLesson('Use special cells');
    const cell = { x: 2, y: 2 };
    expect(getCriticalMass(special.start.board, cell)).toBe(3);
    expect(special.results[0].move!.waves[0].explosions[0].to).toHaveLength(4);
    expect(getCell(special.end.board, cell)!.special).toEqual({ kind: 'unstable', left: 2 });

    const block = playLesson('Break a block');
    const isOpen = (state: GameState) => getCell(state.board, { x: 3, y: 2 })!.special === undefined;
    expect([isOpen(block.start), isOpen(block.end)]).toEqual([false, true]);
    expect(block.results[0].move!.waves[0].destroyed).toEqual([{ x: 3, y: 2 }]);
    expect(getCell(block.end.board, { x: 3, y: 2 })).toEqual({ owner: null, count: 0 });
  });

  it('has a lesson for every power-up, which starts with using it', () => {
    const taught = COURSES.party.flatMap(({ steps: [{ action }] }) =>
      typeof action === 'object' && action !== null && 'use' in action ? [action.use] : [],
    );
    expect(taught).toEqual([...POWER_UPS]);
  });

  it('shows what the texts about the power-ups say', () => {
    const double = playLesson('Double');
    expect(double.results[0].effect!.waves).toHaveLength(0);
    expect(double.results[1].move!.waves).toMatchObject([{ captured: expect.any(Number) }]);

    const fuse = playLesson('Fuse');
    expect(getCell(fuse.start.board, { x: 2, y: 2 })!.count).toBe(1);
    expect(fuse.results[0].effect!.waves).toMatchObject([{ captured: expect.any(Number) }]);
    expect(fuse.end.party!.points[YOU]).toBe(0);

    const steal = playLesson('Steal');
    expect(getCell(steal.start.board, { x: 2, y: 2 })).toEqual({ owner: OPPONENT, count: 3 });
    expect(getCell(steal.results[0].state.board, { x: 2, y: 2 })).toEqual({ owner: YOU, count: 3 });
    expect(steal.results[1].move!.waves).toMatchObject([{ captured: expect.any(Number) }]);

    const guarded = { x: 1, y: 0 };
    const shield = playLesson('Shield');
    expect(shield.results[2].move!.waves[0].destroyed).toEqual([guarded]);
    expect(getCell(shield.end.board, guarded)).toEqual({ owner: YOU, count: 2 });
    // Without it, the attack would have worked.
    const [{ action: _shield }, ...rest] = findLesson('Shield').steps;
    const unguarded = playAll(shield.start, rest.map(({ action }) => action as Action));
    expect(getCell(unguarded.at(-1)!.state.board, guarded)!.owner).not.toBe(YOU);

    const grounded = playLesson('Grounded');
    const choices = getLegalMoves(grounded.results[1].state);
    expect(choices).toEqual([{ x: 3, y: 1 }, { x: 4, y: 3 }]);
    for (const cell of choices) {
      expect(getCell(grounded.results[1].state.board, cell)!.owner).toBe(OPPONENT);
    }

    const skip = playLesson('Skip');
    expect(skip.results[1].state).toMatchObject({ currentPlayerId: YOU, party: { missed: [OPPONENT] } });
    expect(skip.results[2].move!.waves).toMatchObject([{ captured: 2 }]);

    // Without it, Magenta would have been first to take the other's cell.
    const [, { action: ball }] = findLesson('Grounded').steps;
    const unheld = playAll(grounded.start, [ball as Action, { x: 1, y: 1 }]);
    expect(unheld.at(-1)!.move!.waves[0].captured).toBe(1);
    expect(grounded.results[3].move!.waves[0].captured).toBe(1);

    const scatter = playLesson('Scatter');
    expect(scatter.results[0].effect!.landed).toHaveLength(3);
    expect(countBalls(scatter.end.board, YOU)).toBe(countBalls(scatter.start.board, YOU) + 3);
  });

  it('has exactly one winning move to find in the basics, among several glowing cells', () => {
    const lesson = findLesson('Win the game');
    const { board } = createLessonState(lesson);
    const wins = findWins(lesson);
    expect(wins).toHaveLength(1);
    const glowing = allPositions(board).filter((position) => {
      const { owner, count } = getCell(board, position)!;
      return owner === YOU && count === getCriticalMass(board, position) - 1;
    });
    expect(glowing).toHaveLength(3);
    expect(glowing).toContainEqual(wins[0][0]);
  });

  it('has exactly one way to win in the Party puzzle, among several to try', () => {
    const lesson = findLesson('Win with a power-up');
    const state = createLessonState(lesson);
    const cell = { x: 2, y: 2 };
    expect(findWins(lesson)).toEqual([[{ use: 'steal', at: cell }, cell]]);
    expect(getTargets(state, 'steal').length).toBeGreaterThan(1);
  });
});

describe('Tutorial', () => {
  function setup() {
    const animate = async () => {
      await new Promise((resolve) => setTimeout(resolve, ANIMATION_MS));
    };
    const view = {
      showBoard: vi.fn<BoardView['showBoard']>(),
      animateMove: vi.fn<BoardView['animateMove']>((result, onWave) => {
        result.waves.forEach(onWave);
        return animate();
      }),
      animatePowerUp: vi.fn<BoardView['animatePowerUp']>((effect, _after, onWave) => {
        effect.waves.forEach(onWave);
        return animate();
      }),
      updateParty: vi.fn<BoardView['updateParty']>(),
      setHoverCell: vi.fn<BoardView['setHoverCell']>(),
      setSelectedCell: vi.fn<BoardView['setSelectedCell']>(),
      setTargets: vi.fn<BoardView['setTargets']>(),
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
      playPowerUp: vi.fn<GameAudio['playPowerUp']>(),
      playShield: vi.fn<GameAudio['playShield']>(),
      playCollect: vi.fn<GameAudio['playCollect']>(),
    };
    const tutorial = new Tutorial(view, ui, audio);
    const lesson = () => ui.showLesson.mock.lastCall![0];
    const skipTo = (title: string) => {
      tutorial.start(COURSES.party.includes(findLesson(title)) ? 'party' : 'basics');
      while (!lesson().title.includes(title)) tutorial.next();
    };
    /** Does something the way a person would, through the board and the buttons. */
    const act = async (action: Action | 'pick') => {
      if (action === 'pick') {
        tutorial.pickPowerUp(lesson().powerUps!.state.party!.offers[YOU]![1]);
      } else if (isCell(action)) {
        tutorial.tapCell(action);
      } else if (typeof action === 'object' && 'use' in action) {
        tutorial.aimPowerUp(action.use);
        if (action.use === 'scatter') tutorial.confirmPowerUp();
        else tutorial.tapCell('at' in action ? action.at : view.setTargets.mock.lastCall![0][0]);
      }
      await settle();
    };
    return { tutorial, view, ui, audio, lesson, skipTo, act };
  }

  const settle = () => vi.advanceTimersByTimeAsync(ANIMATION_MS);

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each<Course>(['basics', 'party'])('can be played from start to finish (%s)', async (course) => {
    const { tutorial, ui, audio, lesson, act } = setup();
    const lessons = COURSES[course];
    tutorial.start(course);
    for (const [index, current] of lessons.entries()) {
      const { title, steps, done } = current;
      const overview = { title, step: index + 1, stepCount: lessons.length };
      for (const { text, action } of steps) {
        expect(lesson()).toMatchObject({ ...overview, text, progress: 'todo' });
        const { state, status } = lesson().powerUps ?? {};
        if (state?.currentPlayerId === OPPONENT) {
          expect(status!.canUsePowerUps).toBe(false);
          await vi.advanceTimersByTimeAsync(OPPONENT_MS + ANIMATION_MS);
          continue;
        }
        const free = () => (current.retry ? findWins(current)[0] : [{ x: 2, y: 2 }]);
        for (const next of action ? [action] : free()) await act(next);
      }
      expect(lesson()).toMatchObject({ ...overview, text: done, progress: 'done' });
      expect(lesson().powerUps === null).toBe(course === 'basics');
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
    const target = findLesson('Capture cells').steps[0].action as Position;
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(target);
    for (const other of [{ x: 4, y: 4 }, { x: 1, y: 0 }]) {
      tutorial.tapCell(other);
      tutorial.hoverCell(other);
      expect(view.setHoverCell).toHaveBeenLastCalledWith(null);
    }
    expect(view.animateMove).not.toHaveBeenCalled();

    tutorial.hoverCell(target);
    expect(view.setHoverCell).toHaveBeenLastCalledWith(target);
    tutorial.tapCell(target);
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(null);
    tutorial.tapCell(target);
    await settle();
    tutorial.tapCell(target);
    expect(view.animateMove).toHaveBeenCalledOnce();
  });

  it('waits for the power-up to be chosen, then marks where it goes', async () => {
    const { tutorial, view, audio, lesson, skipTo } = setup();
    skipTo('Steal');
    const at = { x: 2, y: 2 };
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(null);
    for (const cell of [at, { x: 1, y: 2 }, { x: 0, y: 0 }]) tutorial.tapCell(cell);
    expect(view.animateMove).not.toHaveBeenCalled();

    tutorial.aimPowerUp('steal');
    expect(lesson().powerUps!.status.aiming).toBe('steal');
    expect(view.setTargets).toHaveBeenLastCalledWith([at]);
    tutorial.cancelPowerUp();
    expect(lesson().powerUps!.status.aiming).toBeNull();
    expect(view.setTargets).toHaveBeenLastCalledWith([]);
    tutorial.tapCell(at);
    expect(view.animatePowerUp).not.toHaveBeenCalled();

    tutorial.aimPowerUp('steal');
    tutorial.tapCell(at);
    // Nothing more can be done while it is shown.
    tutorial.aimPowerUp('steal');
    tutorial.tapCell(at);
    await settle();
    expect(view.animatePowerUp).toHaveBeenCalledOnce();
    expect(audio.playPowerUp).toHaveBeenCalledOnce();
    expect(view.setSelectedCell).toHaveBeenLastCalledWith(at);
  });

  it('only accepts power-ups that the learner has or is offered', () => {
    const { tutorial, view, lesson, skipTo } = setup();
    skipTo('Fuse');
    const others = POWER_UPS.filter((powerUp): powerUp is PowerUp => powerUp !== 'fuse');
    for (const powerUp of others) {
      tutorial.aimPowerUp(powerUp);
      tutorial.pickPowerUp(powerUp);
    }
    tutorial.confirmPowerUp();
    expect(lesson().powerUps!.status.aiming).toBeNull();
    expect(view.animatePowerUp).not.toHaveBeenCalled();
  });

  it('marks where a grounded opponent can go, and plays the shield and crate sounds', async () => {
    const { view, audio, skipTo, act } = setup();
    skipTo('Grounded');
    const [use, ball] = findLesson('Grounded').steps;
    await act(use.action as Action);
    await act(ball.action as Action);
    expect(view.setTargets).toHaveBeenLastCalledWith([{ x: 3, y: 1 }, { x: 4, y: 3 }]);
    await vi.advanceTimersByTimeAsync(OPPONENT_MS + ANIMATION_MS);
    expect(view.setTargets).toHaveBeenLastCalledWith([]);

    skipTo('Shield');
    for (const { action } of findLesson('Shield').steps.slice(0, 2)) await act(action as Action);
    await vi.advanceTimersByTimeAsync(OPPONENT_MS + ANIMATION_MS);
    expect(audio.playShield).toHaveBeenCalledOnce();

    expect(audio.playCollect).not.toHaveBeenCalled();
    skipTo('Open a crate');
    await act({ x: 2, y: 2 });
    expect(audio.playCollect).toHaveBeenCalledOnce();
  });

  it('lets the last puzzle of the basics be tried again after a wrong move', async () => {
    const { tutorial, view, audio, lesson, skipTo } = setup();
    skipTo('Win the game');
    const puzzle = findLesson('Win the game');
    const state = createLessonState(puzzle);
    const [[win]] = findWins(puzzle);
    tutorial.tapCell(getLegalMoves(state).find((move) => !isSame(move, win as Position))!);
    await settle();
    expect(lesson()).toMatchObject({ progress: 'failed', text: puzzle.retry });
    expect(audio.playWin).not.toHaveBeenCalled();

    tutorial.retry();
    expect(view.showBoard).toHaveBeenLastCalledWith(state.board, null);
    expect(lesson().progress).toBe('todo');
    tutorial.tapCell(win as Position);
    await settle();
    expect(lesson().progress).toBe('done');
  });

  it('lets the Party puzzle be tried again, with the power-ups back', async () => {
    const { tutorial, lesson, skipTo, act } = setup();
    skipTo('Win with a power-up');
    await act({ use: 'steal', at: { x: 3, y: 2 } });
    expect(lesson().progress).toBe('todo');
    await act({ x: 3, y: 2 });
    expect(lesson().progress).toBe('failed');
    expect(lesson().powerUps!.state.party!.saved[YOU]).toEqual(['shield']);

    tutorial.retry();
    expect(lesson().powerUps!.state.party!.saved[YOU]).toEqual(['shield', 'steal']);
  });

  it('can start with any lesson', () => {
    const { tutorial, lesson } = setup();
    tutorial.start('party', 8);
    expect(lesson()).toMatchObject({ title: '{fuse} Fuse', step: 9, stepCount: 15 });
  });

  it('forgets a move that was still running when the lesson was left', async () => {
    const { tutorial, view, ui, lesson, skipTo, act } = setup();
    tutorial.start('basics');
    tutorial.tapCell({ x: 2, y: 2 });
    tutorial.next();
    await settle();
    expect(lesson()).toMatchObject({ step: 2, progress: 'todo' });

    tutorial.tapCell(COURSES.basics[1].steps[0].action as Position);
    tutorial.exit();
    const shown = ui.showLesson.mock.calls.length;
    await settle();
    expect(ui.showLesson).toHaveBeenCalledTimes(shown);
    expect(tutorial.isActive).toBe(false);

    // The same while the opponent is about to move.
    skipTo('Fill your power bar');
    await act({ x: 0, y: 0 });
    const moves = view.animateMove.mock.calls.length;
    tutorial.next();
    await vi.advanceTimersByTimeAsync(OPPONENT_MS + ANIMATION_MS);
    expect(view.animateMove).toHaveBeenCalledTimes(moves);
    expect(lesson()).toMatchObject({ step: 2, progress: 'todo' });
  });
});
