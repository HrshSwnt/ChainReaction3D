import { createElement, query } from './dom';

/** A labelled on/off switch. */
export function createToggle(label: string, onChange: (on: boolean) => void) {
  const element = createElement(`
    <label class="toggle">
      <span>${label}</span>
      <input type="checkbox" role="switch" />
    </label>
  `);
  const input = query<HTMLInputElement>(element, 'input');
  input.addEventListener('change', () => onChange(input.checked));
  return { element, input };
}
