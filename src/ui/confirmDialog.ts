import { createElement, query } from './dom';

export interface Question {
  title: string;
  text: string;
  /** What the button that goes ahead says. */
  action: string;
}

/** Asks before something that matters to everyone, or cannot be taken back. */
export class ConfirmDialog {
  readonly element = createElement(`
    <dialog class="player-dialog" aria-labelledby="confirm-title">
      <div class="player-dialog-content">
        <h2 id="confirm-title"></h2>
        <p></p>
        <button type="button" class="secondary-btn confirm-btn"></button>
        <button type="button" class="text-btn close-btn" autofocus>Cancel</button>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private onConfirm = () => {};

  constructor() {
    query(this.element, '.confirm-btn').addEventListener('click', () => {
      this.element.close();
      this.onConfirm();
    });
    query(this.element, '.close-btn').addEventListener('click', () => this.element.close());
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.element.close();
    });
  }

  ask({ title, text, action }: Question, onConfirm: () => void) {
    query(this.element, 'h2').textContent = title;
    query(this.element, 'p').textContent = text;
    query(this.element, '.confirm-btn').textContent = action;
    this.onConfirm = onConfirm;
    this.element.showModal();
  }

  close() {
    this.element.close();
  }
}
