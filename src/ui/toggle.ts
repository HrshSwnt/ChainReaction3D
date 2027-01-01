import { createElement, query } from './dom';

/** A labelled on/off switch. `note` is left out where space is tight. */
export function createToggle(label: string, onChange: (on: boolean) => void, note = '') {
  const element = createElement(`
    <label class="toggle">
      <span>${label}${note && ` <span class="toggle-note">(${note})</span>`}</span>
      <input type="checkbox" role="switch" />
    </label>
  `);
  const input = query<HTMLInputElement>(element, 'input');
  input.addEventListener('change', () => onChange(input.checked));
  return { element, input };
}
