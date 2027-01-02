import type { LessonView } from '../app/tutorial';
import { createElement, query } from './dom';
import { withIcons } from './icons/icons';
import { PowerTray } from './powerTray';
import type { PowerTrayHandlers } from './powerTray';

export interface TutorialPanelHandlers extends PowerTrayHandlers {
  onNext(): void;
  onRetry(): void;
  onExit(): void;
}

/** Explains the current lesson beside or below the board. */
export class TutorialPanel {
  readonly element = createElement(`
    <section class="tutorial-panel" aria-label="Tutorial">
      <div class="tutorial-header">
        <span class="tutorial-step"></span>
        <button type="button" class="link-btn exit-btn">Exit</button>
      </div>
      <div aria-live="polite">
        <h2></h2>
        <p></p>
      </div>
      <button type="button" class="next-btn"></button>
    </section>
  `);
  private readonly step = query(this.element, '.tutorial-step');
  private readonly title = query(this.element, 'h2');
  private readonly text = query(this.element, 'p');
  private readonly button = query<HTMLButtonElement>(this.element, '.next-btn');
  private readonly powerTray: PowerTray;
  private progress: LessonView['progress'] = 'todo';

  constructor(handlers: TutorialPanelHandlers) {
    this.powerTray = new PowerTray(handlers);
    this.button.before(this.powerTray.element);
    query(this.element, '.exit-btn').addEventListener('click', handlers.onExit);
    this.button.addEventListener('click', () => {
      if (this.progress === 'failed') handlers.onRetry();
      else handlers.onNext();
    });
  }

  update({ title, text, step, stepCount, progress, powerUps }: LessonView) {
    this.progress = progress;
    this.step.textContent = `Step ${step} of ${stepCount}`;
    this.title.innerHTML = withIcons(title);
    this.text.innerHTML = withIcons(text);
    const isLast = step === stepCount;
    const labels = { todo: 'Skip Lesson', failed: 'Try Again', done: isLast ? 'Finish' : 'Next' };
    this.button.textContent = labels[progress];
    this.button.classList.toggle('primary-btn', progress !== 'todo');
    this.button.classList.toggle('secondary-btn', progress === 'todo');
    if (powerUps) this.powerTray.update(powerUps.state, powerUps.status);
    else this.powerTray.element.hidden = true;
  }
}
