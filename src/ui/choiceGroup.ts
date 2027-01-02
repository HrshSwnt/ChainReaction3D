import { ChoiceMarker } from './choiceMarker';
import { createElement, query } from './dom';

/** A labelled row of buttons where one value is selected. */
export class ChoiceGroup {
  readonly element: HTMLElement;
  private readonly marker: ChoiceMarker;
  private readonly buttons: { value: number; button: HTMLButtonElement }[];

  constructor(
    label: string,
    values: readonly number[],
    onSelect: (value: number) => void,
    format: (value: number) => string = String,
  ) {
    this.element = createElement(`
      <div class="setting-group" role="group" aria-label="${label}">
        <div class="setting-label">${label}</div>
        <div class="button-group"></div>
      </div>
    `);
    this.buttons = values.map((value) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = format(value);
      button.addEventListener('click', () => onSelect(value));
      return { value, button };
    });
    const group = query(this.element, '.button-group');
    group.append(...this.buttons.map(({ button }) => button));
    this.marker = new ChoiceMarker(group, values.length);
  }

  /** Marks `selected`, and disables anything `isAllowed` turns down. */
  update(selected: number, isAllowed: (value: number) => boolean = () => true) {
    this.marker.moveTo(this.buttons.findIndex(({ value }) => value === selected));
    for (const { value, button } of this.buttons) {
      button.classList.toggle('active', value === selected);
      button.setAttribute('aria-pressed', String(value === selected));
      button.disabled = !isAllowed(value);
    }
  }
}
