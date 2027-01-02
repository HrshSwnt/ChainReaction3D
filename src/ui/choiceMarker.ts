import { createElement } from './dom';

/** Marks the chosen one of a row of equally wide buttons. It slides there when that changes. */
export class ChoiceMarker {
  private readonly element = createElement('<span class="choice-marker" aria-hidden="true"></span>');

  constructor(group: HTMLElement, count: number) {
    this.element.style.setProperty('--choices', String(count));
    group.prepend(this.element);
  }

  /** Nothing is marked if `index` is -1. */
  moveTo(index: number) {
    this.element.hidden = index < 0;
    if (index >= 0) this.element.style.setProperty('--choice', String(index));
  }
}
