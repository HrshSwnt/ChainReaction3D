import { COURSES } from '../app/lessons';
import type { Course } from '../app/lessons';
import { createElement, query } from './dom';
import { icon, withIcons } from './icons/icons';

const COURSE_NAMES: Record<Course, string> = { basics: 'The basics', party: 'Party mode' };

/** Lists every lesson of the tutorial, and which ones have been done. */
export class LessonDialog {
  readonly element = createElement(`
    <dialog class="lesson-dialog" aria-labelledby="lessons-title">
      <div class="lessons-content">
        <div class="menu-header">
          <h2 id="lessons-title">Learn to Play</h2>
          <button type="button" class="link-btn close-btn">Close</button>
        </div>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly buttons: { title: string; button: HTMLElement }[] = [];

  constructor(onLearn: (lesson: string) => void) {
    for (const [course, lessons] of Object.entries(COURSES)) {
      const name = COURSE_NAMES[course as Course];
      const group = createElement(`
        <div role="group" aria-label="${name}"><h3>${name}</h3><div class="lesson-list"></div></div>
      `);
      lessons.forEach(({ title }, i) => {
        const button = createElement(`
          <button type="button" class="lesson-btn">
            <span class="lesson-number"></span><span>${withIcons(title)}</span>
          </button>
        `);
        query(button, '.lesson-number').dataset.number = String(i + 1);
        button.addEventListener('click', () => onLearn(title));
        query(group, '.lesson-list').append(button);
        this.buttons.push({ title, button });
      });
      query(this.element, '.lessons-content').append(group);
    }
    query(this.element, '.close-btn').addEventListener('click', () => this.close());
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.close();
    });
    this.setDone(new Set());
  }

  open() {
    this.element.showModal();
  }

  close() {
    this.element.close();
  }

  /** Ticks off lessons by their titles, and points out the first one that is left. */
  setDone(done: ReadonlySet<string>) {
    const next = this.buttons.find(({ title }) => !done.has(title));
    for (const entry of this.buttons) {
      const isDone = done.has(entry.title);
      entry.button.classList.toggle('done', isDone);
      entry.button.classList.toggle('next', entry === next);
      const number = query(entry.button, '.lesson-number');
      number.innerHTML = isDone ? icon('done') : number.dataset.number!;
      if (isDone) number.setAttribute('aria-label', 'Done');
      else number.removeAttribute('aria-label');
      if (isDone) number.setAttribute('role', 'img');
      else number.removeAttribute('role');
    }
  }
}
