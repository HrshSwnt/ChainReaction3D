import { createElement } from './dom';

const SHOW_MS = 4000;

/** A short message that goes away by itself. */
export class Toast {
  /** Stays in the page, because screen readers only announce changes inside it. */
  readonly element = createElement('<div class="toast" role="status"></div>');
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string) {
    this.element.textContent = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.element.textContent = ''), SHOW_MS);
  }
}
