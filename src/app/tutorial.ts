import { isLegalMove, playMove } from '../game/engine';
import type { GameState, Position } from '../game/types';
import type { BoardView, GameAudio } from './controller';
import { LESSONS, createLessonState } from './lessons';

export interface LessonView {
  title: string;
  text: string;
  /** Counted from 1. */
  step: number;
  stepCount: number;
  progress: 'todo' | 'failed' | 'done';
}

export interface TutorialUI {
  showLesson(lesson: LessonView): void;
  showSetup(): void;
}

/** Walks a new player through the rules, one playable position at a time. */
export class Tutorial {
  private index = 0;
  /** Null unless a move is awaited. */
  private state: GameState | null = null;
  /** Aborted when leaving a lesson, so that a running move can stop. Null outside the tutorial. */
  private lesson: AbortController | null = null;

  constructor(
    private readonly view: Pick<
      BoardView,
      'showBoard' | 'animateMove' | 'setHoverCell' | 'setSelectedCell'
    >,
    private readonly ui: TutorialUI,
    private readonly audio: Omit<GameAudio, 'setEnabled' | 'playEmote'>,
  ) {}

  get isActive(): boolean {
    return this.lesson !== null;
  }

  start() {
    this.openLesson(0);
  }

  /** Moves on, whether or not the lesson was done. After the last one, returns to the menu. */
  next() {
    if (this.index + 1 < LESSONS.length) this.openLesson(this.index + 1);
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
    this.lesson?.abort();
    this.lesson = null;
    this.state = null;
    this.view.setHoverCell(null);
    this.view.setSelectedCell(null);
  }

  tapCell(position: Position) {
    if (this.canTap(position)) void this.play(this.state!, position);
  }

  hoverCell(position: Position | null) {
    this.view.setHoverCell(position && this.canTap(position) ? position : null);
  }

  private openLesson(index: number) {
    this.stop();
    this.lesson = new AbortController();
    this.index = index;
    this.state = createLessonState(LESSONS[index]);
    this.view.showBoard(this.state.board);
    this.view.setSelectedCell(LESSONS[index].target);
    this.show('todo', LESSONS[index].text);
  }

  private canTap(position: Position): boolean {
    if (!this.state || !isLegalMove(this.state, position)) return false;
    const { target } = LESSONS[this.index];
    return !target || (target.x === position.x && target.y === position.y);
  }

  private async play(state: GameState, position: Position) {
    const { signal } = this.lesson!;
    const { done, retry } = LESSONS[this.index];
    const result = playMove(state, position)!;

    this.state = null;
    this.view.setHoverCell(null);
    this.view.setSelectedCell(null);
    this.audio.playPlace();
    await this.view.animateMove(result, (wave) => {
      this.audio.playExplosion();
      if (wave.captured) this.audio.playCapture();
    });
    if (signal.aborted) return;

    const hasWon = result.state.winnerId === state.currentPlayerId;
    if (retry && !hasWon) {
      this.show('failed', retry);
      return;
    }
    if (retry) this.audio.playWin();
    this.show('done', done);
  }

  private show(progress: LessonView['progress'], text: string) {
    const { title } = LESSONS[this.index];
    this.ui.showLesson({
      title,
      text,
      step: this.index + 1,
      stepCount: LESSONS.length,
      progress,
    });
  }
}
