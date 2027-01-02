import type { OptionCard } from '../app/helpCards';
import { createElement, query } from './dom';
import { helpMark } from './helpMark';

let toggleCount = 0;

/** A labelled on/off switch, with a question mark if there is a help card about it. */
export function createToggle(label: string, onChange: (on: boolean) => void, helpCard?: OptionCard) {
  // Otherwise, the label would be for the first control in it: the question mark.
  const id = `toggle-${++toggleCount}`;
  const element = createElement(`
    <label class="toggle" for="${id}">
      <span>${label}${helpCard ? helpMark(helpCard, label) : ''}</span>
      <input id="${id}" type="checkbox" role="switch" aria-label="${label}" />
    </label>
  `);
  const input = query<HTMLInputElement>(element, 'input');
  input.addEventListener('change', () => onChange(input.checked));
  return { element, input };
}
