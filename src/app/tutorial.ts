import { allPositions } from '../game/board';
import {
  canUsePowerUp,
  getLegalMoves,
  isLegalMove,
  isPartyAction,
  playAction,
} from '../game/engine';
import { isSame } from '../game/board';
import { countGained } from '../game/party';
import { aimAt } from '../game/powerUps';
import type { Action, GameState, Position, PowerUp, Wave } from '../game/types';
import type { BoardView, GameAudio, HudStatus } from './controller';
import { COURSES, createLessonState } from './lessons';
import type { Course, Lesson, LessonStep } from './lessons';

export interface LessonView {
  title: string;
  text: string;
  /** Counted from 1. */
  step: number;
  stepCount: number;
  progress: 'todo' | 'failed' | 'done';
  /** The learner's power bar and power-ups, or null in lessons without them. */
  powerUps: { state: GameState; status: TrayStatus } | null;
}

/** What decides how power-ups are shown. */
export type TrayStatus = Pick<HudStatus, 'you' | 'canUsePowerUps' | 'aiming'> &
  Partial<Pick<HudStatus, 'hint'>>;

export interface TutorialUI {
  showLesson(lesson: LessonView): void;
  showSetup(): void;
}

const LEARNER = 0;
/** Time to read what the opponent is about to do. */
export const OPPONENT_MS = 1800;

/** Walks a new player through the rules, one playable position at a time. */
export class Tutorial {
  private lessons: readonly Lesson[] = COURSES.basics;
  private index = 0;
  private stepIndex = 0;
  private progress: LessonView['progress'] = 'todo';
  private state: GameState | null = null;
  /** Whether it is up to the learner to do something. */
  private canAct = false;
  private aiming: PowerUp | null = null;
  /** Aborted when leaving a lesson, so that a running move can stop. Null outside the tutorial. */
  private running: AbortController | null = null;

  constructor(
    private readonly view: Omit<BoardView, 'continueReaction' | 'setHint'>,
    private readonly ui: TutorialUI,
    private readonly audio: Omit<GameAudio, 'setEnabled' | 'setMusicEnabled' | 'setPaused' | 'playEmote'>,
  ) {}

  get isActive(): boolean {
    return this.running !== null;
  }

  /** Starts with this lesson, counted from 0. The rest of the course follows. */
  start(course: Course, index = 0) {
    this.lessons = COURSES[course];
    this.openLesson(index);
  }

  /** Moves on, whether or not the lesson was done. After the last one, returns to the menu. */
  next() {
    if (this.index + 1 < this.lessons.length) this.openLesson(this.index + 1);
    else this.exit();
  }

  retry() {
    this.openLesson(this.index);
  }

  exit() {
    this.stop();
    this.ui.showSetup();
  }

  /** Ends the tutorial without changing which panel is visible. */
  stop() {
    this.running?.abort();
    this.running = null;
    this.state = null;
    this.canAct = false;
    this.aiming = null;
    this.view.setHoverCell(null);
    this.mark();
  }

  tapCell(position: Position) {
    const action = this.toAction(position);
    if (action) void this.play(action);
  }

  hoverCell(position: Position | null) {
    this.view.setHoverCell(position && this.toAction(position) ? position : null);
  }

  pickPowerUp(powerUp: PowerUp) {
    const action = { pick: powerUp };
    if (this.canAct && matches(this.step.action, action)) void this.play(action);
  }

  aimPowerUp(powerUp: PowerUp) {
    if (this.canAct && canUsePowerUp(this.state!, powerUp)) this.setAiming(powerUp);
  }

  cancelPowerUp() {
    if (this.canAct) this.setAiming(null);
  }

  /** Uses the chosen power-up, if it is one that needs no aiming. */
  confirmPowerUp() {
    if (this.canAct && this.aiming === 'scatter') void this.play({ use: this.aiming });
  }

  private get lesson(): Lesson {
    return this.lessons[this.index];
  }

  private get step(): LessonStep {
    return this.lesson.steps[this.stepIndex];
  }

  private openLesson(index: number) {
    this.stop();
    this.running = new AbortController();
    this.index = index;
    this.stepIndex = 0;
    this.progress = 'todo';
    this.state = createLessonState(this.lesson);
    this.view.showBoard(this.state.board, this.state.party);
    void this.beginStep();
  }

