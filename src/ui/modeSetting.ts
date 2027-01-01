import type { GameMode } from '../app/settings';
import { createElement, query } from './dom';

export interface ModeOptions {
  mode: GameMode;
  hidePowerUps: boolean;
}

const MODE_TEXT: Record<GameMode, string> = {
  classic: 'Pure strategy, with no luck involved',
  party: 'Power-ups, crates and plenty of luck',
};

/** Chooses between Classic and Party, and in Party whether saved power-ups are secret. */
export class ModeSetting {
  readonly element = createElement(`
    <div class="mode-setting" role="group" aria-label="Mode">
      <div class="button-group">
        <button type="button">Classic</button>
        <button type="button">🎁 Party</button>
        <select aria-label="Saved power-ups">
          <option value="shown">Show power-ups</option>
          <option value="hidden">Hide power-ups</option>
        </select>
      </div>
      <p class="subtitle"></p>
    </div>
  `);
  private readonly buttons: Record<GameMode, HTMLElement>;
  private readonly secrecy = query<HTMLSelectElement>(this.element, 'select');
  private readonly text = query(this.element, '.subtitle');

  constructor(onChange: (options: ModeOptions) => void) {
    const [classic, party] = this.element.querySelectorAll('button');
    this.buttons = { classic, party };
    const change = (mode: GameMode) => {
      const options = { mode, hidePowerUps: this.secrecy.value === 'hidden' };
      this.update(options);
      onChange(options);
    };
    classic.addEventListener('click', () => change('classic'));
    party.addEventListener('click', () => change('party'));
    this.secrecy.addEventListener('change', () => change('party'));
  }

  update({ mode, hidePowerUps }: ModeOptions) {
    for (const [id, button] of Object.entries(this.buttons)) {
      button.classList.toggle('active', id === mode);
      button.setAttribute('aria-pressed', String(id === mode));
    }
    this.secrecy.hidden = mode !== 'party';
    this.secrecy.value = hidePowerUps ? 'hidden' : 'shown';
    this.text.textContent = MODE_TEXT[mode];
  }
}

export function describeMode({ mode, hidePowerUps }: ModeOptions): string {
  if (mode === 'classic') return 'Classic';
  return hidePowerUps ? 'Party with hidden power-ups' : 'Party';
}
