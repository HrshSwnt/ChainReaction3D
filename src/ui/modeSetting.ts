import type { GameMode } from '../app/settings';
import { ChoiceMarker } from './choiceMarker';
import { createElement, query } from './dom';
import { icon } from './icons/icons';
import { setUnfolded } from './motion';
import { PartyDialog, summarizeParty } from './partyDialog';
import type { PartyChoices } from './partyDialog';

export interface ModeOptions extends PartyChoices {
  mode: GameMode;
}

/** Chooses between Classic and Party. In Party, a button sums up its options and opens them. */
export class ModeSetting {
  readonly element = createElement(`
    <div class="mode-setting" role="group" aria-label="Mode">
      <div class="button-group">
        <button type="button">Classic</button>
        <button type="button">${icon('party')} Party</button>
      </div>
      <p class="subtitle">Pure strategy, with no luck involved</p>
      <button type="button" class="party-btn">
        <span class="party-summary"></span>
        ${icon('settings')}
      </button>
    </div>
  `);
  readonly dialog: PartyDialog;
  private readonly buttons: Record<GameMode, HTMLElement>;
  private readonly marker = new ChoiceMarker(query(this.element, '.button-group'), 2);
  private readonly partyButton = query(this.element, '.party-btn');
  private readonly summary = query(this.element, '.party-summary');

  constructor(onChange: (options: Partial<ModeOptions>) => void) {
    const [classic, party] = this.element.querySelectorAll('button');
    this.buttons = { classic, party };
    this.dialog = new PartyDialog(onChange);
    classic.addEventListener('click', () => onChange({ mode: 'classic' }));
    party.addEventListener('click', () => onChange({ mode: 'party' }));
    this.partyButton.addEventListener('click', () => this.dialog.open());
  }

  update(options: ModeOptions) {
    const { mode } = options;
    this.marker.moveTo(mode === 'classic' ? 0 : 1);
    for (const [id, button] of Object.entries(this.buttons)) {
      button.classList.toggle('active', id === mode);
      button.setAttribute('aria-pressed', String(id === mode));
    }
    this.summary.textContent = summarizeParty(options);
    this.partyButton.ariaLabel = `Party options: ${this.summary.textContent}`;
    this.dialog.update(options);
    setUnfolded(query(this.element, '.subtitle'), mode === 'classic');
    setUnfolded(this.partyButton, mode === 'party');
  }
}

/** For whoever does not get to choose. */
export function describeMode(options: ModeOptions): string {
  if (options.mode === 'classic') return 'Classic';
  return `Party (${summarizeParty(options).toLowerCase()})`;
}