  /** Waits for the learner, or plays the opponent's turn. */
  private async beginStep() {
    const isOpponent = this.state!.currentPlayerId !== LEARNER;
    this.canAct = !isOpponent;
    this.mark();
    this.show();
    if (!isOpponent) return;

    const { signal } = this.running!;
    await new Promise((resolve) => setTimeout(resolve, OPPONENT_MS));
    if (!signal.aborted) await this.play(this.step.action as Action);
  }

  private setAiming(powerUp: PowerUp | null) {
    this.aiming = powerUp;
    this.view.setHoverCell(null);
    this.mark();
    this.show();
  }

  /** What tapping a cell would do right now, or null if nothing. */
  private toAction(position: Position): Action | null {
    if (!this.canAct) return null;
    const state = this.state!;
    const isLegal = isLegalMove(state, position);
    const action = this.aiming ? aimAt(state, this.aiming, position) : isLegal ? position : null;
    return action && matches(this.step.action, action) ? action : null;
  }

  /** Points out where to tap, or where a grounded opponent can go. */
  private mark() {
    const { state, aiming } = this;
    const isHeldBack = state?.party?.grounded.includes(state.currentPlayerId);
    let targets: Position[] = [];
    if (aiming) targets = allPositions(state!.board).filter((p) => this.toAction(p));
    else if (isHeldBack && !this.canAct && this.progress === 'todo') targets = getLegalMoves(state!);
    this.view.setTargets(targets);

    const action = this.canAct && !aiming ? this.step.action : null;
    const isCell = action !== null && typeof action === 'object' && 'x' in action;
    this.view.setSelectedCell(isCell ? action : null);
  }

  private async play(action: Action) {
    const { signal } = this.running!;
    const before = this.state!;
    const result = playAction(before, action)!;
    const { move, effect, state } = result;

    this.canAct = false;
    this.aiming = null;
    this.view.setHoverCell(null);
    this.view.setSelectedCell(null);
    this.view.setTargets([]);
    this.show();
    const onWave = (wave: Wave) => this.playWave(wave);
    if (effect) {
      this.audio.playPowerUp();
      await this.view.animatePowerUp(effect, state, onWave);
    } else if (move) {
      this.audio.playPlace();
      await this.view.animateMove(move, onWave);
    }
    if (signal.aborted) return;

    this.state = state;
    if (state.party) {
      if (countGained(before, result) > 0) this.audio.playCollect();
      await this.view.updateParty(state);
      if (signal.aborted) return;
    }
    // When anything goes, a power-up can come before the ball.
    const isStepOver = this.step.action !== null || !isPartyAction(action);
    if (isStepOver) this.stepIndex++;
    if (state.phase === 'playing' && this.stepIndex < this.lesson.steps.length) {
      void this.beginStep();
    } else {
      this.finish(state.winnerId === LEARNER);
    }
  }

  private finish(hasWon: boolean) {
    const mustWin = this.lesson.retry !== undefined;
    this.progress = mustWin && !hasWon ? 'failed' : 'done';
    if (mustWin && hasWon) this.audio.playWin();
    this.show();
  }

  private playWave(wave: Wave) {
    this.audio.playExplosion();
    if (wave.captured) this.audio.playCapture();
    if (wave.destroyed) this.audio.playShield();
  }

  private show() {
    const { lesson, progress, state, canAct, aiming } = this;
    const texts = { todo: () => this.step.text, failed: () => lesson.retry!, done: () => lesson.done };
    const status = { you: LEARNER, canUsePowerUps: canAct, aiming };
    this.ui.showLesson({
      title: lesson.title,
      text: texts[progress](),
      step: this.index + 1,
      stepCount: this.lessons.length,
      progress,
      powerUps: state?.party ? { state, status } : null,
    });
  }
}

/** Whether a lesson's step lets the learner do this. */
function matches(expected: LessonStep['action'], action: Action): boolean {
  if (expected === null) return true;
  if (typeof action !== 'object') return false;
  if (expected === 'pick') return 'pick' in action;
  if (typeof expected !== 'object') return false;
  if ('x' in expected) return 'x' in action && isSame(expected, action);
  if (!('use' in expected) || !('use' in action) || expected.use !== action.use) return false;
  return !('at' in expected) || ('at' in action && isSame(expected.at, action.at));
}
