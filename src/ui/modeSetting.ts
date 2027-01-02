import type { GameMode } from '../app/settings';
import type { ZoneChoice } from '../game/types';
import { ChoiceMarker } from './choiceMarker';
import { createElement, query } from './dom';
import { icon } from './icons/icons';
import { setUnfolded } from './motion';

export interface ModeOptions {
  mode: GameMode;
  hidePowerUps: boolean;
  hasCrates: boolean;
  zones: ZoneChoice;
  hasSpecialCells: boolean;
}

const ZONE_NAMES: Record<ZoneChoice, string> = {
  mixed: 'Mixed zones',
  closed: 'Closed zones',
  clear: 'Clear zones',
  freeze: 'Freeze zones',
  none: 'No zones',
};

/** Chooses between Classic and Party. In Party, also what it adds to the board. */
export class ModeSetting {
  readonly element = createElement(`
    <div class="mode-setting" role="group" aria-label="Mode">
      <div class="button-group">
        <button type="button">Classic</button>
        <button type="button">${icon('party')} Party</button>
      </div>
      <p class="subtitle">Pure strategy, with no luck involved</p>
      <div class="party-options">
        <button type="button" class="secrecy">Hide power-ups</button>
        <button type="button" class="crates">Crates</button>
        <select class="zones" aria-label="Zones">
          ${Object.entries(ZONE_NAMES)
            .map(([value, name]) => `<option value="${value}">${name}</option>`)
            .join('')}
        </select>
        <button type="button" class="specials" aria-label="Special cells">
          Special<span class="long"> cells</span><span class="short">s</span>
        </button>
      </div>
    </div>
  `);
  private readonly buttons: Record<GameMode, HTMLElement>;
  private readonly marker = new ChoiceMarker(query(this.element, '.button-group'), 2);
  private readonly secrecy = query(this.element, '.secrecy');
  private readonly crates = query(this.element, '.crates');
  private readonly zones = query<HTMLSelectElement>(this.element, '.zones');
  private readonly specials = query(this.element, '.specials');

  constructor(onChange: (options: ModeOptions) => void) {
    const [classic, party] = this.element.querySelectorAll('button');
    this.buttons = { classic, party };
    const change = (mode: GameMode) => {
      const hidePowerUps = isOn(this.secrecy);
      const hasCrates = isOn(this.crates);
      const zones = this.zones.value as ZoneChoice;
      const hasSpecialCells = isOn(this.specials);
      const options = { mode, hidePowerUps, hasCrates, zones, hasSpecialCells };
      this.update(options);
      onChange(options);
    };
    classic.addEventListener('click', () => change('classic'));
    party.addEventListener('click', () => change('party'));
    this.zones.addEventListener('change', () => change('party'));
    for (const button of [this.secrecy, this.crates, this.specials]) {
      button.addEventListener('click', () => {
        setOn(button, !isOn(button));
        change('party');
      });
    }
  }

  update({ mode, hidePowerUps, hasCrates, zones, hasSpecialCells }: ModeOptions) {
    this.marker.moveTo(mode === 'classic' ? 0 : 1);
    for (const [id, button] of Object.entries(this.buttons)) {
      button.classList.toggle('active', id === mode);
      setOn(button, id === mode);
    }
    setOn(this.secrecy, hidePowerUps);
    setOn(this.crates, hasCrates);
    this.zones.value = zones;
    setOn(this.specials, hasSpecialCells);
    setUnfolded(query(this.element, '.subtitle'), mode === 'classic');
    setUnfolded(query(this.element, '.party-options'), mode === 'party');
  }
}

const isOn = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true';

function setOn(button: HTMLElement, isOn: boolean) {
  button.setAttribute('aria-pressed', String(isOn));
}

/** What a Party game has on the board, such as "Crates, mixed zones". */
export function describeParty({
  hasCrates,
  zones,
  hasSpecialCells,
}: Pick<ModeOptions, 'hasCrates' | 'zones' | 'hasSpecialCells'>): string {
  const extras = [
    hasCrates ? 'crates' : '',
    zones === 'none' ? '' : ZONE_NAMES[zones].toLowerCase(),
    hasSpecialCells ? 'special cells' : '',
  ].filter(Boolean);
  const text = extras.join(', ') || 'only power-ups';
  return text[0].toUpperCase() + text.slice(1);
}

export function describeMode(options: ModeOptions): string {
  const { mode, hidePowerUps, hasCrates, zones, hasSpecialCells } = options;
  if (mode === 'classic') return 'Classic';
  const secrets = hidePowerUps ? 'hidden power-ups, ' : '';
  const cells = hasSpecialCells ? 'special cells' : 'normal cells';
  const crates = hasCrates ? 'crates' : 'no crates';
  return `Party with ${secrets}${crates}, ${ZONE_NAMES[zones].toLowerCase()} and ${cells}`;
}
